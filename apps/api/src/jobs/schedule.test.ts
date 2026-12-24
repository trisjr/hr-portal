import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';
import { attendanceRules } from '../domain/index.js';
import { workCalendar } from '../shared/calendar.js';
import { parseLocalDate, parseLocalTime, type LocalDate } from '../shared/time.js';
import {
  candidateSlots,
  daySlots,
  isDue,
  isLastWorkingDayOfWeek,
  monthCloseSlot,
  openRange,
} from './schedule.js';

const d = parseLocalDate;
const rules = attendanceRules;
const GO_LIVE = d('2026-12-01');

const slotsOf = (date: LocalDate, holidays: LocalDate[] = [], shifts = SHIFTS, checkOutReminderDelayMinutes = 5) =>
  daySlots({ date, calendar: workCalendar(holidays), shifts, checkOutReminderDelayMinutes, goLiveDate: GO_LIVE, rules });

const fmt = (date: Date) => new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
const table = (list: ReturnType<typeof slotsOf>) => list.map((s) => [s.kind, fmt(s.at), fmt(s.until)]);

describe('daySlots', () => {
  test('ngày làm việc: giờ ca lấy từ config, thẻ Check-out sau giờ hết ca 5 phút, các mốc 18:00, 23:59 cố định, không còn slot hạn giải trình 10:00, `until` theo design mục 8', () => {
    expect(table(slotsOf(d('2026-12-08')))).toEqual([
      ['CHECK_IN_AM', '2026-12-08 08:00', '2026-12-08 12:00'],
      ['ABSENT_AM', '2026-12-08 08:30', '2026-12-08 12:00'],
      ['CHECK_OUT_AM', '2026-12-08 12:05', '2026-12-08 13:30'],
      ['CHECK_IN_PM', '2026-12-08 13:30', '2026-12-08 17:30'],
      ['ABSENT_PM', '2026-12-08 14:00', '2026-12-08 17:30'],
      ['CHECK_OUT_PM', '2026-12-08 17:35', '2026-12-08 23:59'],
      ['CHAIN_1800', '2026-12-08 18:00', '2026-12-08 23:59'],
      ['END_OF_DAY', '2026-12-08 23:59', '2026-12-10 00:00'],
    ]);
  });

  test('bộ ca khác: thẻ chấm công đổi giờ theo ca', () => {
    const shifts = {
      morning: { start: parseLocalTime('07:30'), end: parseLocalTime('11:30') },
      afternoon: { start: parseLocalTime('13:00'), end: parseLocalTime('17:00') },
      onTimeWindowMinutes: 10,
      checkInOpensBeforeMinutes: 15,
    };
    const byKind = new Map(slotsOf(d('2026-12-08'), [], shifts).map((s) => [s.kind, [fmt(s.at), fmt(s.until)]]));
    expect(byKind.get('CHECK_IN_AM')).toEqual(['2026-12-08 07:30', '2026-12-08 11:30']);
    expect(byKind.get('CHECK_OUT_AM')).toEqual(['2026-12-08 11:35', '2026-12-08 13:00']);
    expect(byKind.get('CHECK_IN_PM')).toEqual(['2026-12-08 13:00', '2026-12-08 17:00']);
    expect(byKind.get('CHECK_OUT_PM')).toEqual(['2026-12-08 17:05', '2026-12-08 23:59']);
    expect(byKind.get('CHAIN_1800')).toEqual(['2026-12-08 18:00', '2026-12-08 23:59']);
  });

  test('checkOutReminderDelayMinutes 0: thẻ Check-out đúng giờ hết ca; 45: slot chiều sau báo cáo 18:00', () => {
    const outs = (delay: number) =>
      slotsOf(d('2026-12-08'), [], SHIFTS, delay)
        .filter((s) => s.kind === 'CHECK_OUT_AM' || s.kind === 'CHECK_OUT_PM')
        .map((s) => fmt(s.at));
    expect(outs(0)).toEqual(['2026-12-08 12:00', '2026-12-08 17:30']);
    expect(outs(45)).toEqual(['2026-12-08 12:45', '2026-12-08 18:15']);
  });

  test('Thứ 6 hay trước kỳ nghỉ lễ: việc 23:59 vẫn chỉ mở tới hết ngày hôm sau', () => {
    const eod = (date: LocalDate, holidays: LocalDate[] = []) => slotsOf(date, holidays).find((s) => s.kind === 'END_OF_DAY')!;
    expect(fmt(eod(d('2026-12-11')).until)).toBe('2026-12-13 00:00');
    expect(fmt(eod(d('2026-12-31'), [d('2027-01-01')]).until)).toBe('2027-01-02 00:00');
  });

  test('Thứ 7, CN, ngày lễ, ngày trước GoLiveDate: không có slot nào', () => {
    expect(slotsOf(d('2026-12-12'))).toEqual([]);
    expect(slotsOf(d('2026-12-13'))).toEqual([]);
    expect(slotsOf(d('2026-12-09'), [d('2026-12-09')])).toEqual([]);
    expect(slotsOf(d('2026-11-30'))).toEqual([]);
  });

});

