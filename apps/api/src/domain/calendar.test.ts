import { describe, expect, it } from 'vitest';
import { isWorkingDay, workCalendar } from '../shared/calendar.js';
import { weekRangeOf } from './calendar.js';
import { d } from './fixtures.js';

describe('isWorkingDay', () => {
  it('R24 Thứ 7 và ngày lễ không phải ngày làm việc', () => {
    expect(isWorkingDay(d('2026-12-12'), workCalendar([]))).toBe(false);
    expect(isWorkingDay(d('2027-01-01'), workCalendar([d('2027-01-01')]))).toBe(false);
    expect(isWorkingDay(d('2026-12-08'), workCalendar([]))).toBe(true);
  });
});

describe('weekRangeOf', () => {
  it('R14 tuần Thứ 2 đến CN', () => {
    expect(weekRangeOf(d('2026-12-13'))).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekRangeOf(d('2026-12-14'))).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(weekRangeOf(d('2026-12-07'))).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  });
});
