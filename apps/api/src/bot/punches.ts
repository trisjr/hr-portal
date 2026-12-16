import type { AdjustmentSource } from '../shared/model/adjustment-log.js';
import {
  recordIdOf,
  type AttendanceRecord,
  type PunchDevice,
  type PunchNote,
  type PunchTrigger,
  type ShiftName,
  type SourceAudit,
} from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LocalDate } from '../shared/time.js';
import type { PunchSlot } from './action-data.js';

export const PUNCH_COLUMN: Record<PunchSlot, string> = {
  inMorning: 'InMorning',
  outMorning: 'OutMorning',
  inAfternoon: 'InAfternoon',
  outAfternoon: 'OutAfternoon',
};

export type { PunchTrigger };

/** Thiết bị bấm của lượt tự bấm không qua HTTP (test, script): không biết IP lẫn User-Agent. */
export const UNKNOWN_DEVICE: PunchDevice = { ip: 'unknown', userAgent: null };

/** `source = null`: nhân viên tự bấm, không ghi log điều chỉnh. `newValue = null`: mốc bị xóa (Xóa mốc). */
export interface PunchChange {
  slot: PunchSlot;
  oldValue: Date | null;
  newValue: Date | null;
  source: AdjustmentSource | null;
}

const AUDIT: Record<PunchTrigger, SourceAudit> = {
  self: 'SELF',
  proxy: 'ADMIN_PROXY',
};

const LOG_SOURCE: Record<PunchTrigger, AdjustmentSource | null> = {
  self: null,
  proxy: 'ADMIN_PROXY',
};

const SHIFT_SLOTS: Record<ShiftName, [PunchSlot, PunchSlot]> = {
  MORNING: ['inMorning', 'outMorning'],
  AFTERNOON: ['inAfternoon', 'outAfternoon'],
};

export function emptyRecord(employee: Employee, workDate: LocalDate): AttendanceRecord {
  return {
    recordId: recordIdOf(workDate, employee.personnelId),
    workDate,
    personnelId: employee.personnelId,
    fullName: employee.fullName,
    unit: employee.unit,
    inMorning: null,
    outMorning: null,
    inAfternoon: null,
    outAfternoon: null,
    shift1Status: null,
    shift2Status: null,
    dailyCode: null,
    lateMinutes: 0,
    earlyMinutes: 0,
    shortfallMinutes: 0,
    isCompensated: false,
    logworkStatus: null,
    clickUpTasks: null,
    sourceAudit: [],
    flags: [],
    punchOrigins: {},
    punchNotes: {},
  };
}

export function slotOf(card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName): PunchSlot {
  return SHIFT_SLOTS[shift][card === 'CHECK_IN' ? 0 : 1];
}

export function shiftOf(slot: PunchSlot): ShiftName {
  return slot === 'inMorning' || slot === 'outMorning' ? 'MORNING' : 'AFTERNOON';
}

/** Ca của mốc In `slot`; `null` nếu `slot` là mốc Out. */
export function inShiftOf(slot: PunchSlot): ShiftName | null {
  return slot === 'inMorning' || slot === 'inAfternoon' ? shiftOf(slot) : null;
}

const withItem = <T>(list: T[], item: T): T[] => (list.includes(item) ? list : [...list, item]);

export interface ApplyPunchInput {
  current: AttendanceRecord | null;
  employee: Employee;
  workDate: LocalDate;
  slot: PunchSlot;
  at: Date;
  trigger: PunchTrigger;
  /** Thiết bị bấm của lượt tự bấm; chấm hộ bỏ qua (mốc chấm hộ không có thiết bị bấm). */
  device: PunchDevice | null;
  overwrite: boolean;
  /** Ghi chú mốc ghi cùng mốc (ADR 0009); chỉ lưu khi mốc được ghi. Bỏ trống thì giữ ghi chú đang có của mốc. */
  note?: PunchNote | null;
}

/**
 * Hàm thuần: không sửa `current`. Mốc được ghi thì nguồn của mốc đổi theo: tự bấm kèm thiết bị bấm, chấm hộ không có
 * (chấm hộ đè mốc tự bấm thì thiết bị bấm cũ mất hẳn). Mốc không đổi thì giữ nguồn cũ. Ghi chú mốc đang có luôn được giữ.
 */
export function applyPunch(i: ApplyPunchInput): { record: AttendanceRecord; changes: PunchChange[] } {
  const base = i.current ?? emptyRecord(i.employee, i.workDate);
  const old = base[i.slot];
  if ((old !== null && !i.overwrite) || old?.getTime() === i.at.getTime()) {
    return { record: { ...base }, changes: [] };
  }

  const record: AttendanceRecord = {
    ...base,
    [i.slot]: i.at,
    sourceAudit: withItem(base.sourceAudit, AUDIT[i.trigger]),
    punchOrigins: {
      ...base.punchOrigins,
      [i.slot]: { trigger: i.trigger, device: i.trigger === 'self' ? i.device : null },
    },
    punchNotes: i.note ? { ...base.punchNotes, [i.slot]: i.note } : base.punchNotes,
  };
  const changes: PunchChange[] = [
    { slot: i.slot, oldValue: old, newValue: i.at, source: LOG_SOURCE[i.trigger] },
  ];

  return { record, changes };
}

/**
 * Xóa mốc, hàm thuần: slot về `null`, nguồn và Ghi chú mốc của slot mất theo; Nguồn mốc của bản ghi giữ nguyên vì là tập
 * mọi nguồn đã từng ghi. Chỉ xóa mốc chấm hộ: slot trống hoặc không còn là mốc chấm hộ (vừa bị ghi khác) thì không đổi gì.
 */
export function removePunch(current: AttendanceRecord, slot: PunchSlot): { record: AttendanceRecord; changes: PunchChange[] } {
  const old = current[slot];
  if (old === null || current.punchOrigins[slot]?.trigger !== 'proxy') return { record: { ...current }, changes: [] };
  const punchOrigins = { ...current.punchOrigins };
  const punchNotes = { ...current.punchNotes };
  delete punchOrigins[slot];
  delete punchNotes[slot];
  return {
    record: { ...current, [slot]: null, punchOrigins, punchNotes },
    changes: [{ slot, oldValue: old, newValue: null, source: LOG_SOURCE.proxy }],
  };
}
