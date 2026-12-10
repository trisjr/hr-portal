import type { Employee } from '../shared/model/employee.js';
import { requestIdOf, type HrRequest, type NewHrRequest } from '../shared/model/request.js';
import { alertAdmin } from './day-write.js';
import type { BotDeps } from './deps.js';
import { resolveApprover } from './approver.js';

export type RequestDraft = Pick<
  NewHrRequest,
  'type' | 'workDate' | 'shift' | 'reason' | 'note' | 'submitDeadline'
>;

/**
 * Tạo đơn `OPEN` và gửi thẻ duyệt vào Nhóm Admin (design mục 9, issue #35).
 * Đơn trùng mã thì dùng lại, không gửi thẻ lần nữa.
 */
export async function submitRequest(
  deps: BotDeps,
  i: { requester: Employee; draft: RequestDraft; now: Date },
): Promise<{ request: HrRequest; created: boolean }> {
  const { requester, draft, now } = i;
  const requestId = requestIdOf(draft.type, draft.workDate, requester.personnelId, draft.shift);
  const [existing, employees] = await Promise.all([deps.requests.get(requestId), deps.employees.list()]);
  const created = existing === null;
  const approver = resolveApprover(requester, employees);

  const request = await deps.requests.create({
    ...draft,
    personnelId: requester.personnelId,
    status: 'OPEN',
    approver: approver?.personnelId ?? null,
    decidedBy: null,
    decidedAt: null,
  });
  if (!created) return { request, created };

  // Không còn Admin nào khác người nộp thì không ai quyết được đơn: báo, nhưng thẻ vẫn vào Nhóm Admin.
  if (approver === null) {
    await alertAdmin(deps, `NO-APPROVER-${requestId}`, `No approver found for request ${requestId}.`, now);
  }
  try {
    await deps.cards.send({ kind: 'adminChat' }, { kind: 'APPROVAL', workDate: request.workDate, requestId, outcome: null });
  } catch (e) {
    deps.logger.error('Không gửi được thẻ duyệt vào Nhóm Admin', { requestId, error: String(e) });
    await alertAdmin(
      deps,
      `APPROVAL-FAILED-${requestId}`,
      `Failed to send approval card for request ${requestId} to the Admin group chat: ${String(e)}`,
      now,
    );
  }
  return { request, created };
}
