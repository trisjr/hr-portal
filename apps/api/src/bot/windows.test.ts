import { describe, expect, test } from 'vitest';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { parseLocalDate, parseLocalTime } from '../shared/time.js';
import { vn } from './testing/fixtures.js';
import { isOpen, punchWindow } from './windows.js';

const D = parseLocalDate('2026-12-07');
const SHIFTS: ShiftConfig = {
  morning: { start: parseLocalTime('08:00'), end: parseLocalTime('12:00') },
  afternoon: { start: parseLocalTime('13:30'), end: parseLocalTime('17:30') },
  onTimeWindowMinutes: 15,
  checkInOpensBeforeMinutes: 15,
};
const at = (t: string) => vn('2026-12-07', t);

describe('khung bấm', () => {
  test('Check-in sáng: 07:44 đóng, 07:45 mở (trước giờ bắt đầu ca 15 phút), 11:59 mở, 12:00 đóng', () => {
    const w = punchWindow(D, 'CHECK_IN', 'MORNING', SHIFTS);
    expect(isOpen(w, at('07:44'))).toBe(false);
    expect(isOpen(w, at('07:45'))).toBe(true);
    expect(isOpen(w, at('11:59'))).toBe(true);
    expect(isOpen(w, at('12:00'))).toBe(false);
  });

  test('Check-out sáng: 12:00 mở, 13:29 mở, 13:30 đóng', () => {
    const w = punchWindow(D, 'CHECK_OUT', 'MORNING', SHIFTS);
    expect(isOpen(w, at('11:59'))).toBe(false);
    expect(isOpen(w, at('12:00'))).toBe(true);
    expect(isOpen(w, at('13:29'))).toBe(true);
    expect(isOpen(w, at('13:30'))).toBe(false);
  });

  test('Check-in chiều: 13:14 đóng, 13:15 mở, 17:30 đóng', () => {
    const w = punchWindow(D, 'CHECK_IN', 'AFTERNOON', SHIFTS);
    expect(isOpen(w, at('13:14'))).toBe(false);
    expect(isOpen(w, at('13:15'))).toBe(true);
    expect(isOpen(w, at('17:30'))).toBe(false);
  });

  test('Check-out chiều: 23:58:59 mở; 23:59:00 đóng (cùng mốc Out chiều 23:59 của domain)', () => {
    const w = punchWindow(D, 'CHECK_OUT', 'AFTERNOON', SHIFTS);
    expect(isOpen(w, at('17:29'))).toBe(false);
    expect(isOpen(w, at('17:30'))).toBe(true);
    expect(isOpen(w, new Date(at('23:58').getTime() + 59_000))).toBe(true);
    expect(isOpen(w, at('23:59'))).toBe(false);
    expect(isOpen(w, new Date(at('23:59').getTime() + 30_000))).toBe(false);
    expect(w.end).toEqual(at('23:59'));
  });

  test('thẻ hôm qua bấm lúc 00:10 hôm nay là hết hạn', () => {
    const w = punchWindow(parseLocalDate('2026-12-06'), 'CHECK_OUT', 'AFTERNOON', SHIFTS);
    expect(isOpen(w, vn('2026-12-07', '00:10'))).toBe(false);
  });

  test('khung lấy theo ShiftConfig', () => {
    const shifts = { ...SHIFTS, morning: { ...SHIFTS.morning, start: parseLocalTime('08:30') } };
    const w = punchWindow(D, 'CHECK_IN', 'MORNING', shifts);
    expect(isOpen(w, at('08:14'))).toBe(false);
    expect(isOpen(w, at('08:15'))).toBe(true);
    const sameStart = punchWindow(D, 'CHECK_IN', 'MORNING', { ...SHIFTS, checkInOpensBeforeMinutes: 0 });
    expect(isOpen(sameStart, at('07:59'))).toBe(false);
    expect(isOpen(sameStart, at('08:00'))).toBe(true);
  });
});
