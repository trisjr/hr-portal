// Chỉ test dùng. Chữ ký `createHarness` cố định: jobs, UAT và stress cùng dùng.
import { FIXTURE_EMPLOYEES, SHIFTS, type TestLogger } from '../../bot/testing/fixtures.js';
import type { BotDeps } from '../../bot/deps.js';
import { LoggingCardSender } from '../../bot/logging-card-sender.js';
import { attendanceRules } from '../../domain/index.js';
import { createLogworkSource } from '../../data/logwork-source.js';
import { createMonthlyExporter } from '../../export/index.js';
import { createEventHub } from '../../realtime/hub.js';
import type { SiteDeps } from '../../site/deps.js';
import { createReportBuilder, createReportDatasetLoader } from '../../reports/index.js';
import { FakeClickUp } from '../../shared/fakes/fake-clickup.js';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { FakeTimesheetList } from '../../shared/fakes/fake-timesheet-list.js';
import { InMemoryExportStore } from '../../shared/fakes/in-memory-export-store.js';
import { InMemoryEmployeeWriter } from '../../shared/fakes/in-memory-employee-writer.js';
import { createInMemoryRepos } from '../../shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from '../../shared/fakes/recording-card-sender.js';
import type { Employee } from '../../shared/model/employee.js';
import type { ShiftConfig } from '../../shared/ports/attendance-rules.js';
import type { ReferenceDataWriter } from '../../shared/ports/reference-data.js';
import { parseLocalDate, type LocalDate } from '../../shared/time.js';
import { createRepoCache } from '../cache.js';
import { createJobs } from '../index.js';
import { createReferenceData, type ReferenceDataDeps } from '../reference-data.js';
import type { JobDeps, Jobs } from '../types.js';
import { FaultyCardSender } from './faulty-card-sender.js';

export interface HarnessOptions {
  /** Giờ khởi đầu của `FakeClock`. */
  now: Date;
  /** Mặc định 2026-12-01, như `makeTestDeps` của `src/bot/testing`. */
  goLiveDate?: LocalDate;
  shifts?: ShiftConfig;
  /** Mặc định `FIXTURE_EMPLOYEES`. */
  employees?: Omit<Employee, 'id'>[];
  /** Mặc định `HARNESS_OWNER_EMAIL`. */
  ownerEmail?: string;
  /** `false`: như chưa đặt `CLICKUP_ARCHIVE_TOKEN` (site không có ClickUp). Mặc định bật, dùng `clickUp` giả. */
  clickUpArchiveEnabled?: boolean;
  /** `false`: như chưa đặt `TIMESHEET_FLOW_URL` (jobs không có cổng Bảng giờ). Mặc định bật, dùng List giả. */
  timesheetSyncEnabled?: boolean;
}

export const HARNESS_OWNER_EMAIL = 'owner@tenomad.com';

/**
 * Dựng cả hệ thống trên bộ nhớ, dùng domain, báo cáo và exporter **thật**. `cards` là `LoggingCardSender`
 * bọc `faults` (bật lỗi gửi theo người nhận) bọc `recorder`, nên nhật ký thẻ (`repos.botState`) và danh sách
 * `recorder.sent` luôn khớp nhau.
 *
 * `repos` là repo gốc: dùng `repos.leaves.seed/update/remove` để giả lập HR sửa SharePoint. Jobs và handler đọc
 * `HR_Employees`, `HR_Leaves`, `HR_Holidays` qua `cache` (cache thật), nên thay đổi của HR chỉ
 * hiện ra sau `cache.refresh()` (đầu mỗi slot, vòng 5 phút, `bootstrap`, `rescanLeaves`).
 */
