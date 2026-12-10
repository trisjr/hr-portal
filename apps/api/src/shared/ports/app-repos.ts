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
  logworkCategories: LogworkCategoryRepo;
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  timesheetHashes: TimesheetHashRepo;
  botState: BotStateRepo;
  notifications: NotificationRepo;
  exportStore: ExportStore;
}
