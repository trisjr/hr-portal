import type { ExportStore } from './export-store.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  BotStateRepo,
  ClickUpArchiveRepo,
  ClickUpUserLinkRepo,
  EmployeeRepo,
  HolidayRepo,
  HolidayWriter,
  LateReminderSendRepo,
  LeaveRepo,
  LogworkProjectRepo,
  LogworkDraftRepo,
  LogworkEntryRepo,
  NotificationRepo,
  RequestRepo,
  SwapWorkdayRepo,
  SwapWorkdayWriter,
  TimesheetHashRepo,
  UnitRepo,
} from './repos.js';

/** Mọi repo service dùng, không phụ thuộc nơi lưu. */
export interface AppRepos {
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo & HolidayWriter;
  swapWorkdays: SwapWorkdayRepo & SwapWorkdayWriter;
  attendance: AttendanceRepo;
  requests: RequestRepo;
  logs: AdjustmentLogRepo;
  logworkEntries: LogworkEntryRepo;
  logworkDrafts: LogworkDraftRepo;
  logworkProjects: LogworkProjectRepo;
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  clickUpUserLinks: ClickUpUserLinkRepo;
  timesheetHashes: TimesheetHashRepo;
  lateReminderSends: LateReminderSendRepo;
  botState: BotStateRepo;
  notifications: NotificationRepo;
  exportStore: ExportStore;
}
