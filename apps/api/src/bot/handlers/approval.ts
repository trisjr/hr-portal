import { formatTime } from '../../shared/format.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import type { AdjustmentLog } from '../../shared/model/adjustment-log.js';
import type { Employee } from '../../shared/model/employee.js';
import { isOpenRequest, type HrRequest, type RequestStatus } from '../../shared/model/request.js';
import type { AbsentOutcome, ApprovalOutcome, CardIntent } from '../../shared/ports/card-sender.js';
import type { ActionData } from '../action-data.js';
import { refuseDecision, refuseReopen, statusLogEntry, type AdminItem, type Refusal } from '../admin-item.js';
import { canDecide } from '../approver.js';
import { alertAdmin, writeDay, type DayWrite } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { REQUEST_STATUS_LABELS, REQUEST_TITLE } from '../labels.js';
import { emptyRecord } from '../punches.js';
import { viewResult, type ActionResult, type ApprovalView, type View } from '../view.js';
import { weekRequestsOf } from './late.js';

export { canDecide };

export const NO_PERMISSION = 'You do not have permission to decide on this request.';

/** Lượt xử lý hoặc mở lại bị `admin-item` từ chối khi kiểm tra trên bản mới nhất trong `mutate`. */
export class RefusedError extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal);
    this.name = 'RefusedError';
  }
}

export const asItem = (r: HrRequest): AdminItem => ({ subject: r.personnelId, open: isOpenRequest(r.status), version: r.version });

/**
 * Chỉ đơn ân hạn, ngày thiếu logwork và ca vắng đã có kết quả cuối mới mở lại được; đơn giải trình đã ghi mốc khi duyệt
 * nên không mở lại, ca vắng đã hủy vì người đó bấm In hay ngày thiếu logwork đã có dòng thì không còn gì để quyết.
 */
const reopenable = (r: HrRequest) =>
  ((r.type === 'LATE_GRACE' || r.type === 'NO_LOGWORK') && (r.status === 'Đã duyệt' || r.status === 'Từ chối')) ||
  (r.type === 'ABSENT_SHIFT' && r.status === 'Đã duyệt');

const nameOf = (employees: Employee[], personnelId: string | null) =>
  employees.find((e) => e.personnelId === personnelId)?.fullName ?? personnelId ?? '—';

/** Màn duyệt dựng từ dữ liệu hiện tại của đơn và bản ghi. */
export async function approvalView(
  deps: Pick<BotDeps, 'attendance'>,
  request: HrRequest,
  employees: Employee[],
  state: ApprovalView['state'],
): Promise<View> {
  const requester = employees.find((e) => e.personnelId === request.personnelId);
  const record = await deps.attendance.get(recordIdOf(request.workDate, request.personnelId));
  return {
    kind: 'approval',
    view: {
      request,
      requester: requester ?? { personnelId: request.personnelId, fullName: request.personnelId, unit: null },
      punches: record,
      state,
    },
  };
}

/** Đơn LATE_GRACE mà tuần đó đã có ân hạn khác thì không duyệt được (C11); đơn khác luôn duyệt được. */
export async function approveBlockedOf(
  deps: Pick<BotDeps, 'requests' | 'rules'>,
  request: HrRequest,
): Promise<'WEEK_USED' | null> {
  if (request.type !== 'LATE_GRACE') return null;
  const weekRequests = await weekRequestsOf(deps, request.personnelId, request.workDate);
  const eligible = deps.rules.isGraceEligible({
    workDate: request.workDate,
    lateMinutes: 1,
    hasReason: true,
    weekRequests,
    excludeRequestId: request.requestId,
  });
  return eligible ? null : 'WEEK_USED';
}

/**
 * Trạng thái màn duyệt của đơn. `viewerCanDecide`: người xem là Admin quyết được đơn (bật nút mở lại);
 * người chỉ xem thì nơi gọi tự đổi đơn còn mở thành `forbidden`.
 */
export async function approvalStateOf(
  deps: Pick<BotDeps, 'requests' | 'rules'>,
  request: HrRequest,
  employees: Employee[],
  viewerCanDecide: boolean,
  retry = false,
): Promise<ApprovalView['state']> {
  if (isOpenRequest(request.status)) {
    const held = request.status === 'Tạm hoãn' && request.decidedBy !== null && request.decidedAt !== null;
    return {
      kind: 'pending',
      approveBlocked: await approveBlockedOf(deps, request),
      heldBy: held ? { name: nameOf(employees, request.decidedBy), at: request.decidedAt! } : null,
    };
  }
  return {
    kind: 'decided',
    status: request.status,
    decidedByName: nameOf(employees, request.decidedBy),
    decidedAt: request.decidedAt ?? request.createdAt,
    retry,
    canReopen: viewerCanDecide && reopenable(request),
  };
}

