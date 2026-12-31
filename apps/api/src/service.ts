// Ghép các module thành service (plan P2 mục 3). `buildCore` là chỗ lắp chung của mọi môi trường; `buildService` thêm
// phần riêng của production. `main.ts` gọi `buildService` với Postgres và flow thật; test gọi trên Postgres trong bộ
// nhớ (PGlite) và flow giả.
import type { BotDeps, BotLogger } from './bot/deps.js';
import { LoggingCardSender } from './bot/logging-card-sender.js';
import type { ViewDeps } from './bot/views.js';
import { attendanceRules } from './domain/index.js';
import { createLogworkSource } from './data/logwork-source.js';
import { createMonthlyExporter } from './export/index.js';
import { createJobs, createRepoCache, type JobDeps, type Jobs, type RepoCache } from './jobs/index.js';
import { createReferenceData } from './jobs/reference-data.js';
import { createDispatcher, type Dispatcher } from './notify/dispatcher.js';
import type { FlowClient } from './notify/flow-client.js';
import { NotificationSender } from './notify/notification-sender.js';
import { createEventHub } from './realtime/hub.js';
import { withCacheSignals } from './realtime/signalling-cache.js';
import { withSignals } from './realtime/signalling-repos.js';
import { createReportBuilder, createReportDatasetLoader } from './reports/index.js';
import { clockFromConfig } from './shared/clock.js';
import { createLateReminderFlowClient, createLogOnlyLateReminderClient } from './late-reminder/flow-client.js';
import { createTimesheetFlowClient } from './timesheet/flow-client.js';
import type { Config } from './shared/config.js';
import type { AgentMessageStore } from './shared/ports/agent-messages.js';
import type { AppRepos } from './shared/ports/app-repos.js';
import type { CardSender } from './shared/ports/card-sender.js';
import type { ClickUpPort } from './shared/ports/clickup.js';
import type { Clock } from './shared/ports/clock.js';
import type { EventHub } from './shared/ports/events.js';
import type { ExportReader } from './shared/ports/export-store.js';
import type { HrDataWriter } from './shared/ports/hr-writer.js';
import type { LateReminderMailPort } from './shared/ports/late-reminder-mail.js';
import type { LoginService, LoginStore } from './shared/ports/login.js';
import type { NotificationOutbox } from './shared/ports/outbox.js';
import type { PersonalAccessTokenStore } from './shared/ports/personal-access-tokens.js';
import type { TimesheetPort } from './shared/ports/timesheet.js';
import type { EmployeeRepo } from './shared/ports/repos.js';
import type { SiteDeps } from './site/deps.js';
import { createLoginService } from './site/login-service.js';

/** Adapter chung của lõi (trừ kênh gửi thẻ, cổng Bảng giờ và cổng Mail nhắc đi muộn, `buildService` tự dựng) cộng phần riêng của production. */
export interface ServicePorts extends Omit<CoreAdapters, 'cards' | 'timesheet' | 'lateReminderMail' | 'agentMessages'> {
  outbox: NotificationOutbox;
  loginStore: LoginStore;
  /** Các bản flow gửi thông báo; ít nhất một. */
  flows: FlowClient[];
  /** Kho Tin agent; bỏ trống thì `/mcp` không có tool gửi tin. */
  agentMessages?: AgentMessageStore;
}

export interface Service {
  /** Cho handler của site; `rescanLeaves` là của `jobs`. */
  deps: BotDeps;
  /** `deps` kèm bộ dựng báo cáo, cho `createServer`. */
  siteDeps: SiteDeps;
  jobs: Jobs;
  /** `main.ts` gọi `start()` lúc khởi động và chờ `stop()` lúc tắt. */
  dispatcher: Dispatcher;
  login: LoginService;
  /** `main.ts` chờ `cache.refresh()` đầu tiên rồi mới chạy `jobs` (Q11). */
  cache: RepoCache;
  clock: Clock;
  logger: BotLogger;
}

export const consoleLogger: BotLogger = {
  info: (msg, meta) => console.log(msg, JSON.stringify(meta ?? {})),
  error: (msg, meta) => console.error(msg, JSON.stringify(meta ?? {})),
};

/**
 * Bộ adapter mỗi môi trường tự chọn; lõi dựng phần còn lại. `cards` là kênh gửi thẻ, lõi luôn bọc `LoggingCardSender`
 * (nhật ký thẻ trong `botState`). Kênh cần đọc nhân viên qua cache của lõi (`NotificationSender`) thì truyền dạng hàm.
 */
