// Lịch slot trong ngày (plan P2 mục 3, Q3, Q14, Q15, Q16, Q20). Toàn hàm thuần.
import type { WorkCalendar } from '../shared/calendar.js';
import type { AttendanceRules, ShiftConfig } from '../shared/ports/attendance-rules.js';
import { ABSENT_AM_AT, ABSENT_PM_AT } from '../shared/shift-times.js';
import {
  addDays,
  instantAt,
  isoWeekOf,
  localDateOf,
  mondayOfIsoWeek,
  parseLocalDate,
  parseLocalTime,
  type LocalDate,
} from '../shared/time.js';
import type { MonthRef, Slot, SlotKind } from './types.js';

export type CalendarRules = Pick<AttendanceRules, 'isWorkingDay'>;

/** Hằng số giờ của design mục 8, 11, 12. Giờ ca lấy từ `config.shifts`. */
export const CHAIN_1800_AT = parseLocalTime('18:00');
/** Domain đóng Out chiều lúc này (`src/domain/shift.ts`). */
export const END_OF_DAY_AT = parseLocalTime('23:59');
const MONTH_CLOSE_AT = parseLocalTime('10:30');
/** Giờ sync Bảng giờ (ADR 0008). */
export const TIMESHEET_SYNC_AT = parseLocalTime('23:00');
const MIDNIGHT = parseLocalTime('00:00');
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MONTH_CLOSE_WINDOW_MS = 7 * DAY_MS;

/**
 * Số ngày nhìn lùi khi tìm slot còn mở và ngày làm việc liền trước, có thể trước một kỳ nghỉ dài.
 * Tết dài nhất vài ngày cộng cuối tuần, 14 ngày là dư.
 */
export const LOOKBACK_DAYS = 14;

const pad = (n: number) => String(n).padStart(2, '0');

export const endOfDay = (date: LocalDate): Date => instantAt(addDays(date, 1), MIDNIGHT);

export const firstOfMonth = (date: LocalDate): LocalDate => parseLocalDate(`${date.slice(0, 7)}-01`);

export const firstDayOf = (m: MonthRef): LocalDate => parseLocalDate(`${m.year}-${pad(m.month)}-01`);

export function lastDayOf(m: MonthRef): LocalDate {
  const next = m.month === 12 ? { year: m.year + 1, month: 1 } : { year: m.year, month: m.month + 1 };
  return addDays(firstDayOf(next), -1);
}

