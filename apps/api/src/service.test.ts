// Một ngày làm việc đầy đủ qua `buildService` trên Postgres (PGlite), flow giả: lộ lỗi nối dây
// (cache bọc sai repo, `key` unique, dispatcher) ở mức service. Đọc lại nhật ký `CARD`, `notifications` và
// bản ghi chấm công qua repo Postgres thật.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LateReminderPreviewDto } from '@hr-portal/contract';
import { afterEach, describe, expect, test } from 'vitest';
import { createApi } from './api/app.js';
import { handlePunch } from './bot/handlers/punch.js';
import { emptyRecord } from './bot/punches.js';
import { vn } from './bot/testing/fixtures.js';
import { createPgRepos } from './data/postgres/index.js';
import { closeTestDatabases, openTestDatabase } from './data/testing/pglite.js';
import type { FlowClient } from './notify/flow-client.js';
import { buildService } from './service.js';
import { FakeClock } from './shared/fakes/fake-clock.js';
import { testConfig } from './shared/testing/config.js';
import { newEmployee } from './shared/testing/fixtures.js';
import type { Config } from './shared/config.js';
import type { Employee } from './shared/model/employee.js';
import type { Unit } from './shared/model/unit.js';
import { recordIdOf } from './shared/model/attendance.js';
import { parseLocalDate } from './shared/time.js';
import { cardLabel, vnClock } from './jobs/testing/day.js';
import { targetLabel } from './shared/ports/card-sender.js';
import type { LateReminderMessage } from './shared/ports/late-reminder-mail.js';
import { sessionCookie } from './site/testing.js';

const D = parseLocalDate('2026-12-08');
const OWNER = 'owner@tenomad.com';
const BASE_URL = 'https://hr.example.com';

// Site gốc của `testConfig` là `BASE_URL`.
const config = testConfig({
  goLiveDate: D,
  ownerEmail: OWNER,
  notify: { flowUrls: [], flowSecret: null, adminChatId: '19:admins@thread.v2' },
});