/** Báo cho người bấm trễ: đơn đã đổi từ lúc người đó mở trang. */
export function staleMessage(r: HrRequest, employees: Employee[]): string {
  if (r.status === 'Đã hủy' && r.decidedAt !== null) {
    return `${nameOf(employees, r.personnelId)} checked in at ${formatTime(r.decidedAt)}; this absent shift is closed.`;
  }
  if (r.status === 'Đã có logwork' && r.decidedAt !== null) {
    return `${nameOf(employees, r.personnelId)} added logwork at ${formatTime(r.decidedAt)}; nothing to decide.`;
  }
  if (r.decidedBy !== null && r.decidedAt !== null) {
    return `Already decided by ${nameOf(employees, r.decidedBy)} at ${formatTime(r.decidedAt)} (${REQUEST_STATUS_LABELS[r.status]}).`;
  }
  return 'This request has changed since you opened it. Review it again.';
}

/** Ghi log đổi trạng thái; lỗi thì chỉ báo Admin, lượt xử lý vẫn giữ (như G3 của `writeDay`). */
export async function appendStatusLog(deps: BotDeps, entry: Omit<AdjustmentLog, 'id'>): Promise<void> {
  try {
    await deps.logs.append([entry]);
  } catch (e) {
    deps.logger.error('Không ghi được HR_Adjustment_Logs', { recordId: entry.recordId, error: String(e) });
    await alertAdmin(
      deps,
      `ADJ-LOG-${entry.recordId}-${entry.at.getTime()}`,
      `Failed to write the adjustment log entry for ${entry.recordId}: ${String(e)}`,
      entry.at,
    );
  }
}

/**
 * Tác động của một đơn đã quyết lên bản ghi chấm công (bước 6). Ghi đè không bao giờ xảy ra,
 * nên chạy lại an toàn.
 */
async function applyDecision(deps: BotDeps, request: HrRequest, requester: Employee, actor: Employee, now: Date) {
  const write = (apply: DayWrite['apply']) =>
    writeDay(deps, { employee: requester, workDate: request.workDate, now, actor: actor.personnelId, reason: request.reason, apply });

  // `LogworkStatus` theo việc (#61): Accept là `Đã giải trình`, Reject là `Không` dù ngày đã có dòng, còn mở thì theo dòng thật.
  if (request.type === 'NO_LOGWORK') {
    const daily = await deps.logwork.getDailyLogwork(requester, request.workDate);
    await write((current, ctx) => {
      const base = current ?? emptyRecord(requester, request.workDate);
      const logworkStatus = deps.rules.logworkStatusOf({
        employee: requester,
        daily,
        leaves: ctx.leaves,
        requests: ctx.requests,
      });
      return { record: { ...base, logworkStatus }, changes: [] };
    });
    return;
  }

  // Còn lại chỉ tính lại công, và chỉ khi đã có bản ghi.
  const existing = await deps.attendance.get(recordIdOf(request.workDate, request.personnelId));
  if (existing === null) return;
  await write((current) => ({ record: current ?? existing, changes: [] }));
}

/** Ghi tác động của đơn lên bản ghi; lỗi thì báo Admin, đơn giữ trạng thái mới. `false` khi lỗi. */
async function applyEffects(deps: BotDeps, request: HrRequest, employees: Employee[], actor: Employee, now: Date): Promise<boolean> {
  const requester = employees.find((e) => e.personnelId === request.personnelId);
  if (!requester) {
    deps.logger.error('Không tìm thấy người nộp đơn', { requestId: request.requestId });
    return true;
  }
  try {
    await applyDecision(deps, request, requester, actor, now);
    return true;
  } catch (e) {
    deps.logger.error('Không cập nhật được bản ghi sau khi quyết đơn', { requestId: request.requestId, error: String(e) });
    await alertAdmin(
      deps,
      `DECISION-WRITE-${request.requestId}-${now.getTime()}`,
      `Request ${request.requestId} was decided, but updating the attendance record failed: ${String(e)}`,
      now,
    );
    return false;
  }
}

