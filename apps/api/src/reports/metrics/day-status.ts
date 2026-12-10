import type { ShiftName, ShiftStatus } from '../../shared/model/attendance.js';
import type { LeaveHalf, LeaveType } from '../../shared/model/leave.js';
import type { ShiftConfig } from '../../shared/ports/attendance-rules.js';
import { instantAt, type LocalDate, type LocalTime } from '../../shared/time.js';
import { ABSENT_AM_AT, ABSENT_PM_AT } from '../../jobs/schedule.js';
import type { DayFact, PersonRef, ShiftFact } from '../facts.js';
import type { Period } from './charts.js';
import { LABELS } from '../labels.js';
import { isOpenShift } from './rates.js';

const LEAVE_STATUS: Partial<Record<ShiftStatus, LeaveType>> = {
  'Nghỉ phép (P)': 'P',
  'Nghỉ ốm (Ô)': 'Ô',
  'Nghỉ không lương (KL)': 'KL',
};

export const personOf = (f: DayFact): PersonRef => ({
  personnelId: f.personnelId,
  fullName: f.fullName,
  unit: f.unit,
});

/** Ca người đó phải làm: trong phạm vi tính công và không nghỉ (P, Ô, KL, L). */
export function requiredShifts(f: DayFact): ShiftFact[] {
  return f.shifts.filter(
    (s) => s.cell !== '—' && (s.status === null || !(s.status in LEAVE_STATUS || s.status === 'Nghỉ lễ (L)')),
  );
}

/**
 * Check-in đếm theo người (giả định 6): đã check-in là có ít nhất một mốc In ở ca phải làm.
 * Người nghỉ cả ngày không nằm trong mẫu số.
 */
export function checkInStatus(facts: DayFact[]): { done: number; notYet: PersonRef[] } {
  let done = 0;
  const notYet: PersonRef[] = [];
  for (const f of facts) {
    if (!f.eligible) continue;
    const required = requiredShifts(f);
    if (required.length === 0) continue;
    if (required.some((s) => s.hasIn)) done += 1;
    else notYet.push(personOf(f));
  }
  return { done, notYet };
}

/**
 * Check-out đếm theo người. Chưa check-out là có ca đang mở đã có In mà chưa có Out (người đó
 * vẫn có thể đang làm bù, nên không phải "thiếu dữ liệu"). Đã check-out là có mặt và mọi
 * ca có In đều có Out. Ca đã đóng mà thiếu Out thuộc mục "thiếu dữ liệu", không nằm ở đây.
 */
export function checkOutStatus(facts: DayFact[]): { done: number; notYet: PersonRef[] } {
  let done = 0;
  const notYet: PersonRef[] = [];
  for (const f of facts) {
    if (!f.eligible) continue;
    const required = requiredShifts(f);
    if (!required.some((s) => s.hasIn)) continue;
    const withIn = required.filter((s) => s.hasIn);
    if (withIn.some((s) => !s.hasOut && isOpenShift(s))) notYet.push(personOf(f));
    else if (withIn.every((s) => s.hasOut)) done += 1;
  }
  return { done, notYet };
}

export interface LeaveEntry {
  person: PersonRef;
  type: LeaveType;
  half: LeaveHalf;
}

/** Người nghỉ phép: lấy từ `status` của từng ca, không cần có bản ghi chấm công. */
export function leaveEntries(facts: DayFact[]): LeaveEntry[] {
  const entries: LeaveEntry[] = [];
  for (const f of facts) {
    if (!f.eligible) continue;
    for (const type of ['P', 'Ô', 'KL'] as const) {
      const shifts = f.shifts.filter((s) => s.status !== null && LEAVE_STATUS[s.status] === type);
      if (shifts.length === 0) continue;
      const half: LeaveHalf = shifts.length === 2 ? 'Cả ngày' : shifts[0]!.shift;
      entries.push({ person: personOf(f), type, half });
    }
  }
  return entries;
}

export interface MissingEntry {
  person: PersonRef;
  date: LocalDate;
  missingPunches: string[];
  /** Các ca thiếu mốc của mục này (Ca thiếu mốc đếm theo ca). */
  shifts: ShiftName[];
}

