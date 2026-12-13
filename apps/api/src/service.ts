// Ghép các module thành service (plan P2 mục 3). `main.ts` gọi với Postgres và flow thật; test gọi trên
// Postgres trong bộ nhớ (PGlite) và flow giả.
import type { BotDeps, BotLogger } from './bot/deps.js';
import { LoggingCardSender } from './bot/logging-card-sender.js';
import type { ViewDeps } from './bot/views.js';
import { attendanceRules } from './domain/index.js';
import { createLogworkSource } from './data/logwork-source.js';
import { createMonthlyExporter } from './export/index.js';
import { createJobs, createRepoCache, type Jobs, type RepoCache } from './jobs/index.js';
import { createReferenceData } from './jobs/reference-data.js';
import { createDispatcher, type Dispatcher } from './notify/dispatcher.js';
import type { FlowClient } from './notify/flow-client.js';
import { NotificationSender } from './notify/notification-sender.js';
import { createEventHub } from './realtime/hub.js';
import { withCacheSignals } from './realtime/signalling-cache.js';
import { withSignals } from './realtime/signalling-repos.js';
import { createReportBuilder, createReportDatasetLoader } from './reports/index.js';
import { clockFromConfig } from './shared/clock.js';
import { createTimesheetFlowClient } from './timesheet/flow-client.js';
import type { Config } from './shared/config.js';
import type { AppRepos } from './shared/ports/app-repos.js';
import type { ClickUpPort } from './shared/ports/clickup.js';
import type { Clock } from './shared/ports/clock.js';
import type { ExportReader } from './shared/ports/export-store.js';
import type { HrDataWriter } from './shared/ports/hr-writer.js';
import type { LoginService, LoginStore } from './shared/ports/login.js';
import type { NotificationOutbox } from './shared/ports/outbox.js';
import type { PersonalAccessTokenStore } from './shared/ports/personal-access-tokens.js';
import type { SiteDeps } from './site/deps.js';
import { createLoginService } from './site/login-service.js';

export interface ServicePorts {
  repos: AppRepos;
  outbox: NotificationOutbox;
  loginStore: LoginStore;
  /** Kho token cá nhân; chỉ dùng khi `MCP_ENABLED` bật. */
  personalAccessTokens?: PersonalAccessTokenStore;
  exportReader: ExportReader;
  /** Trang Nhân viên ghi qua đây. */
  hrWriter: Pick<HrDataWriter, 'upsertEmployee'>;
  /** Các bản flow gửi thông báo; ít nhất một. */
  flows: FlowClient[];
  /** Ghi bản lưu ClickUp; bỏ trống hoặc `null` khi chưa có `CLICKUP_ARCHIVE_TOKEN` (tính năng tắt). */
  clickUp?: ClickUpPort | null;
  /** `fetch` của client flow Bảng giờ; mặc định `fetch` toàn cục. Test truyền bản giả. */
  timesheetFetch?: typeof fetch;
  /** Mặc định: `clockFromConfig(config)` (giờ dev khi có `DEV_CLOCK_START`). */
  clock?: Clock;
  logger?: BotLogger;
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
 * Repo (Postgres) → cache (`HR_Employees`, `HR_Leaves`, `HR_Holidays`; G2) → domain →
 * logwork → báo cáo, exporter → `NotificationSender` bọc bởi `LoggingCardSender` → `createJobs` →
 * `BotDeps.rescanLeaves = jobs.rescanLeaves`. `NotificationSender` báo `dispatcher` gửi ngay sau mỗi lần ghi.
 */
export function buildService(config: Config, ports: ServicePorts): Promise<Service> {
  const clock = ports.clock ?? clockFromConfig(config);
  const logger = ports.logger ?? consoleLogger;
  // Repo ghi được bọc để phát tín hiệu realtime sau mỗi lần ghi (ADR 0006); mọi handler và job dùng bản bọc.
  const events = createEventHub();
  const repos = withSignals(ports.repos, events);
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
    logworkCategories: repos.logworkCategories,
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
  const dispatcher = createDispatcher({ outbox: ports.outbox, flows: ports.flows, clock, logger });
  const cards = new LoggingCardSender(
    new NotificationSender({
      employees: data.employees,
      notifications: repos.notifications,
      baseUrl: config.site.baseUrl,
      adminChatId: config.notify.adminChatId,
      kick: () => dispatcher.kick(),
    }),
    data.botState,
  );

  const jobs = createJobs({
    ...viewDeps,
    cards,
    exporter,
    refreshCache: () => cache.refresh(),
    clickUp: ports.clickUp ?? null,
    units: repos.units,
    timesheetHashes: repos.timesheetHashes,
    clickUpArchives: repos.clickUpArchives,
    // Không đặt `TIMESHEET_FLOW_URL` thì không có cổng: slot 23:00 chỉ ghi log (ADR 0008).
    timesheet:
      config.timesheet === null
        ? null
        : createTimesheetFlowClient({ url: config.timesheet.flowUrl, secret: config.timesheet.flowSecret, fetch: ports.timesheetFetch }),
  });
  const deps: BotDeps = { ...viewDeps, cards, exporter, rescanLeaves: jobs.rescanLeaves };
  const reports = createReportBuilder({ rules, shifts });
  const siteDeps: SiteDeps = {
    ...deps,
    reports,
    loader,
    exportReader: ports.exportReader,
    units: repos.units,
    // `cache` là bản đã bọc tín hiệu realtime: làm mới sau khi ghi vẫn báo trang Today (ADR 0006).
    referenceData: createReferenceData({
      ...deps,
      hrWriter: ports.hrWriter,
      holidayWriter: repos.holidays,
      swapWorkdayWriter: repos.swapWorkdays,
      refreshCache: () => cache.refresh(),
    }),
    employeeRepo: repos.employees,
    refreshCache: () => cache.refresh(),
    clickUp: ports.clickUp ?? null,
    clickUpArchives: repos.clickUpArchives,
    logworkDrafts: repos.logworkDrafts,
    events,
    personalAccessTokens: config.mcp.enabled ? (ports.personalAccessTokens ?? null) : null,
    syncTimesheetNow: config.timesheet === null ? null : (requestedBy) => jobs.syncTimesheetNow(requestedBy),
  };
  const login = createLoginService({
    store: ports.loginStore,
    outbox: ports.outbox,
    employees: repos.employees,
    clock,
    baseUrl: config.site.baseUrl,
    ownerEmail: config.ownerEmail,
    kick: () => dispatcher.kick(),
  });
  return Promise.resolve({ deps, siteDeps, jobs, dispatcher, login, cache, clock, logger });
}
