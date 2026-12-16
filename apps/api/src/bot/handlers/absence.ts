// Admin quyết một ca vắng (issue #36): P, KL, Vắng không phép (Ro) hoặc Pending; ca sáng có phạm vi "Full day".
import type { ShiftName } from '../../shared/model/attendance.js';
import { isOpenRequest, requestIdOf, type AbsenceDecision, type HrRequest, type RequestStatus } from '../../shared/model/request.js';
import type { LocalDate } from '../../shared/time.js';
import type { Employee } from '../../shared/model/employee.js';
import type { ActionData } from '../action-data.js';
import { refuseDecision, statusLogEntry } from '../admin-item.js';
import { canDecide, resolveApprover } from '../approver.js';
import { alertAdmin, writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { isAbsentShift } from '../../domain/absent-shift.js';
import { loadCalendar } from '../../shared/calendar.js';
import type { RequestRepo } from '../../shared/ports/repos.js';
import { absentAt } from '../../shared/shift-times.js';
import { emptyRecord } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';
import {
  absentCardIntent,
  appendStatusLog,
  approvalStateOf,
  approvalView,
  asItem,
  NO_PERMISSION,
  RefusedError,
  staleMessage,
  updateGroupCard,
} from './approval.js';

type Decide = Extract<ActionData, { verb: 'decideAbsence' }>;

const CODE_LABELS: Record<AbsenceDecision['code'], string> = {
  P: 'Leave (P)',
  KL: 'Unpaid leave (KL)',
  Ro: 'Absent without leave (Ro)',
};

/** Nhãn quyết định trên thẻ và trang: "Leave (P), full day, time-rule breach". */
export function absenceLabel(absence: AbsenceDecision | null): string {
  if (absence === null) return 'Pending';
  return [CODE_LABELS[absence.code], absence.fullDay ? 'full day' : null, absence.ruleBreach ? 'time-rule breach' : null]
    .filter(Boolean)
    .join(', ');
}

/** Giá trị trạng thái ghi vào log điều chỉnh: trạng thái đơn kèm mã, ví dụ `ACCEPTED (P, FULL_DAY)`. */
export function absenceLogValue(status: RequestStatus, absence: AbsenceDecision | null): string {
  if (absence === null) return status;
  const parts = [absence.code, absence.fullDay ? 'FULL_DAY' : null, absence.ruleBreach ? 'RULE_BREACH' : null];
  return `${status} (${parts.filter(Boolean).join(', ')})`;
}

/** Tính lại công ngày của ca vắng (tạo bản ghi nếu chưa có); lỗi thì báo Admin, thay đổi của ca vắng vẫn giữ. */
export async function recomputeAbsentDay(
  deps: BotDeps,
  request: HrRequest,
  person: Employee,
  actor: string,
  now: Date,
  what = 'was decided',
): Promise<void> {
  try {
    await writeDay(deps, {
      employee: person,
      workDate: request.workDate,
      now,
      actor,
      reason: null,
      apply: (current) => ({ record: current ?? emptyRecord(person, request.workDate), changes: [] }),
    });
  } catch (e) {
    deps.logger.error('Không cập nhật được bản ghi sau khi quyết ca vắng', { requestId: request.requestId, error: String(e) });
    await alertAdmin(
      deps,
      `DECISION-WRITE-${request.requestId}-${now.getTime()}`,
      `Absent shift ${request.requestId} ${what}, but updating the attendance record failed: ${String(e)}`,
      now,
    );
  }
}

/** Quyết một ca vắng còn mở. Ai ghi trước thắng; không ai quyết ca vắng của chính mình. */
export async function handleAbsenceDecision(deps: BotDeps, actor: Employee, a: Decide): Promise<ActionResult> {
  const now = deps.clock.now();
  const [request, employees] = await Promise.all([deps.requests.get(a.requestId), deps.employees.list()]);
  if (request === null || request.type !== 'ABSENT_SHIFT') return notice('Absent shift not found.');
  if (!canDecide(actor, request)) return notice(NO_PERMISSION);
  if (!isOpenRequest(request.status) || refuseDecision(asItem(request), actor, a.version) === 'STALE') {
    return { kind: 'message', text: staleMessage(request, employees) };
  }

  const absence: AbsenceDecision | null =
    a.decision === 'pending'
      ? null
      : {
          code: a.decision,
          fullDay: a.fullDay && request.shift === 'MORNING',
          ruleBreach: a.ruleBreach && a.decision !== 'Ro',
        };
  let previous: RequestStatus = request.status;
  let decided: HrRequest;
  try {
    decided = await deps.requests.mutate(request.requestId, (current) => {
      const refusal = refuseDecision(asItem(current), actor, a.version);
      if (refusal !== null) throw new RefusedError(refusal);
      previous = current.status;
      return {
        ...current,
        status: absence === null ? 'PENDING' : 'ACCEPTED',
        absence,
        decidedBy: actor.personnelId,
        decidedAt: now,
        version: current.version + 1,
      };
    });
  } catch (e) {
    if (!(e instanceof RefusedError)) throw e;
    if (e.refusal === 'FORBIDDEN') return notice(NO_PERMISSION);
    return { kind: 'message', text: staleMessage((await deps.requests.get(request.requestId)) ?? request, employees) };
  }

  await appendStatusLog(
    deps,
    statusLogEntry({
      at: now,
      actor: actor.personnelId,
      subject: decided.personnelId,
      itemId: decided.requestId,
      source: 'ADMIN_DECISION',
      from: previous,
      to: absenceLogValue(decided.status, decided.absence),
      reason: null,
    }),
  );
  const person = employees.find((e) => e.personnelId === decided.personnelId);
  if (person) await recomputeAbsentDay(deps, decided, person, actor.personnelId, now);
  const status = absenceLabel(decided.absence);
  await updateGroupCard(
    deps,
    decided,
    absentCardIntent(decided, employees, { status, by: actor.fullName, at: now }),
    status,
    now,
  );
  return viewResult(await approvalView(deps, decided, employees, await approvalStateOf(deps, decided, employees, true)));
}

/**
 * Người đó có mốc In của ca `shift` (tự bấm hoặc chấm hộ): ca vắng của ca đó thôi là ca vắng. Quyết định trước đó bị
 * hủy kèm một dòng log điều chỉnh, thẻ trong Nhóm Admin thành "Checked in at hh:mm". Lỗi thì báo Admin, mốc vẫn giữ.
 */
export async function voidAbsentShift(
  deps: BotDeps,
  i: { person: Employee; workDate: LocalDate; shift: ShiftName; inAt: Date; actor: string; now: Date },
): Promise<void> {
  const requestId = requestIdOf('ABSENT_SHIFT', i.workDate, i.person.personnelId, i.shift);
  try {
    const request = await deps.requests.get(requestId);
    if (request === null || request.status === 'CANCELLED') return;
    let previous = absenceLogValue(request.status, request.absence);
    const voided = await deps.requests.mutate(requestId, (current) => {
      previous = absenceLogValue(current.status, current.absence);
      return { ...current, status: 'CANCELLED', absence: null, decidedBy: i.person.personnelId, decidedAt: i.inAt, version: current.version + 1 };
    });
    await appendStatusLog(deps, {
      at: i.now,
      actor: i.actor,
      subject: i.person.personnelId,
      source: 'ABSENCE_CANCELLED',
      recordId: requestId,
      field: 'Status',
      oldValue: previous,
      newValue: voided.status,
      reason: null,
    });
    const employees = await deps.employees.list();
    await updateGroupCard(deps, voided, absentCardIntent(voided, employees, { status: 'Checked in', by: null, at: i.inAt }), 'checked in', i.now);
  } catch (e) {
    deps.logger.error('Không hủy được ca vắng sau mốc In', { requestId, error: String(e) });
    await alertAdmin(
      deps,
      `ABSENT-VOID-${requestId}-${i.now.getTime()}`,
      `${i.person.fullName} checked in, but closing absent shift ${requestId} failed: ${String(e)}`,
      i.now,
    );
  }
}

/** Tạo ca vắng chờ Admin xác nhận; đơn trùng mã được dùng lại. Job ca vắng và Xóa mốc dùng chung. */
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

type Reopen = { person: Employee; workDate: LocalDate; shift: ShiftName; actor: string; reason: string; now: Date };

/** Đưa ca vắng về Chờ: mở lại ca vắng đã hủy hoặc tạo mới. `null`: ca đó không thành ca vắng, hoặc ca vắng chưa bị hủy. */
async function putAbsentShiftBack(
  deps: BotDeps,
  i: Reopen,
  requestId: string,
): Promise<{ request: HrRequest; created: boolean; employees: Employee[] } | null> {
  const [calendar, leaves, records, requests, employees] = await Promise.all([
    loadCalendar(deps, i.workDate, i.workDate),
    deps.leaves.listInRange(i.workDate, i.workDate),
    deps.attendance.listInRange(i.workDate, i.workDate),
    deps.requests.listInRange(i.workDate, i.workDate),
    deps.employees.list(),
  ]);
  if (!deps.rules.isWorkingDay(i.workDate, calendar)) return null;
  if (!isAbsentShift(i.person, i.workDate, i.shift, { leaves, records, requests }, deps.config.goLiveDate)) return null;
  const request = requests.find((r) => r.requestId === requestId) ?? null;
  if (request === null) {
    return { request: await createAbsentShift(deps.requests, i.person, employees, i.workDate, i.shift), created: true, employees };
  }
  if (request.status !== 'CANCELLED') return null;
  let previous: RequestStatus = request.status;
  const reopened = await deps.requests.mutate(requestId, (current) => {
    previous = current.status;
    return { ...current, status: 'OPEN', absence: null, decidedBy: null, decidedAt: null, version: current.version + 1 };
  });
  await appendStatusLog(
    deps,
    statusLogEntry({
      at: i.now,
      actor: i.actor,
      subject: i.person.personnelId,
      itemId: requestId,
      source: 'REOPENED',
      from: previous,
      to: reopened.status,
      reason: i.reason,
    }),
  );
  return { request: reopened, created: false, employees };
}

/**
 * Mốc In của ca `shift` bị xóa mốc: ca đó lại là ca vắng chờ Admin xác nhận, như thể mốc In chưa từng được ghi. Ca vắng
 * đã bị mốc In đó hủy thì mở lại, quyết định cũ không giữ; chưa có thì tạo mới. Ngày đó được tính công lại, thẻ trong
 * Nhóm Admin về trạng thái chờ. Lỗi thì báo Admin, mốc vẫn bị xóa.
 */
export async function reopenAbsentShift(deps: BotDeps, i: Reopen): Promise<void> {
  if (i.now < absentAt(i.workDate, i.shift)) return;
  const requestId = requestIdOf('ABSENT_SHIFT', i.workDate, i.person.personnelId, i.shift);
  let back: Awaited<ReturnType<typeof putAbsentShiftBack>>;
  try {
    back = await putAbsentShiftBack(deps, i, requestId);
  } catch (e) {
    deps.logger.error('Không mở lại được ca vắng sau khi xóa mốc In', { requestId, error: String(e) });
    await alertAdmin(
      deps,
      `ABSENT-RESTORE-${requestId}-${i.now.getTime()}`,
      `A punch of ${i.person.fullName} was removed, but putting absent shift ${requestId} back to pending failed: ${String(e)}`,
      i.now,
    );
    return;
  }
  if (back === null) return;
  const { request, created, employees } = back;
  await recomputeAbsentDay(deps, request, i.person, i.actor, i.now, created ? 'was created' : 'was put back to pending');
  if (!created) {
    await updateGroupCard(deps, request, absentCardIntent(request, employees, null), 'pending', i.now);
    return;
  }
  try {
    await deps.cards.send({ kind: 'adminChat' }, absentCardIntent(request, employees, null));
  } catch (e) {
    deps.logger.error('Không đăng được thẻ ca vắng sau khi xóa mốc In', { requestId, error: String(e) });
    await alertAdmin(
      deps,
      `ABSENT-CARD-${requestId}-${i.now.getTime()}`,
      `A punch of ${i.person.fullName} was removed and absent shift ${requestId} was created, but posting its card to the Admin group chat failed: ${String(e)}`,
      i.now,
    );
  }
}
