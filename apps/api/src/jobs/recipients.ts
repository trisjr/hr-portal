// Ai nhận thẻ nào (Q10, Q19, plan P2 mục 3 "Báo cáo: ai nhận"). Toàn hàm thuần.
import type { ShiftName } from '../shared/model/attendance.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import type { Leave, LeaveHalf, LeaveType } from '../shared/model/leave.js';
import { isFullDayAbsence, type HrRequest } from '../shared/model/request.js';
import type { CardTarget } from '../shared/ports/card-sender.js';
import type { ReportAudience } from '../shared/ports/reports.js';
import type { LocalDate } from '../shared/time.js';

/**
 * Người phải chấm công ngày `date`: `Active`, `AttendanceRequired = Có`, trong `StartDate`–`EndDate`,
 * ngày ≥ `GoLiveDate`. Domain không xét `Active` nên jobs xét (Q10). Ngày làm việc do nơi gọi xét.
 */
export function isScheduled(e: Employee, date: LocalDate, goLiveDate: LocalDate): boolean {
  return (
    e.active &&
    e.attendanceRequired &&
    date >= goLiveDate &&
    date >= e.startDate &&
    (e.endDate === null || date <= e.endDate)
  );
}

/**
 * Người phải chấm công ngày `date`: ngày làm việc (`workingDay`, nơi gọi tính theo Ngày lễ) và `isScheduled`. Job làm
 * mới bản ghi và bảng Attendance detail dùng chung để hai nơi không lệch nhau.
 */
export function mustPunch(e: Employee, date: LocalDate, goLiveDate: LocalDate, workingDay: boolean): boolean {
  return workingDay && isScheduled(e, date, goLiveDate);
}

/** Người đó nghỉ cả hai ca ngày `date` (nghỉ cả ngày, hoặc nghỉ từng ca đủ hai ca). */
export const isFullDayLeave = (leaves: Leave[], requests: HrRequest[], personnelId: string, date: LocalDate): boolean =>
  leaveFor(leaves, requests, personnelId, date, 'MORNING') !== undefined &&
  leaveFor(leaves, requests, personnelId, date, 'AFTERNOON') !== undefined;

/**
 * Nghỉ phép phủ ca `shift` ngày `date` của người đó, `undefined` nếu không nghỉ. Hai nguồn, theo thứ tự: dòng nghỉ phép
 * (`FULL_DAY` hoặc đúng ca), rồi ca vắng Admin đã quyết P hoặc KL (ca đó, hoặc ca sáng quyết "Full day"). Mọi nơi cần
 * biết ai nghỉ đọc qua hàm này. `half` là `FULL_DAY` khi nghỉ phủ cả ngày.
 */
export function leaveFor(
  leaves: Leave[],
  requests: HrRequest[],
  personnelId: string,
  date: LocalDate,
  shift: ShiftName,
): { type: LeaveType; half: LeaveHalf } | undefined {
  const row = leaves.find(
    (l) => l.personnelId === personnelId && l.date === date && (l.half === 'FULL_DAY' || l.half === shift),
  );
  if (row) return { type: row.type, half: row.half };
  const absence = requests.find(
    (r) =>
      r.type === 'ABSENT_SHIFT' &&
      r.personnelId === personnelId &&
      r.workDate === date &&
      r.status === 'ACCEPTED' &&
      (r.shift === shift || (shift === 'AFTERNOON' && isFullDayAbsence(r))),
  );
  const code = absence?.absence?.code;
  if (code !== 'P' && code !== 'KL') return undefined;
  return { type: code, half: isFullDayAbsence(absence!) ? 'FULL_DAY' : shift };
}

/**
 * Người nhận thẻ Check-in, Check-out của ca `shift` (Q10, design mục 8): người phải chấm công, bỏ ca đang nghỉ.
 * Thẻ Check-out gửi cho mọi người nhận ca đó, kể cả người chưa check-in. Nơi gọi chỉ gọi cho ngày làm việc.
 */
export function punchCardRecipients(
  employees: Employee[],
  leaves: Leave[],
  requests: HrRequest[],
  date: LocalDate,
  shift: ShiftName,
  goLiveDate: LocalDate,
): Employee[] {
  return employees
    .filter((e) => isScheduled(e, date, goLiveDate) && !leaveFor(leaves, requests, e.personnelId, date, shift))
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId));
}

/**
 * Người nhận thông báo của Admin (`EXPORT_READY`, `ADMIN_ALERT`, đóng tháng): mọi Admin và CEO `Active` theo
 * `personnelId` tăng dần, rồi owner. Owner trùng email với một người trong đó (không phân biệt hoa thường) thì không thêm lần nữa.
 */
export function adminTargets(employees: Employee[], ownerEmail: string): CardTarget[] {
  const admins = employees
    .filter((e) => e.active && hasAdminRights(e.role))
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId));
  const owner = ownerEmail.trim().toLowerCase();
  const targets = admins.map((e): CardTarget => ({ kind: 'person', personnelId: e.personnelId }));
  if (!admins.some((e) => e.email.trim().toLowerCase() === owner)) targets.push({ kind: 'email', email: ownerEmail });
  return targets;
}

/**
 * Người nhận thông báo báo cáo và vai xem báo cáo của từng người (issue #39): `adminTargets` (kể cả CEO) với vai Admin, rồi
 * mỗi Head `Active` có Unit với Unit của mình theo `personnelId` tăng dần (ADR 0012).
 */
export function reportTargets(employees: Employee[], ownerEmail: string): { target: CardTarget; audience: ReportAudience }[] {
  const heads = employees
    .filter((e) => e.active)
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId))
    .flatMap((e): { target: CardTarget; audience: ReportAudience }[] =>
      e.role === 'Head' && e.unit !== null
        ? [{ target: { kind: 'person', personnelId: e.personnelId }, audience: { role: 'Head', unit: e.unit } }]
        : [],
    );
  return [...adminTargets(employees, ownerEmail).map((target) => ({ target, audience: { role: 'Admin' } as const })), ...heads];
}
