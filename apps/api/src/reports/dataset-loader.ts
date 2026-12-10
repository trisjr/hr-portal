import { workCalendar, type WorkCalendar } from '../shared/calendar.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  EmployeeRepo,
  HolidayRepo,
  LeaveRepo,
  LogworkEntryRepo,
  NotificationRepo,
  RequestRepo,
  SwapWorkdayRepo,
} from '../shared/ports/repos.js';
import type { ReportDataset, ReportDatasetLoader } from '../shared/ports/reports.js';
import type { LocalDate } from '../shared/time.js';

export interface LoaderRepos {
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo;
  swapWorkdays: SwapWorkdayRepo;
  attendance: AttendanceRepo;
  requests: RequestRepo;
  logs: AdjustmentLogRepo;
  notifications: NotificationRepo;
  logworkEntries: Pick<LogworkEntryRepo, 'listInRange'>;
}

/**
 * Đọc mọi dữ liệu báo cáo cần, song song. Các list có ngày lấy cả hai đầu của khoảng;
 * `employees` không lọc theo ngày. Một repo lỗi thì `load` reject,
 * không trả dataset thiếu (báo cáo thiếu dữ liệu im lặng sẽ sai công).
 */
export function createReportDatasetLoader(repos: LoaderRepos): ReportDatasetLoader {
  return {
    async load(from: LocalDate, to: LocalDate): Promise<ReportDataset> {
      const [employees, records, leaves, holidays, swapWorkdays, requests, logs, notifications, logwork] = await Promise.all([
        repos.employees.list(),
        repos.attendance.listInRange(from, to),
        repos.leaves.listInRange(from, to),
        repos.holidays.listInRange(from, to),
        repos.swapWorkdays.listInRange(from, to),
        repos.requests.listInRange(from, to),
        repos.logs.listInRange(from, to),
        repos.notifications.listInRange(from, to),
        repos.logworkEntries.listInRange(from, to),
      ]);
      return { from, to, employees, records, leaves, holidays, swapWorkdays, requests, logs, notifications, logwork };
    },
  };
}

/** Lịch của khoảng ngày mà dataset báo cáo phủ. */
export function datasetCalendar(dataset: Pick<ReportDataset, 'holidays' | 'swapWorkdays'>): WorkCalendar {
  return workCalendar(
    dataset.holidays.map((h) => h.date),
    dataset.swapWorkdays.map((s) => s.date),
  );
}
