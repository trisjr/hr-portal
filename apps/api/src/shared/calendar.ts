// Lịch ngày làm việc (ADR 0015): ngày làm việc = (Thứ 2–Thứ 6 ∪ Ngày làm thay) − Ngày lễ. Mọi chỗ cần biết một ngày có
// phải ngày làm việc hay cuối tuần không đều hỏi qua đây, không tự suy từ thứ trong tuần.
import type { HolidayRepo, SwapWorkdayRepo } from './ports/repos.js';
import { addDays, dayOfWeek, type LocalDate } from './time.js';

/**
 * Lịch của một khoảng ngày. Dữ liệu thuần (clone, so sánh, JSON được) để nằm trong `DayInput`; chỉ đọc qua các hàm
 * dưới, không đọc thẳng các trường. Ngày ngoài khoảng đã nạp coi như không có Ngày lễ, Ngày làm thay.
 * `workCalendar` sắp các ngày tăng dần, nên hai lịch cùng các ngày so JSON bằng nhau dù repo trả theo thứ tự nào.
 */
export interface WorkCalendar {
  readonly holidays: readonly LocalDate[];
  readonly swapWorkdays: readonly LocalDate[];
}

export function workCalendar(holidays: readonly LocalDate[], swapWorkdays: readonly LocalDate[] = []): WorkCalendar {
  return { holidays: [...holidays].sort(), swapWorkdays: [...swapWorkdays].sort() };
}

export function isHoliday(date: LocalDate, calendar: WorkCalendar): boolean {
  return calendar.holidays.includes(date);
}

/**
 * Thứ 7 hoặc CN mà công ty nghỉ: không phải Ngày làm thay. Không xét Ngày lễ: Ngày lễ rơi vào Thứ 7 vẫn là cuối tuần.
 */
export function isWeekend(date: LocalDate, calendar: WorkCalendar): boolean {
  return dayOfWeek(date) >= 6 && !calendar.swapWorkdays.includes(date);
}

export function isWorkingDay(date: LocalDate, calendar: WorkCalendar): boolean {
  return !isWeekend(date, calendar) && !isHoliday(date, calendar);
}

/** Phần lịch trong [`from`, `to`], lấy cả hai đầu. */
export function calendarWithin(calendar: WorkCalendar, from: LocalDate, to: LocalDate): WorkCalendar {
  const inside = (d: LocalDate) => d >= from && d <= to;
  return workCalendar(calendar.holidays.filter(inside), calendar.swapWorkdays.filter(inside));
}

/** Nguồn dữ liệu của lịch; thường là cache của jobs. */
export interface CalendarRepos {
  holidays: HolidayRepo;
  swapWorkdays: SwapWorkdayRepo;
}

/** Lịch của [`from`, `to`] đọc từ repo. */
export async function loadCalendar(repos: CalendarRepos, from: LocalDate, to: LocalDate): Promise<WorkCalendar> {
  const [holidays, swapWorkdays] = await Promise.all([
    repos.holidays.listInRange(from, to),
    repos.swapWorkdays.listInRange(from, to),
  ]);
  return workCalendar(
    holidays.map((h) => h.date),
    swapWorkdays.map((s) => s.date),
  );
}

/** Ngày làm việc liền sau `date`. */
export async function nextWorkingDay(repos: CalendarRepos, date: LocalDate): Promise<LocalDate> {
  const next = addDays(date, 1);
  return isWorkingDay(next, await loadCalendar(repos, next, next)) ? next : nextWorkingDay(repos, next);
}