const PEOPLE: (Partial<Omit<Employee, 'id' | 'unit'>> & { unit?: string })[] = [
  { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', unit: 'Ocean', role: 'Member' },
  { personnelId: 'TNM002', fullName: 'Trần Thị B', unit: 'Ocean', role: 'Member' },
  { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', unit: 'Ocean', role: 'Head' },
  { personnelId: 'TNM020', fullName: 'Hoàng Admin', role: 'Admin', logworkRequired: false },
  { personnelId: 'TNM030', fullName: 'Ngô CEO', role: 'CEO', attendanceRequired: false, logworkRequired: false },
];

/** Flow giả ghi lại `key` của mỗi lời gọi; chưa `open()` thì chưa trả lời, nên dòng còn `QUEUED`. */
function heldFlow() {
  const calls: string[] = [];
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const client: FlowClient = {
    async post(n) {
      calls.push(n.key);
      await gate;
      return { ok: true, messageId: null };
    },
    async update(n) {
      calls.push(n.key);
      await gate;
      return { ok: true };
    },
  };
  return { calls, open, client };
}

async function pgWithPeople() {
  const clock = new FakeClock(vn(D, '07:50'));
  const pg = await createPgRepos({
    db: await openTestDatabase(),
    exportsDir: join(mkdtempSync(join(tmpdir(), 'hr-portal-service-')), 'exports'),
    baseUrl: BASE_URL,
    clock,
  });
  // Employee.unit_id có khóa ngoại tới units, nên tạo Unit trước rồi dùng id thật.
  const units = new Map<string, Unit>();
  for (const name of new Set(PEOPLE.flatMap((p) => (p.unit ? [p.unit] : [])))) {
    const added = await pg.repos.units.add(name);
    units.set(name, { id: added!.id, name: added!.name });
  }
  for (const p of PEOPLE) {
    await pg.writer.upsertEmployee(newEmployee({ ...p, unit: p.unit ? units.get(p.unit)! : null }));
  }
  const flow = heldFlow();
  const ports = {
    repos: pg.repos,
    outbox: pg.outbox,
    loginStore: pg.loginStore,
    exportReader: pg.exportReader,
    hrWriter: pg.writer,
    flows: [flow.client],
  };
  return { clock, pg, flow, ports };
}

test('slot CHECK_IN_AM: notifications có đúng một dòng cho mỗi người nhận, recipient là email của họ', async () => {
  const { clock, pg, ports } = await pgWithPeople();
  const service = await buildService(config, {
    ...ports,
    clock,
    logger: { info: () => undefined, error: () => undefined },
  });
  await service.cache.refresh();
  await service.jobs.bootstrap();
  clock.set(vn(D, '08:00'));
  await service.jobs.tick();

  const items = (await pg.repos.notifications.listInRange(D, D)).filter((i) => i.kind === 'CHECK_IN');
  expect(items.map((i) => i.recipient).sort()).toEqual(
    ['tnm001@tenomad.test', 'tnm002@tenomad.test', 'tnm010@tenomad.test', 'tnm020@tenomad.test'],
  );
  expect(items.every((i) => i.status === 'QUEUED')).toBe(true);
});

test('sau slot CHECK_IN_AM, dispatcher.drain() POST đúng một lần mỗi dòng và dòng thành Đã gửi', async () => {
  const { clock, pg, flow, ports } = await pgWithPeople();
  const service = await buildService(config, {
    ...ports,
    clock,
    logger: { info: () => undefined, error: () => undefined },
  });
  await service.cache.refresh();
  await service.jobs.bootstrap();
  clock.set(vn(D, '08:00'));
  await service.jobs.tick();

  flow.open();
  await service.dispatcher.drain();

  const items = await pg.repos.notifications.listInRange(D, D);
  expect(items).toHaveLength(4);
  expect([...flow.calls].sort()).toEqual(items.map((i) => i.key).sort());
  expect(items.every((i) => i.status === 'SENT')).toBe(true);
});

test('buildService chạy trọn một ngày trên Postgres: thông báo đúng giờ, nhật ký CARD, notifications và bản ghi chấm công đọc lại được', async () => {
  const { clock, pg, ports } = await pgWithPeople();
  // Người phải logwork đã làm việc đều có dòng: job cuối ngày không có ngày thiếu logwork.
  for (const personnelId of ['TNM001', 'TNM002', 'TNM010']) {
    await pg.repos.logworkEntries.add({ personnelId, workDate: D, addedAt: clock.now(), project: 'Dev', content: 'Ghép service', links: [], detail: null });
  }
  const errors: string[] = [];
  const service = await buildService(config, {
    ...ports,
    clock,
    logger: { info: () => undefined, error: (msg, meta) => errors.push(`${msg} ${JSON.stringify(meta)}`) },
  });

  await service.cache.refresh();

  const employees = await service.deps.employees.list();
  const press = (pid: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') => async () => {
    const actor = employees.find((e) => e.personnelId === pid)!;
    await handlePunch(service.deps, actor, { verb: 'punch', personnelId: pid, workDate: D, card, shift, choice: 'confirm' });
  };
  const events = ['TNM001', 'TNM002', 'TNM010', 'TNM020'].flatMap((p) => [
    { at: vn(D, '08:05'), run: press(p, 'CHECK_IN', 'MORNING') },
    { at: vn(D, '12:06'), run: press(p, 'CHECK_OUT', 'MORNING') },
    { at: vn(D, '13:31'), run: press(p, 'CHECK_IN', 'AFTERNOON') },
    // TNM002 quên check-out chiều.
    ...(p === 'TNM002' ? [] : [{ at: vn(D, '17:40'), run: press(p, 'CHECK_OUT', 'AFTERNOON') }]),
  ]);

  await service.jobs.bootstrap();
  const until = vn('2026-12-09', '00:00').getTime();
  while (clock.now().getTime() < until) {
    const next = clock.now().getTime() + 30_000;
    while (events.length > 0 && events[0]!.at.getTime() <= next) {
      const ev = events.shift()!;
      clock.set(ev.at);
      await ev.run();
    }
    clock.set(new Date(next));
    await service.jobs.tick();
    events.sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  expect(errors).toEqual([]);
  // Đọc lại thẳng từ repo Postgres, không qua cache của service.
  const fresh = pg.repos;

  // Mỗi thông báo là một dòng `notifications` gửi tới email của người nhận; Head nhận báo cáo; CEO nhận báo cáo vai Admin.
  const items = await fresh.notifications.listInRange(D, D);
  const byRecipient = (email: string) => items.filter((i) => i.recipient === email).length;
  expect(byRecipient('tnm001@tenomad.test')).toBe(4);
  // TNM002 quên check-out chiều: ca chiều thành Ro lúc 23:59, không có thông báo giải trình (ADR 0001).
  expect(byRecipient('tnm002@tenomad.test')).toBe(4);
  expect(byRecipient('tnm010@tenomad.test')).toBe(5);
  expect(byRecipient('tnm020@tenomad.test')).toBe(5);
  expect(byRecipient('tnm030@tenomad.test')).toBe(1);
  expect(byRecipient(OWNER)).toBe(1);
  expect(items.every((i) => i.status === 'QUEUED')).toBe(true);
  const ownerReport = items.find((i) => i.recipient === OWNER);
  expect(ownerReport).toMatchObject({ kind: 'REPORT', key: `CARD-${D}-REPORT-DAILY-Admin-${OWNER}` });
  expect(JSON.stringify(ownerReport?.card)).toContain(`${BASE_URL}/bao-cao/ngay/${D}`);

  const log = await fresh.botState.listCards(D);
  expect(log.every((e) => e.status === 'SENT')).toBe(true);
  expect(
    log
      .map((e) => `${vnClock(e.updatedAt).slice(0, 5)} ${targetLabel(e.target)} ${cardLabel(e.intent)}`)
      .sort(),
  ).toEqual(
    [
      ...['TNM001', 'TNM002', 'TNM010', 'TNM020'].flatMap((p) => [
        `08:00 ${p} CHECK_IN MORNING`,
        `12:05 ${p} CHECK_OUT MORNING`,
        `13:30 ${p} CHECK_IN AFTERNOON`,
        `17:35 ${p} CHECK_OUT AFTERNOON`,
      ]),
      '18:00 TNM020 REPORT DAILY Admin',
      '18:00 TNM030 REPORT DAILY Admin',
      `18:00 ${OWNER} REPORT DAILY Admin`,
      '18:00 TNM010 REPORT DAILY Head',
    ].sort(),
  );

  const records = new Map((await fresh.attendance.listInRange(D, D)).map((r) => [r.personnelId, r]));
  expect([...records.keys()].sort()).toEqual(['TNM001', 'TNM002', 'TNM010', 'TNM020']);
  expect(records.get('TNM001')).toMatchObject({
    dailyCode: 'X',
    logworkStatus: 'LOGGED',
    clickUpTasks: '[07:50] Dev — Ghép service',
    shift1Status: 'ON_TIME',
  });
  expect(records.get('TNM002')).toMatchObject({ shift1Status: 'ON_TIME', shift2Status: 'Ro' });
  expect(records.get('TNM020')?.logworkStatus).toBe('NOT_REQUIRED');
  expect(await fresh.attendance.get(recordIdOf(D, 'TNM030'))).toBeNull();
});

// Mail nhắc đi muộn (issue #337): API, lịch sử trên Postgres và client flow thật với `fetch` giả.
describe('gửi Mail nhắc đi muộn qua flow', () => {
  const FLOW_URL = 'https://flow.example.com/late?sig=LATESIG';
  const SECRET = 'late-flow-secret';
  const PATH = '/api/admin/late-reminders/2026-12/TNM001';

  /** Service lúc 18:00 ngày `D`, TNM001 In muộn 22 phút sáng hôm đó. */
  async function setup(appEnv: Config['appEnv'], answer: () => Response | Promise<Response>) {
    const { clock, pg, ports } = await pgWithPeople();
    const bodies: string[] = [];
    const fetch = (async (_url: string, init: RequestInit) => {
      bodies.push(init.body as string);
      return answer();
    }) as unknown as typeof globalThis.fetch;
    const lines: string[] = [];
    const log = (msg: string, meta?: unknown) => void lines.push(`${msg} ${JSON.stringify(meta)}`);
    const service = await buildService(
      { ...config, appEnv, lateReminder: { flowUrl: FLOW_URL, flowSecret: SECRET } },
      { ...ports, clock, lateReminderFetch: fetch, logger: { info: log, error: log } },
    );
    await service.cache.refresh();
    const employee = (await service.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    const base = emptyRecord(employee, D);
    await pg.repos.attendance.mutate(base.recordId, () => ({ ...base, inMorning: vn(D, '08:22') }));
    clock.set(vn(D, '18:00'));
    const app = createApi(service.siteDeps);
    const headers = { Cookie: await sessionCookie(service.siteDeps, 'tnm020@tenomad.test'), Origin: BASE_URL };
    const { version } = (await (await app.request(`${PATH}/preview`, { headers })).json()) as LateReminderPreviewDto;
    return {
      bodies,
      lines,
      send: async () => app.request(`${PATH}/send`, { method: 'POST', headers, body: JSON.stringify({ version, lastSendId: null }) }),
      stored: async () => (await pg.db.query<{ html: string; result: string }>('SELECT * FROM late_reminder_sends')).rows,
    };
  }

  test('10 lượt Send cùng lúc: flow nhận đúng một mail, một lượt được lưu đúng nguyên văn đã gửi, 9 lượt bị từ chối', async () => {
    const s = await setup('production', () => new Response('{"ok":true}', { status: 200 }));

    const statuses = (await Promise.all(Array.from({ length: 10 }, s.send))).map((r) => r.status);

    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);
    expect(s.bodies).toHaveLength(1);
    const body = JSON.parse(s.bodies[0]!) as LateReminderMessage;
    expect(body).toMatchObject({ to: 'tnm001@tenomad.test', cc: ['tnm010@tenomad.test'] });
    const { to, ...content } = body;
    expect(await s.stored()).toMatchObject([
      { personnel_id: 'TNM001', month: '2026-12', recipient: to, ...content, sent_by: 'TNM020', result: 'SENT' },
    ]);
  });

  test('flow lỗi hoặc đứt kết nối kèm URL, secret: không lọt vào câu trả lời, log hay lịch sử', async () => {
    const leak = `${FLOW_URL} ${SECRET}`;
    const answers: [string, () => Response][] = [
      ['FAILED', () => new Response(leak, { status: 502 })],
      [
        'UNKNOWN',
        () => {
          throw new TypeError(`fetch failed: ${leak}`);
        },
      ],
    ];
    for (const [result, answer] of answers) {
      const s = await setup('production', answer);
      const res = await s.send();
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(JSON.parse(text)).toMatchObject({ result });
      const seen = [text, ...s.lines, JSON.stringify(await s.stored())].join('\n');
      expect(seen).toContain('Gửi Mail nhắc đi muộn không thành công');
      for (const secret of [FLOW_URL, 'LATESIG', SECRET]) expect(seen).not.toContain(secret);
    }
  });

  test('development không gọi flow dù đã đặt URL: chỉ ghi log người nhận và tiêu đề', async () => {
    const s = await setup('development', () => new Response('', { status: 200 }));
    expect(await (await s.send()).json()).toMatchObject({ result: 'SENT' });
    expect(s.bodies).toEqual([]);
    expect(s.lines.join('\n')).toContain('tnm001@tenomad.test');
    expect(await s.stored()).toMatchObject([{ result: 'SENT' }]);
  });
});

// Bảng giờ (issue #151): service dựng client flow từ `config.timesheet` và đưa cho jobs; không có URL thì jobs không
// có cổng, slot 23:00 không gọi gì.
describe('sync Bảng giờ qua flow', () => {
  afterEach(() => closeTestDatabases());

  const FLOW_URL = 'https://flow.example.com/timesheet?sig=SIG';

  function fakeFetch(status: number) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = ((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response('', { status }));
    }) as unknown as typeof globalThis.fetch;
    return { fetch, calls };
  }

  /** Service lúc 23:01 ngày `D`: `bootstrap` chạy bù slot 23:00 của `D`. */
  async function runAt2301(timesheet: Config['timesheet'], status = 200) {
    const { clock, pg, ports } = await pgWithPeople();
    const f = fakeFetch(status);
    const service = await buildService(
      { ...config, timesheet },
      { ...ports, clock, timesheetFetch: f.fetch, logger: { info: () => undefined, error: () => undefined } },
    );
    clock.set(vn(D, '23:01'));
    await service.cache.refresh();
    await service.jobs.bootstrap();
    const alerts = (await pg.repos.notifications.listInRange(D, D)).filter(
      (i) => i.kind === 'ADMIN_ALERT' && i.key.includes('TIMESHEET-SYNC'),
    );
    return { calls: f.calls, alerts };
  }

  test('có TIMESHEET_FLOW_URL: slot 23:00 POST các dòng Bảng giờ tới flow, kèm X-HR-Secret', async () => {
    const { calls, alerts } = await runAt2301({ flowUrl: FLOW_URL, flowSecret: 'ts-secret' });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(FLOW_URL);
    expect(new Headers(calls[0]!.init.headers).get('X-HR-Secret')).toBe('ts-secret');
    const body = JSON.parse(calls[0]!.init.body as string) as { rows: { key: string }[] };
    expect(body.rows.map((r) => r.key).sort()).toEqual([
      'ATT-20261208-TNM001',
      'ATT-20261208-TNM002',
      'ATT-20261208-TNM010',
      'ATT-20261208-TNM020',
    ]);
    expect(alerts).toEqual([]);
  });

  test('flow trả lỗi: Nhóm Admin nhận cảnh báo của lượt sync, không lộ URL', async () => {
    const { alerts } = await runAt2301({ flowUrl: FLOW_URL, flowSecret: 'ts-secret' }, 502);

    expect(alerts.length).toBeGreaterThan(0);
    expect(JSON.stringify(alerts.map((a) => a.card))).not.toContain(FLOW_URL);
  });

  test('không có TIMESHEET_FLOW_URL: slot 23:00 không gọi flow, không báo Admin', async () => {
    const { calls, alerts } = await runAt2301(null, 502);

    expect(calls).toEqual([]);
    expect(alerts).toEqual([]);
  });
});
