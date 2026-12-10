// Lịch ngày làm việc (ADR 0015): ngày làm việc = (Thứ 2–Thứ 6 ∪ Ngày làm thay) − Ngày lễ. Mọi chỗ cần biết một ngày có
// phải ngày làm việc hay cuối tuần không đều hỏi qua đây, không tự suy từ thứ trong tuần.
import type { HolidayRepo } from './ports/repos.js';
import type { ReportDataset } from './ports/reports.js';
import { dayOfWeek, type LocalDate } from './time.js';

/**
 * Lịch của một khoảng ngày. Dữ liệu thuần (clone, so sánh, JSON được) để nằm trong `DayInput`; chỉ đọc qua các hàm
 * dưới, không đọc thẳng các trường. Ngày ngoài khoảng đã nạp coi như không có Ngày lễ.
 */
export interface WorkCalendar {
  readonly holidays: readonly LocalDate[];
}

export function workCalendar(holidays: readonly LocalDate[]): WorkCalendar {
  return { holidays: [...holidays] };
}

export function isHoliday(date: LocalDate, calendar: WorkCalendar): boolean {
  return calendar.holidays.includes(date);
}

/** Thứ 7 hoặc CN mà công ty nghỉ. Không xét Ngày lễ: Ngày lễ rơi vào Thứ 7 vẫn là cuối tuần. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- lịch chưa có Ngày làm thay; #234 sẽ đọc tới nó ở đây
export function isWeekend(date: LocalDate, calendar: WorkCalendar): boolean {
  return dayOfWeek(date) >= 6;
}

export function isWorkingDay(date: LocalDate, calendar: WorkCalendar): boolean {
  return !isWeekend(date, calendar) && !isHoliday(date, calendar);
}

/** Phần lịch trong [`from`, `to`], lấy cả hai đầu. */
export function calendarWithin(calendar: WorkCalendar, from: LocalDate, to: LocalDate): WorkCalendar {
  return workCalendar(calendar.holidays.filter((h) => h >= from && h <= to));
}

/** Nguồn dữ liệu của lịch; thường là cache của jobs. */
export interface CalendarRepos {
  holidays: HolidayRepo;
}

/** Lịch của [`from`, `to`] đọc từ repo. */
export async function loadCalendar(repos: CalendarRepos, from: LocalDate, to: LocalDate): Promise<WorkCalendar> {
  return workCalendar((await repos.holidays.listInRange(from, to)).map((h) => h.date));
}

/** Lịch của khoảng ngày mà dataset báo cáo phủ. */
export function datasetCalendar(dataset: Pick<ReportDataset, 'holidays'>): WorkCalendar {
  return workCalendar(dataset.holidays.map((h) => h.date));
}
