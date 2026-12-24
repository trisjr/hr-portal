import type { BotDeps } from '../bot/deps.js';
import type { ClickUpPort } from '../shared/ports/clickup.js';
import type { ClickUpArchiveRepo, ClickUpUserLinkRepo, TimesheetHashRepo, UnitRepo } from '../shared/ports/repos.js';
import type { RescanLeaves } from '../shared/ports/rescan.js';
import type { TimesheetPort } from '../shared/ports/timesheet.js';
import type { LocalDate } from '../shared/time.js';

/**
 * Phần phụ thuộc của jobs. `cards` phải là `LoggingCardSender` (nhật ký thẻ là nguồn chống gửi trùng,
 * design mục 5). `rescanLeaves` do chính jobs cài nên không nằm ở đây.
 */
export type JobDeps = Omit<BotDeps, 'rescanLeaves'> & {
  /** Làm mới cache từ SharePoint; test không cần cache thì truyền hàm rỗng. */
  refreshCache: () => Promise<void>;
  /** `Config.checkOutReminderDelayMinutes`. */
  checkOutReminderDelayMinutes: number;
  /** Ghi bản lưu ClickUp ở job cuối ngày; `null` khi chưa có `CLICKUP_ARCHIVE_TOKEN` (không sync). */
  clickUp: ClickUpPort | null;
  /** Folder ClickUp của Unit. */
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  /** Tài khoản ClickUp đã khớp theo email, để gán bản lưu ClickUp (ADR 0016). */
  clickUpUserLinks: ClickUpUserLinkRepo;
  /** Ghi Bảng giờ lúc 23:00 (ADR 0008); `null` khi chưa đặt URL flow (chỉ ghi log). */
  timesheet: TimesheetPort | null;
  /** Dấu băm dòng Bảng giờ flow đã nhận, để chỉ gửi dòng đổi. */
  timesheetHashes: TimesheetHashRepo;
};

export interface Jobs {
  /** Chạy tuần tự mọi slot có `at ≤ now < until` mà process này chưa chạy; không chạy chồng với chính nó. */
  tick(): Promise<void>;
  /** Làm mới cache, phát hiện lỡ khung, `tick()`, rồi tính lại toàn bộ khoảng ngày còn mở. */
  bootstrap(): Promise<void>;
  rescanLeaves: RescanLeaves;
  /**
   * Admin chạy sync Bảng giờ ngay, không chờ 23:00: chạy nền, kết quả báo vào Nhóm Admin. Đang có lượt sync (tay hoặc
   * 23:00) chờ hay chạy thì `busy`; không có cổng Bảng giờ thì `off`. `done` xong khi lượt chạy xong, không bao giờ lỗi.
   */
  syncTimesheetNow(requestedBy: string): TimesheetSyncStart;
  start(): void;
  stop(): Promise<void>;
}

export type TimesheetSyncStart = { kind: 'started'; done: Promise<void> } | { kind: 'busy' } | { kind: 'off' };

/**
 * Slot theo ca và `END_OF_DAY` chỉ có vào ngày làm việc (`daySlots`). Việc phải chạy mỗi ngày lịch, kể cả cuối tuần và
 * ngày lễ, dùng slot riêng như `MONTH_CLOSE`, `ERASE_DEVICES` và `TIMESHEET_SYNC`.
 */
export type SlotKind =
  | 'CHECK_IN_AM'
  | 'ABSENT_AM'
  | 'CHECK_OUT_AM'
  | 'ABSENT_PM'
  | 'CHECK_IN_PM'
  | 'CHECK_OUT_PM'
  | 'CHAIN_1800'
  | 'END_OF_DAY'
  | 'ERASE_DEVICES'
  | 'TIMESHEET_SYNC'
  | 'MONTH_CLOSE';

export interface MonthRef {
  year: number;
  month: number;
}

/** Một việc theo lịch: chạy được khi `at ≤ now < until`, mỗi process chạy mỗi `id` một lần. */
export interface Slot {
  id: string;
  kind: SlotKind;
  /** Ngày của việc; với `MONTH_CLOSE` là ngày chốt. */
  workDate: LocalDate;
  at: Date;
  until: Date;
  /** Tháng được chốt của `MONTH_CLOSE`. */
  month: MonthRef | null;
}

/** Phụ thuộc trong `src/jobs/`: `JobDeps` kèm `rescanLeaves` do chính jobs cài, dùng được như `BotDeps`. */
export type JobContext = JobDeps & Pick<BotDeps, 'rescanLeaves'>;

/** `bootstrap`: lần `tick` đầu của process, được gửi lại thẻ còn `SENDING` bất kể tuổi (Q5). */
export type RunMode = 'tick' | 'bootstrap';