export function createHarness(options: HarnessOptions) {
  const clock = new FakeClock(options.now);
  const repos = createInMemoryRepos(clock);
  const people = repos.employees.seed(options.employees ?? FIXTURE_EMPLOYEES);
  repos.units.seedFromEmployees(people);
  const cache = createRepoCache(
    {
      employees: repos.employees,
      leaves: repos.leaves,
      holidays: repos.holidays,
      swapWorkdays: repos.swapWorkdays,
      botState: repos.botState,
    },
    clock,
  );
  const exportStore = new InMemoryExportStore();
  const clickUp = new FakeClickUp();
  const timesheet = new FakeTimesheetList();
  const recorder = new RecordingCardSender(clock);
  const faults = new FaultyCardSender(recorder);
  const cards = new LoggingCardSender(faults, repos.botState);
  const rules = attendanceRules;
  const shifts = options.shifts ?? SHIFTS;
  const goLiveDate = options.goLiveDate ?? parseLocalDate('2026-12-01');
  const lines: string[] = [];
  const logger: TestLogger = {
    lines,
    info: (msg, meta) => lines.push(`INFO ${msg} ${JSON.stringify(meta ?? {})}`),
    error: (msg, meta) => lines.push(`ERROR ${msg} ${JSON.stringify(meta ?? {})}`),
  };
  const config: BotDeps['config'] = {
    shifts,
    goLiveDate,
    site: { baseUrl: 'https://hr.example.com', sessionSecret: 'harness-session-secret-0123456789ab' },
    ownerEmail: options.ownerEmail ?? HARNESS_OWNER_EMAIL,
  };
  const dataRepos = {
    ...repos,
    employees: cache.employees,
    leaves: cache.leaves,
    holidays: cache.holidays,
    swapWorkdays: cache.swapWorkdays,
    botState: cache.botState,
  };
  const loader = createReportDatasetLoader(dataRepos);
  const exporter = createMonthlyExporter({ loader, rules, shifts, goLiveDate, store: exportStore });

  const jobDeps: JobDeps = {
    clock,
    rules,
    logwork: createLogworkSource(repos.logworkEntries),
    cards,
    exporter,
    logger,
    employees: dataRepos.employees,
    leaves: dataRepos.leaves,
    holidays: dataRepos.holidays,
    swapWorkdays: dataRepos.swapWorkdays,
    attendance: dataRepos.attendance,
    requests: dataRepos.requests,
    logs: dataRepos.logs,
    logworkEntries: dataRepos.logworkEntries,
    logworkCategories: dataRepos.logworkCategories,
    botState: dataRepos.botState,
    config,
    refreshCache: () => cache.refresh(),
    clickUp: options.clickUpArchiveEnabled === false ? null : clickUp,
    units: repos.units,
    clickUpArchives: repos.clickUpArchives,
    timesheet: options.timesheetSyncEnabled === false ? null : timesheet,
    timesheetHashes: repos.timesheetHashes,
  };

  const harness = {
    clock,
    repos,
    people,
    exportStore,
    /** ClickUp giả: thêm Folder bằng `clickUp.addFolder`, đọc task đã ghi ở `clickUp.tasks`. */
    clickUp,
    /** List Bảng giờ giả: dòng ở `timesheet.rows`, các lô đã gửi ở `timesheet.calls`. */
    timesheet,
    recorder,
    cards,
    rules,
    logger,
    config,
    /** Dựng báo cáo như trang báo cáo trên site: jobs chỉ gửi link, không dựng nội dung. */
    loader,
    reportBuilder: createReportBuilder({ rules, shifts }),
    jobDeps,
    jobs: createJobs(jobDeps),
    /** Handler dùng bản này; `rescanLeaves` luôn trỏ tới `harness.jobs` hiện tại. */
    botDeps: undefined as unknown as BotDeps,
    /** Như `botDeps` kèm bộ dựng báo cáo: đưa cho `createServer`, `createApi` và `loadReport`. */
    siteDeps: undefined as unknown as SiteDeps,
    /** Giả lập process khởi động lại: Jobs mới (`ran` rỗng) trên cùng repo và nhật ký thẻ. */
    restart(): Jobs {
      harness.jobs = createJobs(jobDeps);
      return harness.jobs;
    },
    /** Cache thật bọc `repos.employees`, `leaves`, `holidays`, `swapWorkdays`. */
    cache,
    /** Bật, tắt lỗi gửi theo người nhận (nằm giữa `cards` và `recorder`). */
    faults,
    /** Module ghi dữ liệu nền trên repo và cache của harness, như `siteDeps.referenceData`; `overrides` thay một phần phụ thuộc (vd. làm mới cache lỗi). */
    buildReferenceData(overrides: Partial<ReferenceDataDeps> = {}): ReferenceDataWriter {
      // `rescanLeaves` của `botDeps` trỏ tới `harness.jobs` hiện tại, kể cả sau `restart()`.
      return createReferenceData({
        ...harness.botDeps,
        hrWriter: new InMemoryEmployeeWriter(repos.employees),
        holidayWriter: repos.holidays,
        swapWorkdayWriter: repos.swapWorkdays,
        units: repos.units,
        refreshCache: () => cache.refresh(),
        ...overrides,
      });
    },
  };
  harness.botDeps = { ...jobDeps, rescanLeaves: () => harness.jobs.rescanLeaves() };
  harness.siteDeps = {
    ...harness.botDeps,
    reports: harness.reportBuilder,
    loader,
    exportReader: exportStore,
    units: repos.units,
    referenceData: harness.buildReferenceData(),
    employeeRepo: repos.employees,
    clickUp: options.clickUpArchiveEnabled === false ? null : clickUp,
    clickUpArchives: repos.clickUpArchives,
    logworkDrafts: repos.logworkDrafts,
    events: createEventHub(),
    syncTimesheetNow: options.timesheetSyncEnabled === false ? null : (requestedBy) => harness.jobs.syncTimesheetNow(requestedBy),
  };
  return harness;
}

export type Harness = ReturnType<typeof createHarness>;
