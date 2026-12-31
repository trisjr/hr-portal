// Chỉ test dùng. Chữ ký `createHarness` cố định: jobs, UAT và stress cùng dùng.
import { FIXTURE_EMPLOYEES, type TestLogger } from '../../bot/testing/fixtures.js';
import { SHIFTS } from '../../shared/testing/fixtures.js';
import { buildCore } from '../../service.js';
import { FakeClickUp } from '../../shared/fakes/fake-clickup.js';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { FakeLateReminderMail } from '../../shared/fakes/fake-late-reminder-mail.js';
import { FakeTimesheetList } from '../../shared/fakes/fake-timesheet-list.js';
import { InMemoryExportStore } from '../../shared/fakes/in-memory-export-store.js';
import { InMemoryEmployeeWriter } from '../../shared/fakes/in-memory-employee-writer.js';
import { createInMemoryRepos } from '../../shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from '../../shared/fakes/recording-card-sender.js';
import type { Employee } from '../../shared/model/employee.js';
import type { ShiftConfig } from '../../shared/ports/attendance-rules.js';
import type { PersonalAccessTokenStore } from '../../shared/ports/personal-access-tokens.js';
import type { ReferenceDataWriter } from '../../shared/ports/reference-data.js';
import { testConfig } from '../../shared/testing/config.js';
import { parseLocalDate, type LocalDate } from '../../shared/time.js';
import { createJobs } from '../index.js';
import { createReferenceData, type ReferenceDataDeps } from '../reference-data.js';
import type { Jobs } from '../types.js';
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
  /** `false`: như chưa đặt `LATE_REMINDER_FLOW_URL` (không gửi được Mail nhắc đi muộn). Mặc định bật, dùng flow giả. */
  lateReminderEnabled?: boolean;
  /** Có kho token: như bật `MCP_ENABLED` (`/mcp` và API token cá nhân). Mặc định tắt. */
  personalAccessTokens?: PersonalAccessTokenStore;
}

export const HARNESS_OWNER_EMAIL = 'owner@tenomad.com';

/**
 * Dựng cả hệ thống trên bộ nhớ qua lõi lắp ráp của production (`buildCore`): domain, báo cáo, exporter, cache có tín
 * hiệu và hub realtime **thật**. `cards` là `LoggingCardSender` của lõi bọc `faults` (bật lỗi gửi theo người nhận)
 * bọc `recorder`, nên nhật ký thẻ (`repos.botState`) và danh sách `recorder.sent` luôn khớp nhau.
 *
 * `repos` là repo gốc, chưa bọc tín hiệu: dùng `repos.leaves.seed/update/remove` để giả lập HR sửa dữ liệu từ tiến
 * trình khác (`import:hr`). Ghi thẳng vào đó không phát tín hiệu. Jobs và handler đọc `HR_Employees`, `HR_Leaves`,
 * `HR_Holidays` qua `cache`, nên thay đổi chỉ hiện ra sau `cache.refresh()` (đầu mỗi slot, vòng 5 phút,
 * `bootstrap`, `rescanLeaves`). Ghi qua handler hoặc `siteDeps.referenceData` thì phát tín hiệu trên
 * `siteDeps.events` như production.
 */
