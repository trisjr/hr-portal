import { addDays, dayOfWeek, type LocalDate } from '../shared/time.js';

/** Tuần Thứ 2 đến CN chứa `date`. */
export function weekRangeOf(date: LocalDate): { from: LocalDate; to: LocalDate } {
  const from = addDays(date, 1 - dayOfWeek(date));
  return { from, to: addDays(from, 6) };
}