export interface CoreAdapters {
  repos: AppRepos;
  cards: CardSender | ((data: { employees: EmployeeRepo }) => CardSender);
  exportReader: ExportReader;
  /** Trang Nhân viên ghi qua đây. */
  hrWriter: Pick<HrDataWriter, 'upsertEmployee'>;
  /** Ghi bản lưu ClickUp; bỏ trống hoặc `null` khi chưa có `CLICKUP_ARCHIVE_TOKEN` (tính năng tắt). */
  clickUp?: ClickUpPort | null;
  /** `fetch` của client flow Bảng giờ; mặc định `fetch` toàn cục. Test truyền bản giả. */
  timesheetFetch?: typeof fetch;
  /** Cổng Bảng giờ dựng sẵn (test truyền List giả); bỏ trống thì dựng client flow từ `config.timesheet`. `config.timesheet = null` thì luôn không có cổng. */
  timesheet?: TimesheetPort;
  /** `fetch` của client flow Mail nhắc đi muộn; mặc định `fetch` toàn cục. Test truyền bản giả. */
  lateReminderFetch?: typeof fetch;
  /** Cổng gửi Mail nhắc đi muộn dựng sẵn (bản giả); bỏ trống thì dựng từ `config.lateReminder`. `config.lateReminder = null` thì luôn không có cổng. */
  lateReminderMail?: LateReminderMailPort;
  /** Kho token cá nhân; chỉ dùng khi `config.mcp.enabled` (`MCP_ENABLED` bật). */
  personalAccessTokens?: PersonalAccessTokenStore;
  /** Gửi Tin agent; `buildService` ghép kho với dispatcher. */
  agentMessages?: SiteDeps['agentMessages'];
  /** Mặc định: `clockFromConfig(config)` (giờ dev khi có `DEV_CLOCK_START`). */
  clock?: Clock;
  logger?: BotLogger;
}

/** Phần dùng chung của mọi môi trường (production, harness, server giả dữ liệu của `pnpm dev`, test). */
export interface Core {
  deps: BotDeps;
  siteDeps: SiteDeps;
  jobDeps: JobDeps;
  /** `Jobs` hiện tại; `deps.rescanLeaves` và `siteDeps.syncTimesheetNow` luôn gọi vào bản này. */
  readonly jobs: Jobs;
  /** Thay `Jobs` hiện tại (test giả lập khởi động lại); production không bao giờ gọi. */
  replaceJobs(jobs: Jobs): void;
  /** `cards` của adapter đã bọc `LoggingCardSender`, cũng là `deps.cards`, `jobDeps.cards`. */
  cards: LoggingCardSender;
  /** Cache đã bọc tín hiệu realtime. */
  cache: RepoCache;
  events: EventHub;
  clock: Clock;
  logger: BotLogger;
}

/**
 * Repo (bọc tín hiệu) → cache (`HR_Employees`, `HR_Leaves`, `HR_Holidays`; G2) → domain → logwork → báo cáo, exporter →
 * `cards` bọc bởi `LoggingCardSender` → `createJobs`. `rescanLeaves` và `syncTimesheetNow` trỏ tới `Jobs` hiện tại.
 */
