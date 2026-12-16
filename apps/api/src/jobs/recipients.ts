// Ai nhận thẻ nào (Q10, Q19, plan P2 mục 3 "Báo cáo: ai nhận"). Toàn hàm thuần.
import type { ShiftName } from '../shared/model/attendance.js';
import { isScheduled, leaveFor } from '../domain/schedule.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import type { CardTarget } from '../shared/ports/card-sender.js';
import type { ReportAudience } from '../shared/ports/reports.js';
import type { LocalDate } from '../shared/time.js';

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