/** Thẻ của việc trong Nhóm Admin, cùng `cardKey` với thẻ đã gửi. */
export function absentCardIntent(request: HrRequest, employees: Employee[], outcome: AbsentOutcome | null): CardIntent {
  return {
    kind: 'ABSENT_SHIFT',
    workDate: request.workDate,
    requestId: request.requestId,
    personnelId: request.personnelId,
    name: nameOf(employees, request.personnelId),
    shift: request.shift ?? 'MORNING',
    outcome,
  };
}

/** Thẻ của việc trong Nhóm Admin sau một lần xử lý hoặc mở lại. */
export function groupCardIntent(request: HrRequest, employees: Employee[], outcome: ApprovalOutcome): CardIntent {
  if (request.type === 'ABSENT_SHIFT') return absentCardIntent(request, employees, outcome);
  return { kind: 'APPROVAL', workDate: request.workDate, requestId: request.requestId, outcome };
}

/** Cập nhật thẻ của đơn trong Nhóm Admin; lỗi thì chỉ báo Admin, lượt xử lý vẫn giữ. */
export async function updateGroupCard(deps: BotDeps, request: HrRequest, intent: CardIntent, status: string, now: Date) {
  try {
    await deps.cards.update({ kind: 'adminChat' }, intent);
  } catch (e) {
    deps.logger.error('Không cập nhật được thẻ trong Nhóm Admin', { requestId: request.requestId, error: String(e) });
    await alertAdmin(
      deps,
      `CARD-UPDATE-${request.requestId}-${now.getTime()}`,
      `Request ${request.requestId} is ${status.toLowerCase()}, but updating its card in the Admin group chat failed: ${String(e)}`,
      now,
    );
  }
}

const DECISION_OUTCOME: Record<Extract<ActionData, { verb: 'decide' }>['decision'], ApprovalOutcome['status']> = {
  approve: 'Accepted',
  pending: 'Pending',
  reject: 'Rejected',
};

const DECISION_STATUS: Record<Extract<ActionData, { verb: 'decide' }>['decision'], RequestStatus> = {
  approve: 'Đã duyệt',
  pending: 'Tạm hoãn',
  reject: 'Từ chối',
};

/** Accept, Pending hoặc Reject một đơn còn mở. Ai ghi trước thắng; lượt mang phiên bản cũ nhận "Already decided by X". */
export async function handleDecision(
  deps: BotDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'decide' }>,
): Promise<ActionResult> {
  const now = deps.clock.now();
  const [request, employees] = await Promise.all([deps.requests.get(a.requestId), deps.employees.list()]);
  if (request === null) return notice('Request not found.');
  // 1. Chỉ Admin, không phải đơn của chính mình. Người khác không thấy chi tiết đơn, kể cả người nộp.
  if (!canDecide(actor, request)) return notice(NO_PERMISSION);
  if (request.type === 'ABSENT_SHIFT') return notice('Absent shifts are decided with the absent shift options.');

  const fromReport = a.from === 'report';
  const title = `${REQUEST_TITLE[request.type]} by ${nameOf(employees, request.personnelId)}`;
  const respond = async (current: HrRequest, message: string, retry = false): Promise<ActionResult> =>
    fromReport
      ? { kind: 'message', text: message }
      : viewResult(await approvalView(deps, current, employees, await approvalStateOf(deps, current, employees, true, retry)));
  const decidedMessage = (r: HrRequest) =>
    `${title}: ${REQUEST_STATUS_LABELS[r.status]} (by ${nameOf(employees, r.decidedBy)}).`;

  // 2. Đơn đã có kết quả cuối.
  if (!isOpenRequest(request.status)) {
    return { kind: 'message', text: staleMessage(request, employees) };
  }

  // 3. Người bấm đang xem bản cũ: báo đã có người xử lý, trước mọi kiểm tra khác.
  if (refuseDecision(asItem(request), actor, a.version) === 'STALE') {
    return { kind: 'message', text: staleMessage(request, employees) };
  }

  // 4. Accept LATE_GRACE: kiểm lại điều kiện tuần (C11).
  if (a.decision === 'approve' && (await approveBlockedOf(deps, request)) === 'WEEK_USED') {
    return respond(request, `${title}: grace has already been used this week, so this cannot be accepted. You can still reject it.`);
  }

  // 5. Ghi quyết định nếu đơn vẫn ở đúng phiên bản người bấm đã thấy.
  let previous: RequestStatus = request.status;
  let decided: HrRequest;
  try {
    decided = await deps.requests.mutate(request.requestId, (current) => {
      const refusal = refuseDecision(asItem(current), actor, a.version);
      if (refusal !== null) throw new RefusedError(refusal);
      previous = current.status;
      const rejectNote = a.note.trim();
      return {
        ...current,
        status: DECISION_STATUS[a.decision],
        decidedBy: actor.personnelId,
        decidedAt: now,
        version: current.version + 1,
        note:
          a.decision === 'reject' && rejectNote !== ''
            ? [current.note, `Rejection note: ${rejectNote}`].filter(Boolean).join('\n')
            : current.note,
      };
    });
  } catch (e) {
    if (!(e instanceof RefusedError)) throw e;
    if (e.refusal === 'FORBIDDEN') return notice(NO_PERMISSION);
    const latest = (await deps.requests.get(request.requestId)) ?? request;
    return { kind: 'message', text: staleMessage(latest, employees) };
  }

  // 6. Log điều chỉnh, rồi tác động lên bản ghi.
  await appendStatusLog(
    deps,
    statusLogEntry({
      at: now,
      actor: actor.personnelId,
      subject: decided.personnelId,
      itemId: decided.requestId,
      source: 'ADMIN_DECISION',
      from: previous,
      to: decided.status,
      reason: a.note.trim() === '' ? null : a.note.trim(),
    }),
  );
  const ok = await applyEffects(deps, decided, employees, actor, now);
  const outcome = { status: DECISION_OUTCOME[a.decision], by: actor.fullName, at: now };
  await updateGroupCard(deps, decided, groupCardIntent(decided, employees, outcome), outcome.status, now);
  return respond(decided, decidedMessage(decided), !ok);
}

