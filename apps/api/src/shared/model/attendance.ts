import type { LocalDate } from '../time.js';
import type { Unit } from './unit.js';

export type ShiftName = 'MORNING' | 'AFTERNOON';

export type ShiftStatus =
  | 'Đúng giờ'
  | 'Muộn'
  | 'Nghỉ phép (P)'
  | 'Nghỉ ốm (Ô)'
  | 'Nghỉ không lương (KL)'
  | 'Nghỉ lễ (L)'
  | 'Vắng (Ro)';

export type SourceAudit = 'Tự bấm Teams' | 'ADMIN_PROXY';

export type LogworkStatus = 'Có' | 'Không' | 'Đã giải trình' | 'Lỗi đọc' | 'Không áp dụng';

export type AttendanceFlag = 'AUTO_OUT_MORNING';

export type PunchSlot = 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon';

/** Ai ghi một mốc: nhân viên tự bấm hay Admin chấm hộ. */
export type PunchTrigger = 'self' | 'proxy';

/** Thiết bị bấm (ADR 0007): IP và User-Agent của request đã ghi mốc. Chỉ để tra cứu, không ảnh hưởng cách tính công. */
export interface PunchDevice {
  /** `'unknown'` khi không xác định được IP. */
  ip: string;
  userAgent: string | null;
}

/** Nguồn của một mốc. Mốc chấm hộ không có thiết bị bấm; mốc tự bấm có `device: null` là thiết bị bấm đã bị xóa theo hạn lưu. */
export interface PunchOrigin {
  trigger: PunchTrigger;
  device: PunchDevice | null;
}

/**
 * Ghi chú mốc (ADR 0009): lời nhân viên tự ghi kèm một mốc mình tự bấm, đã bỏ khoảng trắng hai đầu và không rỗng.
 * Chỉ để Admin đọc, không đổi cách tính công.
 */
export type PunchNote = string;

/** Một item của `HR_Attendance_Records`: mỗi người mỗi ngày 1 item, khóa là `recordId`. */
export interface AttendanceRecord {
  /** Cột `Title`, dạng `ATT-YYYYMMDD-<PersonnelID>`. */
  recordId: string;
  workDate: LocalDate;
  personnelId: string;
  fullName: string;
  /** Unit của người đó tại ngày này. */
  unit: Unit | null;
  inMorning: Date | null;
  outMorning: Date | null;
  inAfternoon: Date | null;
  outAfternoon: Date | null;
  /** `null` khi ca đang mở. */
  shift1Status: ShiftStatus | null;
  shift2Status: ShiftStatus | null;
  /** Định dạng (`X`, `0.5X+0.5P`, ...) do `attendance-rules` quyết theo design mục 6. */
  dailyCode: string | null;
  lateMinutes: number;
  earlyMinutes: number;
  /** Phút thiếu hụt của riêng ngày này. Lũy kế tháng là tổng của trường này. */
  shortfallMinutes: number;
  isCompensated: boolean;
  logworkStatus: LogworkStatus | null;
  clickUpTasks: string | null;
  sourceAudit: SourceAudit[];
  flags: AttendanceFlag[];
  /** Nguồn của từng mốc. Mốc có giờ mà không có mục ở đây là mốc ghi trước khi có Thiết bị bấm. */
  punchOrigins: Partial<Record<PunchSlot, PunchOrigin>>;
  /** Ghi chú mốc của từng mốc, tối đa một ghi chú mỗi mốc. Mốc không có mục ở đây là mốc không có ghi chú. */
  punchNotes: Partial<Record<PunchSlot, PunchNote>>;
}

/** Ghi chú mốc của `slot`, `null` khi không có bản ghi hoặc mốc không có ghi chú. */
export function punchNoteOf(record: AttendanceRecord | null | undefined, slot: PunchSlot): PunchNote | null {
  return record?.punchNotes[slot] ?? null;
}

export function recordIdOf(date: LocalDate, personnelId: string): string {
  return `ATT-${date.replaceAll('-', '')}-${personnelId}`;
}