export function monthOf(date: LocalDate): MonthRef {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

export const previousMonthOf = (date: LocalDate): MonthRef => monthOf(addDays(firstOfMonth(date), -1));

/** Nhãn tháng dạng `MM/YYYY`, giống trang xuất công. */
export const monthLabel = (m: MonthRef): string => `${pad(m.month)}/${m.year}`;

export interface DayScheduleInput {
  date: LocalDate;
  /** Lịch phủ `date`. */
  calendar: WorkCalendar;
  shifts: ShiftConfig;
  checkOutReminderDelayMinutes: number;
  goLiveDate: LocalDate;
  rules: CalendarRules;
}

function slotOf(kind: SlotKind, date: LocalDate, at: Date, until: Date): Slot {
  return { id: `${kind}:${date}`, kind, workDate: date, at, until, month: null };
}

/**
 * Slot có `at` rơi vào ngày `date`. Ngày trước `GoLiveDate` và ngày không làm việc không có slot (Q20). Slot Check-out chạy
 * sau giờ hết ca `checkOutReminderDelayMinutes` phút, để người bấm Out ngay lúc hết ca không bị nhắc.
 */
export function daySlots(i: DayScheduleInput): Slot[] {
  if (i.date < i.goLiveDate) return [];
  if (!i.rules.isWorkingDay(i.date, i.calendar)) return [];
  const at = (t: typeof MIDNIGHT) => instantAt(i.date, t);
  const checkOutAt = (end: typeof MIDNIGHT) => new Date(at(end).getTime() + i.checkOutReminderDelayMinutes * MINUTE_MS);
  const { morning, afternoon } = i.shifts;
  const eod = at(END_OF_DAY_AT);
  const d = i.date;
  return [
    slotOf('CHECK_IN_AM', d, at(morning.start), at(morning.end)),
    slotOf('ABSENT_AM', d, at(ABSENT_AM_AT), at(morning.end)),
    slotOf('CHECK_OUT_AM', d, checkOutAt(morning.end), at(afternoon.start)),
    slotOf('CHECK_IN_PM', d, at(afternoon.start), at(afternoon.end)),
    slotOf('ABSENT_PM', d, at(ABSENT_PM_AT), at(afternoon.end)),
    slotOf('CHECK_OUT_PM', d, checkOutAt(afternoon.end), eod),
    slotOf('CHAIN_1800', d, at(CHAIN_1800_AT), eod),
    // Mở tới hết ngày hôm sau: bot chết lúc 23:59 thì lần khởi động sau vẫn chạy bù.
    slotOf('END_OF_DAY', d, eod, endOfDay(addDays(d, 1))),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * Xóa Thiết bị bấm quá 3 tháng (ADR 0007) lúc 23:59 mỗi ngày lịch, kể cả cuối tuần và ngày lễ, mở tới hết ngày hôm sau
 * như việc cuối ngày. `null` với ngày trước `GoLiveDate`.
 */
export function eraseDevicesSlot(date: LocalDate, goLiveDate: LocalDate): Slot | null {
  if (date < goLiveDate) return null;
  return slotOf('ERASE_DEVICES', date, instantAt(date, END_OF_DAY_AT), endOfDay(addDays(date, 1)));
}

/**
 * Sync Bảng giờ (ADR 0008) lúc 23:00 mỗi ngày lịch, kể cả cuối tuần và ngày lễ, mở tới hết ngày hôm sau như việc cuối
 * ngày. `null` với ngày trước `GoLiveDate`.
 */
export function timesheetSyncSlot(date: LocalDate, goLiveDate: LocalDate): Slot | null {
  if (date < goLiveDate) return null;
  return slotOf('TIMESHEET_SYNC', date, instantAt(date, TIMESHEET_SYNC_AT), endOfDay(addDays(date, 1)));
}

/** Giờ chốt công tháng `month` (ADR 0001): 10:30 ngày 1 tháng sau. Từ giờ này logwork của tháng đó chỉ còn xem. */
export const monthClosesAt = (month: MonthRef): Date => instantAt(addDays(lastDayOf(month), 1), MONTH_CLOSE_AT);

/**
 * Chốt công tháng `month` (ADR 0001): 10:30 ngày 1 tháng sau, kể cả cuối tuần hay ngày lễ, mở 7 ngày.
 * `null` khi cả tháng nằm trước `GoLiveDate`.
 */
export function monthCloseSlot(month: MonthRef, goLiveDate: LocalDate): Slot | null {
  const last = lastDayOf(month);
  if (last < goLiveDate) return null;
  const closeDate = addDays(last, 1);
  const at = monthClosesAt(month);
  return {
    id: `MONTH_CLOSE:${month.year}-${pad(month.month)}`,
    kind: 'MONTH_CLOSE',
    workDate: closeDate,
    at,
    until: new Date(at.getTime() + MONTH_CLOSE_WINDOW_MS),
    month,
  };
}

export interface ScheduleInput {
  now: Date;
  /** Lịch phủ [đầu tháng trước, hôm nay + 32]. */
  calendar: WorkCalendar;
  shifts: ShiftConfig;
  checkOutReminderDelayMinutes: number;
  goLiveDate: LocalDate;
  rules: CalendarRules;
}

/**
 * Mọi slot có thể còn mở lúc `now`: slot của `LOOKBACK_DAYS` ngày qua và hôm nay, cộng chốt công tháng trước và việc xóa
 * thiết bị bấm, sync Bảng giờ của từng ngày lịch.
 */
export function candidateSlots(i: ScheduleInput): Slot[] {
  const today = localDateOf(i.now);
  const out: Slot[] = [];
  for (let back = LOOKBACK_DAYS; back >= 0; back--) {
    const date = addDays(today, -back);
    out.push(...daySlots({ ...i, date }));
    const erase = eraseDevicesSlot(date, i.goLiveDate);
    if (erase !== null) out.push(erase);
    const timesheet = timesheetSyncSlot(date, i.goLiveDate);
    if (timesheet !== null) out.push(timesheet);
  }
  const close = monthCloseSlot(previousMonthOf(today), i.goLiveDate);
  if (close !== null) out.push(close);
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Slot đến hạn: `at ≤ now < until`. */
export const isDue = (s: Slot, now: Date): boolean => s.at.getTime() <= now.getTime() && now.getTime() < s.until.getTime();

/** Ngày làm việc gần nhất trước `date`, trong `LOOKBACK_DAYS` ngày. */
export function previousWorkingDay(date: LocalDate, calendar: WorkCalendar, rules: CalendarRules): LocalDate | null {
  for (let back = 1; back <= LOOKBACK_DAYS; back++) {
    const d = addDays(date, -back);
    if (rules.isWorkingDay(d, calendar)) return d;
  }
  return null;
}

/** Ngày làm việc cuối của tuần ISO chứa `date` (Q20). */
export function isLastWorkingDayOfWeek(date: LocalDate, calendar: WorkCalendar, rules: CalendarRules): boolean {
  if (!rules.isWorkingDay(date, calendar)) return false;
  const sunday = addDays(mondayOfIsoWeek(isoWeekOf(date)), 6);
  for (let d = addDays(date, 1); d <= sunday; d = addDays(d, 1)) {
    if (rules.isWorkingDay(d, calendar)) return false;
  }
  return true;
}

/**
 * Khoảng ngày còn mở (design mục 5): tháng hiện tại, cộng tháng trước khi chưa tới giờ chốt công của nó;
 * không trước `GoLiveDate`.
 */
export function openRange(now: Date, goLiveDate: LocalDate) {
  const today = localDateOf(now);
  const prev = previousMonthOf(today);
  const close = monthCloseSlot(prev, goLiveDate);
  const from = close !== null && now < close.at ? firstDayOf(prev) : firstOfMonth(today);
  return { from: from < goLiveDate ? goLiveDate : from, to: today };
}

/** Khoảng lịch mà `candidateSlots` và `openRange` cần. */
export function calendarWindow(now: Date): { from: LocalDate; to: LocalDate } {
  const today = localDateOf(now);
  return { from: firstDayOf(previousMonthOf(today)), to: addDays(today, 32) };
}
