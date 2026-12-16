// Ca vắng lúc 08:30 và 14:00 (issue #36): tạo việc cho Admin, thẻ vào Nhóm Admin, tin gộp cho Head.
import { resolveApprover } from '../bot/approver.js';
import { absentCardIntent } from '../bot/handlers/approval.js';
import { slotOf } from '../bot/punches.js';
import { recordIdOf, type AttendanceRecord, type ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { RequestRepo } from '../shared/ports/repos.js';
import { sameUnit } from '../shared/model/unit.js';
import { isFullDayAbsence, type HrRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';
import { isScheduled, leaveFor } from './recipients.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

/** Người `personnelId` đã có mốc In của ca `shift` ngày `date` trong `records`. */
export const hasIn = (records: AttendanceRecord[], date: LocalDate, personnelId: string, shift: ShiftName) =>
  records.find((r) => r.recordId === recordIdOf(date, personnelId))?.[slotOf('CHECK_IN', shift)] != null;

/** Ca sáng đã được quyết "Full day": ca chiều không thành ca vắng nữa. */
export const coveredByFullDay = (requests: HrRequest[], personnelId: string) =>
  requests.some((r) => r.personnelId === personnelId && isFullDayAbsence(r));

/** Dữ liệu một ngày để xét ca vắng. */
export interface AbsentShiftDay {
  leaves: Leave[];
  records: AttendanceRecord[];
  requests: HrRequest[];
}

/**
 * Ca `shift` ngày `date` của `e` thành ca vắng: người phải chấm công, chưa có In, không nghỉ P/KL và chưa được quyết
 * "Full day" từ sáng. Nơi gọi tự kiểm ngày làm việc.
 */
export const isAbsentShift = (e: Employee, date: LocalDate, shift: ShiftName, day: AbsentShiftDay, goLiveDate: LocalDate) =>
  isScheduled(e, date, goLiveDate) &&
  !leaveFor(day.leaves, day.requests, e.personnelId, date, shift) &&
  !hasIn(day.records, date, e.personnelId, shift) &&
  !(shift === 'AFTERNOON' && coveredByFullDay(day.requests, e.personnelId));

/** Tạo ca vắng chờ Admin xác nhận; đơn trùng mã được dùng lại. */
export const createAbsentShift = (requests: RequestRepo, e: Employee, employees: Employee[], date: LocalDate, shift: ShiftName) =>
  requests.create({
    type: 'ABSENT_SHIFT',
    personnelId: e.personnelId,
    workDate: date,
    shift,
    reason: '',
    note: null,
    status: 'OPEN',
    approver: resolveApprover(e, employees)?.personnelId ?? null,
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    absence: null,
  });

/**
 * Tạo ca vắng ca `shift` ngày `date` cho mỗi người phải chấm công chưa có In, không nghỉ P/KL và chưa được quyết
 * "Full day" từ sáng; trả thẻ cho Nhóm Admin và một tin gộp cho mỗi Head có Unit có ca vắng. Chạy lại an toàn: đơn
 * trùng mã được dùng lại, nhật ký thẻ chặn gửi trùng. Nơi gọi chỉ gọi cho ngày làm việc.
 */
export async function absentShiftItems(ctx: JobContext, date: LocalDate, shift: ShiftName): Promise<SendItem[]> {
  const [employees, leaves, records, requests] = await Promise.all([
    ctx.employees.list(),
    ctx.leaves.listInRange(date, date),
    ctx.attendance.listInRange(date, date),
    ctx.requests.listInRange(date, date),
  ]);
  const absent = employees
    .filter((e) => isAbsentShift(e, date, shift, { leaves, records, requests }, ctx.config.goLiveDate))
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId));

  const items: SendItem[] = [];
  for (const e of absent) {
    const request = await createAbsentShift(ctx.requests, e, employees, date, shift);
    items.push({ target: { kind: 'adminChat' }, intent: absentCardIntent(request, employees, null) });
  }

  const heads = employees.filter((e) => e.active && e.role === 'Head' && e.unit !== null);
  for (const head of heads.sort((a, b) => a.personnelId.localeCompare(b.personnelId))) {
    const names = absent.filter((e) => sameUnit(e.unit, head.unit)).map((e) => e.fullName);
    if (names.length === 0) continue;
    items.push({
      target: { kind: 'person', personnelId: head.personnelId },
      intent: { kind: 'ABSENT_DIGEST', workDate: date, shift, unit: head.unit!.name, names },
    });
  }
  return items;
}
