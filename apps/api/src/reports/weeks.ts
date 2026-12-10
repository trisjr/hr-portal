import { isWeekend, type WorkCalendar } from '../shared/calendar.js';
import {
  addDays,
  dayOfWeek,
  isoWeekOf,
  parseLocalDate,
  type IsoWeek,
  type LocalDate,
} from '../shared/time.js';

const pad = (n: number) => String(n).padStart(2, '0');

/** Thứ 2 của tuần ISO: thứ 2 của tuần 1 là thứ 2 của tuần chứa ngày 4/1. */
export function mondayOf(week: IsoWeek): LocalDate {
  const jan4 = parseLocalDate(`${week.year}-01-04`);
  const mondayWeek1 = addDays(jan4, -(dayOfWeek(jan4) - 1));
  return addDays(mondayWeek1, 7 * (week.week - 1));
}

/** Thứ 2 đến thứ 6 của tuần, cộng Ngày làm thay trong tuần theo `calendar` (Ngày lễ vẫn giữ). */
export function isoWeekDates(week: IsoWeek, calendar: WorkCalendar): LocalDate[] {
  const monday = mondayOf(week);
  return workdaysBetween(monday, addDays(monday, 6), calendar);
}

export function previousWeek(week: IsoWeek): IsoWeek {
  return isoWeekOf(addDays(mondayOf(week), -7));
}

/** Các ngày không phải cuối tuần theo `calendar` trong khoảng, lấy cả hai đầu. */
export function workdaysBetween(from: LocalDate, to: LocalDate, calendar: WorkCalendar): LocalDate[] {
  const out: LocalDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!isWeekend(d, calendar)) out.push(d);
  }
  return out;
}

/** Ngày đầu tiên của tháng chứa `date`. */
export function firstOfMonth(date: LocalDate): LocalDate {
  return parseLocalDate(`${date.slice(0, 7)}-01`);
}

/** Ngày đầu của tháng liền trước tháng chứa `date`. */
export function firstOfPreviousMonth(date: LocalDate): LocalDate {
  return firstOfMonth(addDays(firstOfMonth(date), -1));
}

export interface MonthRef {
  year: number;
  month: number;
}

export function firstDayOf(month: MonthRef): LocalDate {
  return parseLocalDate(`${month.year}-${pad(month.month)}-01`);
}

export function lastDayOf(month: MonthRef): LocalDate {
  return addDays(firstDayOf({ year: month.month === 12 ? month.year + 1 : month.year, month: (month.month % 12) + 1 }), -1);
}

/** Mọi ngày (kể cả cuối tuần) của tháng. */
export function daysOfMonth(month: MonthRef): LocalDate[] {
  const out: LocalDate[] = [];
  const last = lastDayOf(month);
  for (let d = firstDayOf(month); d <= last; d = addDays(d, 1)) out.push(d);
  return out;
}