describe('monthCloseSlot', () => {
  test('tháng 12: chốt 10:30 ngày 01/01 dù là ngày lễ, mở 7 ngày, workDate là ngày chốt (ADR 0001)', () => {
    const s = monthCloseSlot({ year: 2026, month: 12 }, GO_LIVE)!;
    expect([s.id, fmt(s.at), fmt(s.until), s.workDate]).toEqual([
      'MONTH_CLOSE:2026-12',
      '2027-01-01 10:30',
      '2027-01-08 10:30',
      '2027-01-01',
    ]);
  });

  test('ngày 1 rơi vào Thứ 7 hay giữa Tết: vẫn chốt 10:30 ngày 1', () => {
    expect(fmt(monthCloseSlot({ year: 2027, month: 4 }, GO_LIVE)!.at)).toBe('2027-05-01 10:30');
    expect(fmt(monthCloseSlot({ year: 2027, month: 1 }, GO_LIVE)!.at)).toBe('2027-02-01 10:30');
  });

  test('tháng nằm trọn trước GoLiveDate không chốt', () => {
    expect(monthCloseSlot({ year: 2026, month: 11 }, d('2026-12-07'))).toBeNull();
    expect(monthCloseSlot({ year: 2026, month: 12 }, d('2026-12-07'))).not.toBeNull();
  });
});

describe('candidateSlots, isDue', () => {
  test('Thứ 7 lúc 07:00: việc 23:00, 23:59 của Thứ 6 còn mở (gửi bù được), thẻ của Thứ 6 thì không', () => {
    const now = vn('2026-12-12', '07:00');
    const due = candidateSlots({ now, calendar: workCalendar([]), shifts: SHIFTS, checkOutReminderDelayMinutes: 5, goLiveDate: GO_LIVE, rules })
      .filter((s) => isDue(s, now))
      .map((s) => s.id);
    expect(due).toEqual(['TIMESHEET_SYNC:2026-12-11', 'END_OF_DAY:2026-12-11', 'ERASE_DEVICES:2026-12-11']);
  });

  test('`at ≤ now < until`: đúng `at` là đến hạn, đúng `until` là hết', () => {
    const s = slotsOf(d('2026-12-08')).find((x) => x.kind === 'CHECK_IN_AM')!;
    expect(isDue(s, vn('2026-12-08', '07:59'))).toBe(false);
    expect(isDue(s, vn('2026-12-08', '08:00'))).toBe(true);
    expect(isDue(s, vn('2026-12-08', '12:00'))).toBe(false);
  });
});

describe('isLastWorkingDayOfWeek, openRange', () => {
  test('ngày làm việc cuối tuần ISO: Thứ 6 thường; Thứ 6 là ngày lễ thì Thứ 5 (Q20)', () => {
    expect(isLastWorkingDayOfWeek(d('2026-12-11'), workCalendar([]), rules)).toBe(true);
    expect(isLastWorkingDayOfWeek(d('2026-12-10'), workCalendar([]), rules)).toBe(false);
    expect(isLastWorkingDayOfWeek(d('2026-12-10'), workCalendar([d('2026-12-11')]), rules)).toBe(true);
    expect(isLastWorkingDayOfWeek(d('2026-12-11'), workCalendar([d('2026-12-11')]), rules)).toBe(false);
  });

  test('khoảng ngày còn mở: gồm tháng trước tới giờ chốt công của nó, sau đó chỉ còn tháng này', () => {
    expect(openRange(vn('2027-01-01', '10:29'), GO_LIVE)).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(openRange(vn('2027-01-01', '10:30'), GO_LIVE)).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(openRange(vn('2026-12-03', '09:00'), d('2026-12-02'))).toEqual({ from: '2026-12-02', to: '2026-12-03' });
  });
});
