import type { ShiftName } from '../../shared/model/attendance.js';
import type { Violation } from '../../shared/ports/attendance-rules.js';
import type { Unit } from '../../shared/model/unit.js';
import type { LocalDate } from '../../shared/time.js';
import type { DayFact } from '../facts.js';

export interface ViolationItem {
  personnelId: string;
  fullName: string;
  unit: Unit | null;
  date: LocalDate;
  /** `null` với vi phạm của cả ngày (`NO_LOGWORK`). */
  shift: ShiftName | null;
  kind: Violation;
}

/**
 * Mỗi vi phạm một dòng. Nguồn là `describeDay` (design 7); mỗi vi phạm xuất hiện đúng một lần,
 * ở `shift.violations` hoặc `dayViolations`. Báo cáo không tự suy vi phạm.
 */
export function violationsOf(facts: DayFact[]): ViolationItem[] {
  const items: ViolationItem[] = [];
  for (const f of facts) {
    const base = { personnelId: f.personnelId, fullName: f.fullName, unit: f.unit, date: f.date };
    for (const s of f.shifts) {
      for (const kind of s.violations) items.push({ ...base, shift: s.shift, kind });
    }
    for (const kind of f.dayViolations) items.push({ ...base, shift: null, kind });
  }
  return items;
}

/** Một ca `Ro` của một người một ngày. */
export type RoShiftItem = Omit<ViolationItem, 'kind' | 'shift'> & { shift: ShiftName };

/** Ca `Ro` (thiếu mốc khi khung bấm đã đóng): không phải vi phạm (ADR 0001) nhưng báo cáo vẫn liệt kê. */
export function roShiftsOf(facts: DayFact[]): RoShiftItem[] {
  const items: RoShiftItem[] = [];
  for (const f of facts) {
    for (const s of f.shifts) {
      if (s.status !== 'Ro') continue;
      items.push({ personnelId: f.personnelId, fullName: f.fullName, unit: f.unit, date: f.date, shift: s.shift });
    }
  }
  return items;
}

export interface RepeatViolator {
  personnelId: string;
  fullName: string;
  unit: Unit | null;
  count: number;
}

/** Repeat Violator: từ `min` (mặc định 2) vi phạm trở lên trong các fact đưa vào. */
export function repeatViolators(facts: DayFact[], min = 2): RepeatViolator[] {
  const byPerson = new Map<string, RepeatViolator>();
  for (const item of violationsOf(facts)) {
    const current = byPerson.get(item.personnelId);
    if (current) {
      current.count += 1;
      current.unit = item.unit;
    } else {
      byPerson.set(item.personnelId, {
        personnelId: item.personnelId,
        fullName: item.fullName,
        unit: item.unit,
        count: 1,
      });
    }
  }
  return [...byPerson.values()].filter((v) => v.count >= min);
}

export interface LateItem {
  personnelId: string;
  fullName: string;
  shift: ShiftName;
  lateMinutes: number;
  graced: boolean;
}

export function lateItems(facts: DayFact[]): LateItem[] {
  const items: LateItem[] = [];
  for (const f of facts) {
    for (const s of f.shifts) {
      if (s.cell === '—' || s.lateMinutes <= 0) continue;
      items.push({
        personnelId: f.personnelId,
        fullName: f.fullName,
        shift: s.shift,
        lateMinutes: s.lateMinutes,
        graced: s.graced,
      });
    }
  }
  return items;
}
