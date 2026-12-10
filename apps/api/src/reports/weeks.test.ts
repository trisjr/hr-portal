import { expect, test } from 'vitest';
import { workCalendar } from '../shared/calendar.js';
import { parseLocalDate as d } from '../shared/time.js';
import { daysOfMonth, isoWeekDates, lastDayOf, previousWeek, weekdaysBetween } from './weeks.js';

test('isoWeekDates: W53 2026 là 2026-12-28 đến 2027-01-01 (thứ 2 đến thứ 6)', () => {
  expect(isoWeekDates({ year: 2026, week: 53 }, workCalendar([]))).toEqual([
    d('2026-12-28'),
    d('2026-12-29'),
    d('2026-12-30'),
    d('2026-12-31'),
    d('2027-01-01'),
  ]);
});

test('isoWeekDates: W50 2026 bắt đầu thứ 2 2026-12-07', () => {
  expect(isoWeekDates({ year: 2026, week: 50 }, workCalendar([]))[0]).toBe(d('2026-12-07'));
});

test('isoWeekDates: tuần có Ngày làm thay Thứ 7 thì có 6 ngày, Thứ 7 cuối; Ngày lễ giữa tuần vẫn giữ', () => {
  expect(isoWeekDates({ year: 2026, week: 50 }, workCalendar([d('2026-12-09')], [d('2026-12-12')]))).toEqual([
    d('2026-12-07'),
    d('2026-12-08'),
    d('2026-12-09'),
    d('2026-12-10'),
    d('2026-12-11'),
    d('2026-12-12'),
  ]);
});

test('previousWeek: W01 2027 là W53 2026, W50 2026 là W49 2026', () => {
  expect(previousWeek({ year: 2027, week: 1 })).toEqual({ year: 2026, week: 53 });
  expect(previousWeek({ year: 2026, week: 50 })).toEqual({ year: 2026, week: 49 });
});

test('weekdaysBetween: bỏ thứ 7 và CN, lấy cả hai đầu', () => {
  expect(weekdaysBetween(d('2026-12-04'), d('2026-12-08'), workCalendar([]))).toEqual([
    d('2026-12-04'),
    d('2026-12-07'),
    d('2026-12-08'),
  ]);
});

test('lastDayOf và daysOfMonth: tháng 2/2027 có 28 ngày, 12/2026 có 31 ngày', () => {
  expect(lastDayOf({ year: 2027, month: 2 })).toBe(d('2027-02-28'));
  expect(daysOfMonth({ year: 2026, month: 12 })).toHaveLength(31);
  expect(daysOfMonth({ year: 2027, month: 2 })).toHaveLength(28);
});
