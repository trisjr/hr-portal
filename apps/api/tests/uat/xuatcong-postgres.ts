// Một lần xuất công 12/2026 trên Postgres (PGlite) với dữ liệu mẫu của UAT #16: mọi repo là repo Postgres thật,
// bọc bởi RepoCache thật và jobs (`rescanLeaves`) thật như service đang chạy (plan P2 Q1).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { exportMonth } from '../../src/bot/commands/export.js';
import type { BotDeps } from '../../src/bot/deps.js';
import { LoggingCardSender } from '../../src/bot/logging-card-sender.js';
import { SHIFTS } from '../../src/shared/testing/fixtures.js';
import { createLogworkSource } from '../../src/data/logwork-source.js';
import { createPgRepos } from '../../src/data/postgres/index.js';
import { openTestDatabase } from '../../src/data/testing/pglite.js';
import { attendanceRules } from '../../src/domain/index.js';
import { createMonthlyExporter } from '../../src/export/index.js';
import { createJobs, createRepoCache } from '../../src/jobs/index.js';
import { createReportDatasetLoader } from '../../src/reports/index.js';
import { FakeClock } from '../../src/shared/fakes/fake-clock.js';
import { RecordingCardSender } from '../../src/shared/fakes/recording-card-sender.js';
import type { Unit } from '../../src/shared/model/unit.js';
import {
  ADMIN,
  EXPORT_AT,
  GO_LIVE,
  PROXY_LOG,
  SAMPLE_HOLIDAYS,
  SAMPLE_LEAVES,
  SAMPLE_REQUESTS,
  sampleEmployees,
  sampleRecords,
} from './sample-month.js';

export async function xuatcongOnPostgres() {
  const clock = new FakeClock(EXPORT_AT);
  const pg = await createPgRepos({
    db: await openTestDatabase(),
    exportsDir: join(mkdtempSync(join(tmpdir(), 'hr-portal-uat16-')), 'exports'),
    baseUrl: 'https://hr.example.com',
    clock,
  });
  const db = pg.repos;

  // Dữ liệu nạp sẵn (như đã có trong DB), không tính vào thời gian của lệnh.
  const employees = [];
  // employees.unit_id có khóa ngoại tới units: tạo Unit trước, rồi thay id giả của mẫu bằng id thật.
  const units = new Map<string, Unit>();
  for (const e of sampleEmployees()) {
    if (e.unit && !units.has(e.unit.name)) {
      const added = await db.units.add(e.unit.name);
      units.set(e.unit.name, { id: added!.id, name: added!.name });
    }
    employees.push(await pg.writer.upsertEmployee({ ...e, unit: e.unit ? units.get(e.unit.name)! : null }));
  }
  for (const l of SAMPLE_LEAVES) await pg.writer.addLeave(l);
  for (const h of SAMPLE_HOLIDAYS) await pg.writer.addHoliday(h);
  const records = sampleRecords(employees);
  for (const r of records) await db.attendance.mutate(r.recordId, () => r);
  for (const r of SAMPLE_REQUESTS) {
    await db.requests.create(r);
    await db.requests.mutate(r.requestId, () => r);
  }
  await db.logs.append([PROXY_LOG]);

  const cache = createRepoCache(
    { employees: db.employees, leaves: db.leaves, holidays: db.holidays, swapWorkdays: db.swapWorkdays, botState: db.botState },
    clock,
  );
  const data = {
    employees: cache.employees,
    leaves: cache.leaves,
    holidays: cache.holidays,
    swapWorkdays: cache.swapWorkdays,
    attendance: db.attendance,
    requests: db.requests,
    logs: db.logs,
    logworkEntries: db.logworkEntries,
    logworkProjects: db.logworkProjects,
    botState: cache.botState,
  };
  const loader = createReportDatasetLoader({ ...data, notifications: db.notifications });
  const exporter = createMonthlyExporter({ loader, rules: attendanceRules, shifts: SHIFTS, goLiveDate: GO_LIVE, store: db.exportStore });
  const logger = { info: () => {}, error: () => {} };
  const config: BotDeps['config'] = {
    shifts: SHIFTS,
    goLiveDate: GO_LIVE,
    site: { baseUrl: 'https://hr.example.com', sessionSecret: 'uat-session-secret-0123456789abcdef' },
    ownerEmail: 'owner@tenomad.test',
  };
  const cards = new LoggingCardSender(new RecordingCardSender(clock), data.botState);
  const logwork = createLogworkSource(db.logworkEntries);
  const jobs = createJobs({
    clock,
    rules: attendanceRules,
    logwork,
    cards,
    exporter,
    logger,
    ...data,
    config,
    refreshCache: () => cache.refresh(),
    checkOutReminderDelayMinutes: 5,
    clickUp: null,
    units: db.units,
    clickUpArchives: db.clickUpArchives,
    clickUpUserLinks: db.clickUpUserLinks,
    timesheet: null,
    timesheetHashes: db.timesheetHashes,
  });
  const deps: BotDeps = {
    clock,
    rules: attendanceRules,
    logwork,
    cards,
    exporter,
    rescanLeaves: jobs.rescanLeaves,
    logger,
    ...data,
    config,
  };

  // Làm nóng cache và snapshot như service đã khởi động; không tính vào lượt gọi /xuatcong.
  await jobs.rescanLeaves();

  const actor = (await deps.employees.list()).find((e) => e.personnelId === ADMIN);
  if (actor === undefined) throw new Error(`Không có ${ADMIN} trong dữ liệu mẫu`);
  const started = performance.now();
  const result = await exportMonth(deps, actor, '12/2026');
  const elapsedMs = performance.now() - started;
  return { result, records, elapsedMs, exportReader: pg.exportReader };
}