/** Mở lại một đơn ân hạn đã quyết: bắt buộc lý do, đơn về `Chờ duyệt`, ghi một dòng log và tính lại công ngày đó. */
export async function handleReopen(
  deps: BotDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'reopen' }>,
): Promise<ActionResult> {
  const now = deps.clock.now();
  const [request, employees] = await Promise.all([deps.requests.get(a.requestId), deps.employees.list()]);
  if (request === null) return notice('Request not found.');
  if (!canDecide(actor, request)) return notice(NO_PERMISSION);
  if (request.type !== 'LATE_GRACE' && request.type !== 'NO_LOGWORK' && request.type !== 'ABSENT_SHIFT') {
    return notice('Only late grace requests, missing logwork and absent shifts can be reopened.');
  }

  let previous: RequestStatus = request.status;
  let reopened: HrRequest;
  try {
    reopened = await deps.requests.mutate(request.requestId, (current) => {
      const refusal = refuseReopen(asItem(current), actor, a.version, a.reason);
      if (refusal !== null) throw new RefusedError(refusal);
      previous = current.status;
      return { ...current, status: 'Chờ duyệt', decidedBy: null, decidedAt: null, absence: null, version: current.version + 1 };
    });
  } catch (e) {
    if (!(e instanceof RefusedError)) throw e;
    switch (e.refusal) {
      case 'FORBIDDEN':
        return notice(NO_PERMISSION);
      case 'NO_REASON':
        return { kind: 'message', text: 'Enter a reason to reopen this request.' };
      case 'NOT_DECIDED':
        return { kind: 'message', text: 'This request is already open.' };
      case 'STALE':
        return { kind: 'message', text: staleMessage((await deps.requests.get(request.requestId)) ?? request, employees) };
    }
  }

  await appendStatusLog(
    deps,
    statusLogEntry({
      at: now,
      actor: actor.personnelId,
      subject: reopened.personnelId,
      itemId: reopened.requestId,
      source: 'REOPENED',
      from: previous,
      to: reopened.status,
      reason: a.reason.trim(),
    }),
  );
  await applyEffects(deps, reopened, employees, actor, now);
  const outcome = { status: 'Reopened' as const, by: actor.fullName, at: now };
  await updateGroupCard(deps, reopened, groupCardIntent(reopened, employees, outcome), outcome.status, now);
  return viewResult(await approvalView(deps, reopened, employees, await approvalStateOf(deps, reopened, employees, true)));
}