export function createHarness(options: HarnessOptions) {
  const clock = new FakeClock(options.now);
  const repos = createInMemoryRepos(clock);
  const people = repos.employees.seed(options.employees ?? FIXTURE_EMPLOYEES);
  repos.units.seedFromEmployees(people);
  const exportStore = new InMemoryExportStore();
  const clickUp = new FakeClickUp();
  const timesheet = new FakeTimesheetList();
  const lateReminderMail = new FakeLateReminderMail();
  const recorder = new RecordingCardSender(clock);
  const faults = new FaultyCardSender(recorder);
  const hrWriter = new InMemoryEmployeeWriter(repos.employees);
  const lines: string[] = [];
  const logger: TestLogger = {
    lines,
    info: (msg, meta) => lines.push(`INFO ${msg} ${JSON.stringify(meta ?? {})}`),
    error: (msg, meta) => lines.push(`ERROR ${msg} ${JSON.stringify(meta ?? {})}`),
  };
  const timesheetEnabled = options.timesheetSyncEnabled !== false;
  const clickUpEnabled = options.clickUpArchiveEnabled !== false;
  const core = buildCore(
    testConfig({
      goLiveDate: options.goLiveDate ?? parseLocalDate('2026-12-01'),
      shifts: options.shifts ?? SHIFTS,
      ownerEmail: options.ownerEmail ?? HARNESS_OWNER_EMAIL,
      // Có mục `timesheet` là bật sync Bảng giờ như production; cổng thật được thay bằng List giả bên dưới.
      timesheet: timesheetEnabled ? { flowUrl: 'https://flow.example.com/timesheet', flowSecret: 'harness-timesheet-secret' } : null,
      lateReminder:
        options.lateReminderEnabled === false ? null : { flowUrl: 'https://flow.example.com/late', flowSecret: 'harness-late-secret' },
      mcp: { enabled: options.personalAccessTokens !== undefined },
    }),
    {
      repos: { ...repos, exportStore },
      cards: faults,
      exportReader: exportStore,
      hrWriter,
      clickUp: clickUpEnabled ? clickUp : null,
      timesheet,
      lateReminderMail,
      personalAccessTokens: options.personalAccessTokens,
      clock,
      logger,
    },
  );

  const harness = {
    clock,
    repos,
    people,
    exportStore,
    /** ClickUp giả: thêm Folder bằng `clickUp.addFolder`, đọc task đã ghi ở `clickUp.tasks`. */
    clickUp,
    /** List Bảng giờ giả: dòng ở `timesheet.rows`, các lô đã gửi ở `timesheet.calls`. */
    timesheet,
    /** Flow Mail nhắc đi muộn giả: mail đã nhận ở `lateReminderMail.mails`, đổi câu trả lời bằng `answer`. */
    lateReminderMail,
    recorder,
    cards: core.cards,
    rules: core.deps.rules,
    logger,
    config: core.deps.config,
    /** Dựng báo cáo như trang báo cáo trên site: jobs chỉ gửi link, không dựng nội dung. */
    loader: core.siteDeps.loader,
    reportBuilder: core.siteDeps.reports,
    jobDeps: core.jobDeps,
    /** `Jobs` hiện tại của lõi; gán `h.jobs = …` (vd. scheduler tùy chọn) thì `botDeps`, `siteDeps` đi theo bản mới. */
    get jobs(): Jobs {
      return core.jobs;
    },
    set jobs(jobs: Jobs) {
      core.replaceJobs(jobs);
    },
    /** Handler dùng bản này; `rescanLeaves` luôn trỏ tới `harness.jobs` hiện tại. */
    botDeps: core.deps,
    /** Như `botDeps` kèm bộ dựng báo cáo: đưa cho `createServer`, `createApi` và `loadReport`. */
    siteDeps: core.siteDeps,
    /** Giả lập process khởi động lại: Jobs mới (`ran` rỗng) trên cùng repo và nhật ký thẻ. */
    restart(): Jobs {
      harness.jobs = createJobs(core.jobDeps);
      return harness.jobs;
    },
    /** Cache thật bọc `repos.employees`, `leaves`, `holidays`, `swapWorkdays`, có phát tín hiệu realtime khi làm mới. */
    cache: core.cache,
    /** Bật, tắt lỗi gửi theo người nhận (nằm giữa `cards` và `recorder`). */
    faults,
    /** Nhân viên fixture theo personnelId; không có thì ném lỗi. */
    employee(personnelId: string): Employee {
      const found = people.find((p) => p.personnelId === personnelId);
      if (!found) throw new Error(`Không có ${personnelId} trong fixture`);
      return found;
    },
    /** Module ghi dữ liệu nền trên repo và cache của harness, như `siteDeps.referenceData`; `overrides` thay một phần phụ thuộc (vd. làm mới cache lỗi). */
    buildReferenceData(overrides: Partial<ReferenceDataDeps> = {}): ReferenceDataWriter {
      // `rescanLeaves` của `botDeps` trỏ tới `Jobs` hiện tại của lõi, kể cả sau `restart()`.
      return createReferenceData({
        ...core.deps,
        hrWriter,
        holidayWriter: repos.holidays,
        swapWorkdayWriter: repos.swapWorkdays,
        units: repos.units,
        refreshCache: () => core.cache.refresh(),
        ...overrides,
      });
    },
  };
  return harness;
}

export type Harness = ReturnType<typeof createHarness>;
