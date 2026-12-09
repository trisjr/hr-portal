// Chỉ test dùng: dựng service thật (`buildService` trên PGlite) sau `createServer`, mở stream `/api/events` và đọc tín hiệu.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { onTestFinished } from 'vitest';
import { SHIFTS, vn } from '../bot/testing/fixtures.js';
import { createPgRepos } from '../data/postgres/index.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import { createServer } from '../server.js';
import { buildService } from '../service.js';
import type { Config } from '../shared/config.js';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import type { Employee } from '../shared/model/employee.js';
import { parseLocalDate, type LocalDate } from '../shared/time.js';
import { sessionCookie, stubLogin, TEST_ORIGIN } from '../site/testing.js';

export const REALTIME_DAY: LocalDate = parseLocalDate('2026-12-07');

const config: Config = {
  appEnv: 'development',
  port: 3978,
  goLiveDate: parseLocalDate('2026-12-01'),
  shifts: SHIFTS,
  site: { baseUrl: TEST_ORIGIN, sessionSecret: 'realtime-test-session-secret-0123456789' },
  ownerEmail: 'owner@tenomad.com',
  data: { dir: './khong-dung', databaseUrl: 'postgres://khong-dung/db' },
  notify: { flowUrls: [], flowSecret: null, adminChatId: null },
  devClockStart: null,
  clickUp: { archiveToken: null },
  timesheet: null,
  mcp: { enabled: false },
};

type Person = Pick<Employee, 'personnelId' | 'fullName' | 'role'>;

/** TNM001, TNM002 là Member; TNM010 là Head; TNM020, TNM021 là Admin; TNM030 là CEO. Email là `<mã viết thường>@tenomad.test`. */
const PEOPLE: Person[] = [
  { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', role: 'Member' },
  { personnelId: 'TNM002', fullName: 'Trần Thị B', role: 'Member' },
  { personnelId: 'TNM010', fullName: 'Lê Head', role: 'Head' },
  { personnelId: 'TNM020', fullName: 'Hoàng Admin', role: 'Admin' },
  { personnelId: 'TNM021', fullName: 'Phạm Admin', role: 'Admin' },
  { personnelId: 'TNM030', fullName: 'Vũ CEO', role: 'CEO' },
];

export const upnOf = (personnelId: string) => `${personnelId.toLowerCase()}@tenomad.test`;

/** Một stream `/api/events` đang mở: `signals` là tên các sự kiện đã nhận, theo thứ tự. */
export interface OpenStream {
  status: number;
  signals: string[];
  /** Xong khi server đóng stream. */
  ended: Promise<void>;
  isEnded(): boolean;
  /** Chờ tới khi đã nhận `count` tín hiệu (mặc định 1). */
  waitFor(count?: number): Promise<void>;
  /** Chờ tới khi đã nhận tín hiệu `signal` ít nhất một lần. */
  waitForSignal(signal: string): Promise<void>;
  /** Client đóng kết nối. */
  close(): Promise<void>;
}

/** Đọc stream SSE của `res`; xong khi đã nhận chunk đầu (server đã đăng ký kết nối vào hub). */
async function readStream(res: Response): Promise<OpenStream> {
  const signals: string[] = [];
  const waiters: { done: () => boolean; resolve: () => void }[] = [];
  let ended = false;
  if (res.status !== 200 || res.body === null) {
    return {
      status: res.status,
      signals,
      ended: Promise.resolve(),
      isEnded: () => true,
      waitFor: () => Promise.reject(new Error(`stream không mở, status ${res.status}`)),
      waitForSignal: () => Promise.reject(new Error(`stream không mở, status ${res.status}`)),
      close: () => Promise.resolve(),
    };
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  const onChunk = (chunk: string) => {
    buffer += chunk;
    let cut: number;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      if (event !== undefined) signals.push(event);
    }
    for (const w of waiters.filter((w) => w.done())) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve();
    }
  };
  const waitUntil = (done: () => boolean) =>
    done() ? Promise.resolve() : new Promise<void>((resolve) => waiters.push({ done, resolve }));
  const first = await reader.read();
  if (!first.done) onChunk(first.value);
  const endedPromise = (async () => {
    if (first.done) return;
    for (;;) {
      const next = await reader.read().catch(() => ({ done: true as const, value: undefined }));
      if (next.done) break;
      onChunk(next.value);
    }
  })().finally(() => {
    ended = true;
  });
  return {
    status: res.status,
    signals,
    ended: endedPromise,
    isEnded: () => ended,
    waitFor: (count = 1) => waitUntil(() => signals.length >= count),
    waitForSignal: (signal) => waitUntil(() => signals.includes(signal)),
    close: async () => {
      await reader.cancel().catch(() => undefined);
    },
  };
}

