import type { AttendanceRules } from '../shared/ports/attendance-rules.js';
import { isWeekend, isWorkingDay } from '../shared/calendar.js';
import { monthlyDeduction } from './deduction.js';
import { computeDay, describeDay } from './evaluate-day.js';
import { isGraceEligible } from './grace.js';
import { logworkStatusOf } from './logwork.js';
import { isOnShift, shiftLateMinutes } from './shift.js';
import { workedHours } from './worked-hours.js';

/** Quy tắc tính công (design mục 7), toàn hàm thuần. */
export const attendanceRules = {
  computeDay,
  describeDay,
  monthlyDeduction,
  isGraceEligible,
  isWorkingDay,
  isWeekend,
  shiftLateMinutes,
  workedHours,
  logworkStatusOf,
  isOnShift,
} satisfies AttendanceRules;
