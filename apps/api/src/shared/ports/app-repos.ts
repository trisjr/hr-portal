import type { ExportStore } from './export-store.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  BotStateRepo,
  ClickUpArchiveRepo,
  EmployeeRepo,
  HolidayRepo,
  HolidayWriter,
  LeaveRepo,
  LogworkCategoryRepo,
  LogworkEntryRepo,
  NotificationRepo,
  RequestRepo,
  TimesheetHashRepo,
  UnitRepo,
} from './repos.js';

/** Mọi repo service dùng, không phụ thuộc nơi lưu. */
export interface AppRepos {
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo & HolidayWriter;
  attendance: AttendanceRepo;
  requests: RequestRepo;
  logs: AdjustmentLogRepo;
  logworkEntries: LogworkEntryRepo;
  logworkCategories: LogworkCategoryRepo;
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  timesheetHashes: TimesheetHashRepo;
  botState: BotStateRepo;
  notifications: NotificationRepo;
  exportStore: ExportStore;
}