const punchLabel = (kind: 'In' | 'Out', shift: ShiftName) =>
  LABELS.common.punch(kind, shift === 'Sáng' ? LABELS.common.morning : LABELS.common.afternoon);

/**
 * Ca `Ro` vì thiếu mốc khi khung bấm đã đóng: các mốc còn thiếu của từng ca. Ca vắng (chưa quyết, Pending, hay đã quyết
 * Vắng không phép) không thuộc đây.
 */
export function missingEntries(facts: DayFact[], include: (s: ShiftFact) => boolean = () => true): MissingEntry[] {
  const entries: MissingEntry[] = [];
  for (const f of facts) {
    if (!f.eligible) continue;
    const missingPunches: string[] = [];
    const shifts: ShiftName[] = [];
    for (const s of f.shifts) {
      if (!include(s) || s.status !== 'Vắng (Ro)') continue;
      if (s.absenceCovered) continue;
      if (s.hasIn && s.hasOut) continue;
      if (!s.hasIn) missingPunches.push(punchLabel('In', s.shift));
      if (!s.hasOut) missingPunches.push(punchLabel('Out', s.shift));
      shifts.push(s.shift);
    }
    if (missingPunches.length > 0) entries.push({ person: personOf(f), date: f.date, missingPunches, shifts });
  }
  return entries;
}

/**
 * Ca thiếu mốc của báo cáo ngày, với kỳ cuối của `periods` là ngày đang xem: của ngày đó, cộng Out chiều còn thiếu của
 * ngày làm việc liền trước. Ca chiều thành Ro lúc 23:59, sau báo cáo 18:00 của ngày đó, nên báo ở ngày làm việc kế tiếp.
 */
export function dailyMissingEntries(periods: Period<LocalDate>[], isWorkingDay: (date: LocalDate) => boolean): MissingEntry[] {
  const day = periods[periods.length - 1]?.facts ?? [];
  // Ngày làm việc trước gần nhất: bỏ ngày lễ (`recentWorkdays` chỉ bỏ cuối tuần).
  const previous = periods.slice(0, -1).findLast((p) => isWorkingDay(p.at))?.facts ?? [];
  return [...missingEntries(previous, (s) => s.shift === 'Chiều' && s.hasIn), ...missingEntries(day)];
}

/** Người có ca Vắng không phép (ca vắng Admin đã quyết Ro); ca vắng còn chờ quyết hoặc Pending không thuộc đây. */
export function unexcusedAbsences(facts: DayFact[]): PersonRef[] {
  return facts
    .filter((f) => f.eligible && f.shifts.some((s) => s.status === 'Vắng (Ro)' && s.absenceCovered && s.cell === 'Ro'))
    .map(personOf);
}

const MINUTE_MS = 60_000;

/**
 * Chưa check-in (GLOSSARY, `checkIn.notYet`): người có ít nhất một ca phải làm mà khung In đã mở lúc `now`, ca đó chưa
 * có mốc In, chưa có ca vắng phủ, và chưa tới giờ ca đó thành ca vắng (08:30 sáng, 14:00 chiều). Đếm theo người.
 * Khác danh sách "Not Checked In" của báo cáo ngày (`checkInStatus`, người chưa có In ở ca nào): từ khi khung In chiều
 * mở tới 14:00, người đã làm ca sáng mà chưa In chiều cũng có ở đây.
 */
export function notCheckedIn(facts: DayFact[], now: Date, shifts: ShiftConfig): PersonRef[] {
  const pending = (f: DayFact, s: ShiftFact) => {
    const start: LocalTime = s.shift === 'Sáng' ? shifts.morning.start : shifts.afternoon.start;
    const opens = instantAt(f.date, start).getTime() - shifts.checkInOpensBeforeMinutes * MINUTE_MS;
    const absentAt = instantAt(f.date, s.shift === 'Sáng' ? ABSENT_AM_AT : ABSENT_PM_AT).getTime();
    return !s.hasIn && !s.absenceCovered && opens <= now.getTime() && now.getTime() < absentAt;
  };
  return facts.filter((f) => f.eligible && requiredShifts(f).some((s) => pending(f, s))).map(personOf);
}
