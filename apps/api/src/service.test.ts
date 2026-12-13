// Một ngày làm việc đầy đủ qua `buildService` trên Postgres (PGlite), flow giả: lộ lỗi nối dây
// (cache bọc sai repo, `key` unique, dispatcher) ở mức service. Đọc lại nhật ký `CARD`, `notifications` và
// bản ghi chấm công qua repo Postgres thật.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { handlePunch } from './bot/handlers/punch.js';
import { vn } from './bot/testing/fixtures.js';
import { createPgRepos } from './data/postgres/index.js';
import { closeTestDatabases, openTestDatabase } from './data/testing/pglite.js';
import type { FlowClient } from './notify/flow-client.js';
import type { Jobs } from './jobs/index.js';
import { buildCore, buildService } from './service.js';
import { FakeClock } from './shared/fakes/fake-clock.js';
import { InMemoryEmployeeWriter } from './shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from './shared/fakes/in-memory-export-store.js';
import { createInMemoryRepos } from './shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from './shared/fakes/recording-card-sender.js';
import { testConfig } from './shared/testing/config.js';
import type { Config } from './shared/config.js';
import type { Employee } from './shared/model/employee.js';
import type { Unit } from './shared/model/unit.js';
import { recordIdOf } from './shared/model/attendance.js';
import { parseLocalDate } from './shared/time.js';
import { cardLabel, vnClock } from './jobs/testing/day.js';
import { targetLabel } from './shared/ports/card-sender.js';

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
    await pg.writer.upsertEmployee({
      personnelId: p.personnelId!,
      fullName: p.fullName!,
      email: `${p.personnelId!.toLowerCase()}@tenomad.test`,
      unit: p.unit ? units.get(p.unit)! : null,
      role: p.role!,
      attendanceRequired: p.attendanceRequired ?? true,
      logworkRequired: p.logworkRequired ?? true,
      active: true,
      startDate: parseLocalDate('2026-01-01'),
      endDate: null,
      unitHistory: null,
      shortName: null,
      clickUpSyncEnabled: false,
    });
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
    await pg.repos.logworkEntries.add({ personnelId, workDate: D, addedAt: clock.now(), category: 'Dev', content: 'Ghép service', links: [] });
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
    { at: vn(D, '12:01'), run: press(p, 'CHECK_OUT', 'MORNING') },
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
        `12:00 ${p} CHECK_OUT MORNING`,
        `13:30 ${p} CHECK_IN AFTERNOON`,
        `17:30 ${p} CHECK_OUT AFTERNOON`,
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

// Lõi lắp ráp giữ `Jobs` hiện tại: harness thay `Jobs` khi giả lập khởi động lại, handler và site phải đi theo.
describe('buildCore: thay Jobs hiện tại', () => {
  test('thay Jobs thì rescanLeaves (handler, ghi Ngày lễ) và syncTimesheetNow lượt sau đi vào Jobs mới', async () => {
    const clock = new FakeClock(vn(D, '09:00'));
    const repos = createInMemoryRepos(clock);
    const exportStore = new InMemoryExportStore();
    const core = buildCore(testConfig({ goLiveDate: D, timesheet: { flowUrl: 'https://flow.example.com/ts', flowSecret: 's' } }), {
      repos: { ...repos, exportStore },
      cards: new RecordingCardSender(clock),
      exportReader: exportStore,
      hrWriter: new InMemoryEmployeeWriter(repos.employees),
      clock,
      logger: { info: () => undefined, error: () => undefined },
    });
    const calls: string[] = [];
    const next: Jobs = {
      ...core.jobs,
      rescanLeaves: () => {
        calls.push('rescan');
        return Promise.resolve();
      },
      syncTimesheetNow: (requestedBy) => {
        calls.push(`sync ${requestedBy}`);
        return { kind: 'busy' };
      },
    };

    core.replaceJobs(next);
    await core.deps.rescanLeaves();
    await core.siteDeps.referenceData.addHolidays([parseLocalDate('2026-12-24')], 'Giáng sinh');
    const started = core.siteDeps.syncTimesheetNow?.('TNM020');

    expect(core.jobs).toBe(next);
    expect(started).toEqual({ kind: 'busy' });
    expect(calls).toEqual(['rescan', 'rescan', 'sync TNM020']);
  });
});
