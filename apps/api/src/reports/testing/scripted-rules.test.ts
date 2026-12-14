import { expect, test } from 'vitest';
import { workCalendar } from '../../shared/calendar.js';
import type { DayInput } from '../../shared/ports/attendance-rules.js';
import { parseLocalDate as d } from '../../shared/time.js';
import { GO_LIVE, punch } from './fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../../shared/testing/fixtures.js';
import { scriptedRules, SHIFT, scriptedDay } from './scripted-rules.js';

function input(date: string, over: Partial<DayInput> = {}): DayInput {
  return {
    now: new Date('2026-12-30T00:00:00Z'),
    workDate: d(date),
    goLiveDate: GO_LIVE,
    employee: makeEmployee({ unit: unitOf('Mountain') }),
    record: null,
    leaves: [],
    calendar: workCalendar([]),
    requests: [],
    shifts: SHIFTS,
    ...over,
  };
}

test('scriptedRules: mặc định thứ 2 đến thứ 6 là X/X và cuối tuần không có ca', () => {
  const rules = scriptedRules();
  const weekday = rules.describeDay(input('2026-12-08'));
  expect([weekday.morning.cell, weekday.afternoon.cell]).toEqual(['X', 'X']);
  const weekend = rules.describeDay(input('2026-12-12'));
  expect([weekend.morning.cell, weekend.afternoon.cell]).toEqual([null, null]);
});

test('scriptedRules: ngày trước go-live và ngoài StartDate–EndDate là —', () => {
  const rules = scriptedRules();
  expect(rules.describeDay(input('2026-12-04')).morning.cell).toBe('—');
  const left = makeEmployee({ unit: unitOf('Mountain'), endDate: d('2026-12-08') });
  expect(rules.describeDay(input('2026-12-09', { employee: left })).afternoon.cell).toBe('—');
  expect(rules.describeDay(input('2026-12-08', { employee: left })).afternoon.cell).toBe('X');
});

test('scriptedRules: computeDay và describeDay cùng đọc một kịch bản', () => {
  const rules = scriptedRules(() =>
    scriptedDay(SHIFT.lateWaiting, SHIFT.leaveP, { shortfall: 20 }),
  );
  const result = rules.computeDay(input('2026-12-08'));
  const detail = rules.describeDay(input('2026-12-08'));
  expect(result.shift1Status).toBe('LATE');
  expect(result.shift2Status).toBe('P');
  expect(result.shortfallMinutes).toBe(20);
  expect(detail.morning.cell).toBe('PENDING');
  expect(detail.afternoon.cell).toBe('P');
});

test('scriptedRules.shiftLateMinutes: 08:15 là 0, 08:20 là 20, 13:50 là 20', () => {
  const rules = scriptedRules();
  const late = (shift: 'MORNING' | 'AFTERNOON', time: string) =>
    rules.shiftLateMinutes(d('2026-12-08'), shift, punch('2026-12-08', time), SHIFTS);
  expect(late('MORNING', '08:15')).toBe(0);
  expect(late('MORNING', '08:20')).toBe(20);
  expect(late('AFTERNOON', '13:50')).toBe(20);
  expect(late('MORNING', '07:50')).toBe(0);
});

test('scriptedRules.monthlyDeduction: 59 là 0, 60 là 0.25, 179 là 0.25, 180 là 0.5', () => {
  const rules = scriptedRules();
  expect([59, 60, 179, 180].map((m) => rules.monthlyDeduction(m))).toEqual([0, 0.25, 0.25, 0.5]);
});

test('scriptedRules: ngày làm việc theo thứ và ngày lễ', () => {
  const rules = scriptedRules();
  expect(rules.isWorkingDay(d('2026-12-12'), workCalendar([]))).toBe(false);
  expect(rules.isWorkingDay(d('2026-12-08'), workCalendar([d('2026-12-08')]))).toBe(false);
});