/**
 * Service thật trên PGlite với bốn người của `PEOPLE`, đồng hồ giả lúc `at` (giờ VN) ngày `REALTIME_DAY`, sau
 * `createServer`: tín hiệu đi đúng đường nối dây của `main.ts`.
 */
export async function realtimeSetup(at = '08:05') {
  const clock = new FakeClock(vn(REALTIME_DAY, at));
  const db = await openTestDatabase();
  const pg = await createPgRepos({
    db,
    exportsDir: join(mkdtempSync(join(tmpdir(), 'hr-portal-realtime-')), 'exports'),
    baseUrl: TEST_ORIGIN,
    clock,
  });
  const employee = (p: Person, active = true) => ({
    ...p,
    email: upnOf(p.personnelId),
    unit: null,
    attendanceRequired: true,
    logworkRequired: p.role !== 'Admin',
    active,
    startDate: parseLocalDate('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
  });
  for (const p of PEOPLE) await pg.writer.upsertEmployee(employee(p));
  const service = await buildService(config, {
    repos: pg.repos,
    outbox: pg.outbox,
    loginStore: pg.loginStore,
    exportReader: pg.exportReader,
    hrWriter: pg.writer,
    flows: [{ post: () => Promise.resolve({ ok: true, messageId: null }), update: () => Promise.resolve({ ok: true }) }],
    clock,
    logger: { info: () => undefined, error: () => undefined },
  });
  // Hết test thì đóng mọi stream (kéo theo heartbeat) và DB: vitest chạy `isolate: false` nên worker dùng lại giữa
  // các file, stream còn mở giữ cả service và PGlite tới hết shard, runner CI hết RAM.
  onTestFinished(async () => {
    service.siteDeps.events.closeAll();
    await db.close();
  });
  await service.cache.refresh();
  const app: Pick<Hono, 'request'> = createServer(service.siteDeps, stubLogin, { distDir: join(tmpdir(), 'khong-co-dist') });
  const cookie = (personnelId: string) => sessionCookie(service.siteDeps, upnOf(personnelId));
  return {
    clock,
    pg,
    service,
    app,
    /** Mở `/api/events` bằng phiên mới của `personnelId`; `null` là không có phiên. */
    open: async (personnelId: string | null) =>
      readStream(await app.request('/api/events', personnelId === null ? {} : { headers: { Cookie: await cookie(personnelId) } })),
    /** Mở `/api/events` bằng header `Cookie` có sẵn, như phiên lập từ trước (`sessionCookie`). */
    openWithCookie: async (cookieHeader: string) => readStream(await app.request('/api/events', { headers: { Cookie: cookieHeader } })),
    /** `POST /api/actions` bằng phiên của `personnelId`. */
    act: async (personnelId: string, body: Record<string, string>) =>
      app.request('/api/actions', {
        method: 'POST',
        headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await cookie(personnelId) },
        body: JSON.stringify(body),
      }),
    /** Đổi `active` của người trong `PEOPLE` như trang Nhân viên, rồi nạp lại cache. */
    setActive: async (personnelId: string, active: boolean) => {
      await pg.writer.upsertEmployee(employee(PEOPLE.find((p) => p.personnelId === personnelId)!, active));
      await service.cache.refresh();
    },
  };
}