export function buildCore(config: Config, adapters: CoreAdapters): Core {
  const clock = adapters.clock ?? clockFromConfig(config);
  const logger = adapters.logger ?? consoleLogger;
  // Repo ghi được bọc để phát tín hiệu realtime sau mỗi lần ghi (ADR 0006); mọi handler và job dùng bản bọc.
  const events = createEventHub();
  const repos = withSignals(adapters.repos, events);
  const cache = withCacheSignals(createRepoCache(repos, clock), events, clock);
  const rules = attendanceRules;
  const { shifts, goLiveDate } = config;
  const logwork = createLogworkSource(repos.logworkEntries);

  // `HR_Requests`, `HR_Attendance_Records`, `HR_Adjustment_Logs` luôn đọc thẳng (design mục 5).
  const data = {
    employees: cache.employees,
    leaves: cache.leaves,
    holidays: cache.holidays,
    swapWorkdays: cache.swapWorkdays,
    attendance: repos.attendance,
    requests: repos.requests,
    logs: repos.logs,
    logworkEntries: repos.logworkEntries,
    logworkProjects: repos.logworkProjects,
    botState: cache.botState,
  };
  const loader = createReportDatasetLoader({ ...data, notifications: repos.notifications });
  const exporter = createMonthlyExporter({ loader, rules, shifts, goLiveDate, store: repos.exportStore });
  const viewDeps: ViewDeps = {
    clock,
    rules,
    logwork,
    logger,
    ...data,
    config: { shifts, goLiveDate, site: config.site, ownerEmail: config.ownerEmail },
  };
  const channel = typeof adapters.cards === 'function' ? adapters.cards({ employees: data.employees }) : adapters.cards;
  const cards = new LoggingCardSender(channel, data.botState);

  const jobDeps: JobDeps = {
    ...viewDeps,
    cards,
    exporter,
    refreshCache: () => cache.refresh(),
    checkOutReminderDelayMinutes: config.checkOutReminderDelayMinutes,
    clickUp: adapters.clickUp ?? null,
    units: repos.units,
    timesheetHashes: repos.timesheetHashes,
    clickUpArchives: repos.clickUpArchives,
    clickUpUserLinks: repos.clickUpUserLinks,
    // Không đặt `TIMESHEET_FLOW_URL` thì không có cổng: slot 23:00 chỉ ghi log (ADR 0008).
    timesheet:
      config.timesheet === null
        ? null
        : (adapters.timesheet ??
          createTimesheetFlowClient({ url: config.timesheet.flowUrl, secret: config.timesheet.flowSecret, fetch: adapters.timesheetFetch })),
  };
  let current = createJobs(jobDeps);
  const deps: BotDeps = { ...viewDeps, cards, exporter, rescanLeaves: () => current.rescanLeaves() };
  const reports = createReportBuilder({ rules, shifts });
  const siteDeps: SiteDeps = {
    ...deps,
    reports,
    loader,
    exportReader: adapters.exportReader,
    units: repos.units,
    // `cache` là bản đã bọc tín hiệu realtime: làm mới sau khi ghi vẫn báo trang Today (ADR 0006).
    referenceData: createReferenceData({
      ...deps,
      hrWriter: adapters.hrWriter,
      holidayWriter: repos.holidays,
      swapWorkdayWriter: repos.swapWorkdays,
      units: repos.units,
      refreshCache: () => cache.refresh(),
    }),
    employeeRepo: repos.employees,
    clickUp: adapters.clickUp ?? null,
    clickUpArchives: repos.clickUpArchives,
    clickUpUserLinks: repos.clickUpUserLinks,
    logworkDrafts: repos.logworkDrafts,
    events,
    adminChatId: config.notify.adminChatId,
    personalAccessTokens: config.mcp.enabled ? (adapters.personalAccessTokens ?? null) : null,
    agentMessages: adapters.agentMessages ?? null,
    syncTimesheetNow: config.timesheet === null ? null : (requestedBy) => current.syncTimesheetNow(requestedBy),
    lateReminderMail:
      config.lateReminder === null
        ? null
        : (adapters.lateReminderMail ??
          // Development không bao giờ gửi mail thật, kể cả khi `.env` chép từ production.
          (config.appEnv === 'production'
            ? createLateReminderFlowClient({
                url: config.lateReminder.flowUrl,
                secret: config.lateReminder.flowSecret,
                fetch: adapters.lateReminderFetch,
              })
            : createLogOnlyLateReminderClient(logger))),
    lateReminderSends: repos.lateReminderSends,
  };
  return {
    deps,
    siteDeps,
    jobDeps,
    get jobs() {
      return current;
    },
    replaceJobs(jobs) {
      current = jobs;
    },
    cards,
    cache,
    events,
    clock,
    logger,
  };
}

/**
 * Lõi (`buildCore`) cộng phần riêng của production: `dispatcher` gửi outbox qua flow, `NotificationSender` làm kênh
 * gửi thẻ (báo `dispatcher` gửi ngay sau mỗi lần ghi) và dịch vụ đăng nhập.
 */
export function buildService(config: Config, ports: ServicePorts): Promise<Service> {
  const clock = ports.clock ?? clockFromConfig(config);
  const logger = ports.logger ?? consoleLogger;
  const dispatcher = createDispatcher({ outbox: ports.outbox, flows: ports.flows, clock, logger });
  const core = buildCore(config, {
    repos: ports.repos,
    cards: ({ employees }) =>
      new NotificationSender({
        employees,
        notifications: ports.repos.notifications,
        baseUrl: config.site.baseUrl,
        adminChatId: config.notify.adminChatId,
        kick: () => dispatcher.kick(),
      }),
    exportReader: ports.exportReader,
    hrWriter: ports.hrWriter,
    clickUp: ports.clickUp,
    timesheetFetch: ports.timesheetFetch,
    lateReminderFetch: ports.lateReminderFetch,
    personalAccessTokens: ports.personalAccessTokens,
    agentMessages: ports.agentMessages ? { store: ports.agentMessages, kick: () => dispatcher.kick() } : null,
    clock,
    logger,
  });
  const login = createLoginService({
    store: ports.loginStore,
    outbox: ports.outbox,
    employees: ports.repos.employees,
    clock,
    baseUrl: config.site.baseUrl,
    ownerEmail: config.ownerEmail,
    kick: () => dispatcher.kick(),
  });
  // Production không bao giờ thay `Jobs`, nên chép `core.jobs` một lần là đủ.
  return Promise.resolve({ deps: core.deps, siteDeps: core.siteDeps, jobs: core.jobs, dispatcher, login, cache: core.cache, clock, logger });
}
