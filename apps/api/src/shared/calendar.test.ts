import { describe, expect, test } from 'vitest';
import { createInMemoryRepos } from './fakes/in-memory-repos.js';
import { FakeClock } from './fakes/fake-clock.js';
import { calendarWithin, datasetCalendar, isHoliday, isWeekend, isWorkingDay, loadCalendar, workCalendar } from './calendar.js';
import { parseLocalDate } from './time.js';

const d = parseLocalDate;

describe('lịch ngày làm việc (ADR 0015)', () => {
  const cal = workCalendar([d('2026-12-08'), d('2026-12-12')]);

  test('ngày làm việc: Thứ 2 đến Thứ 6 trừ Ngày lễ', () => {
    expect(isWorkingDay(d('2026-12-07'), cal)).toBe(true);
    expect(isWorkingDay(d('2026-12-08'), cal)).toBe(false);
    expect(isWorkingDay(d('2026-12-12'), cal)).toBe(false);
    expect(isWorkingDay(d('2026-12-13'), cal)).toBe(false);
  });

  test('cuối tuần là Thứ 7, CN; không xét Ngày lễ', () => {
    expect(isWeekend(d('2026-12-12'), cal)).toBe(true);
    expect(isWeekend(d('2026-12-13'), cal)).toBe(true);
    expect(isWeekend(d('2026-12-08'), cal)).toBe(false);
    expect(isWeekend(d('2026-12-11'), cal)).toBe(false);
  });

  test('Ngày lễ', () => {
    expect(isHoliday(d('2026-12-08'), cal)).toBe(true);
    expect(isHoliday(d('2026-12-09'), cal)).toBe(false);
  });

  test('calendarWithin giữ Ngày lễ trong khoảng, lấy cả hai đầu', () => {
    const wide = workCalendar([d('2026-12-01'), d('2026-12-08'), d('2026-12-31'), d('2027-01-01')]);
    expect(calendarWithin(wide, d('2026-12-08'), d('2026-12-31')).holidays).toEqual([d('2026-12-08'), d('2026-12-31')]);
  });

  test('loadCalendar đọc Ngày lễ của khoảng ngày', async () => {
    const repos = createInMemoryRepos(new FakeClock(new Date('2026-12-01T00:00:00Z')));
    repos.holidays.seed([
      { date: d('2026-12-08'), name: 'Lễ' },
      { date: d('2027-01-20'), name: 'Ngoài khoảng' },
    ]);
    const loaded = await loadCalendar(repos, d('2026-12-01'), d('2026-12-31'));
    expect(isWorkingDay(d('2026-12-08'), loaded)).toBe(false);
    expect(loaded.holidays).toEqual([d('2026-12-08')]);
  });

  test('datasetCalendar lấy Ngày lễ của dataset', () => {
    const fromDataset = datasetCalendar({ holidays: [{ id: 'h', date: d('2026-12-08'), name: 'Lễ' }], swapWorkdays: [] });
    expect(isHoliday(d('2026-12-08'), fromDataset)).toBe(true);
    expect(isWorkingDay(d('2026-12-09'), fromDataset)).toBe(true);
  });
});
