import { describe, expect, it } from 'vitest';
import { attendanceRules } from './index.js';

describe('attendanceRules', () => {
  it('có đủ 10 hàm của AttendanceRules', () => {
    const names = [
      'computeDay',
      'describeDay',
      'monthlyDeduction',
      'isGraceEligible',
      'isWorkingDay',
      'isWeekend',
      'shiftLateMinutes',
      'workedHours',
      'logworkStatusOf',
      'isOnShift',
    ];
    expect(Object.keys(attendanceRules).sort()).toEqual([...names].sort());
    for (const name of names) expect(typeof attendanceRules[name as keyof typeof attendanceRules]).toBe('function');
  });
});
