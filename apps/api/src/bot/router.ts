import type { PunchDevice } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LogworkDraftRepo } from '../shared/ports/repos.js';
import { parseActionData, REMOVED_VERB_MESSAGE, REMOVED_VERBS } from './action-data.js';
import { submitProxy } from './commands/proxy.js';
import { notice, type BotDeps } from './deps.js';
import { handleAbsenceDecision } from './handlers/absence.js';
import { handleDecision, handleReopen } from './handlers/approval.js';
import { handleLateReason } from './handlers/late.js';
import { handleLogworkWrite } from './handlers/logwork.js';
import { handleDraftWrite } from './handlers/logwork-draft.js';
import { handleConfirmDrafts } from './handlers/logwork-draft-confirm.js';
import { handlePunch } from './handlers/punch.js';
import type { ActionResult } from './view.js';

/** Verb mà thẻ thuộc về một người: chỉ chính người đó được bấm. */
const OWNED_VERBS = new Set([
  'punch',
  'lateReason',
  'addLogwork',
  'editLogwork',
  'deleteLogwork',
  'editDraft',
  'discardDraft',
  'confirmDraft',
  'confirmDrafts',
]);

/**
 * Xử lý một lượt bấm. `actor` phải lấy qua `employeeByUpn` (chỉ nhân viên `Active`); router tin `actor`
 * và không tự kiểm tra lại trạng thái hoạt động. `device` là thiết bị bấm của request (IP, User-Agent); chỉ verb `punch` dùng.
 */
export async function routeAction(
  deps: BotDeps & { logworkDrafts: LogworkDraftRepo },
  i: { actor: Employee; verb: string; data: unknown; device?: PunchDevice },
): Promise<ActionResult> {
  const { actor } = i;
  if (REMOVED_VERBS.has(i.verb)) return notice(REMOVED_VERB_MESSAGE);
  const a = parseActionData(i.verb, i.data);
  if (a === null) return notice('This card is invalid or no longer usable.');
  if (OWNED_VERBS.has(a.verb) && 'personnelId' in a && a.personnelId !== actor.personnelId) {
    deps.logger.error('Bấm thẻ của người khác', { actor: actor.personnelId, verb: a.verb });
    return notice('This card does not belong to you.');
  }

  switch (a.verb) {
    case 'punch':
      return handlePunch(deps, actor, a, i.device);
    case 'lateReason':
      return handleLateReason(deps, actor, a);
    case 'addLogwork':
    case 'editLogwork':
    case 'deleteLogwork':
      return handleLogworkWrite(deps, actor, a);
    case 'editDraft':
    case 'discardDraft':
      return handleDraftWrite(deps, actor, a);
    case 'confirmDraft':
    case 'confirmDrafts':
      return handleConfirmDrafts(deps, actor, a);
    case 'decide':
      return handleDecision(deps, actor, a);
    case 'decideAbsence':
      return handleAbsenceDecision(deps, actor, a);
    case 'reopen':
      return handleReopen(deps, actor, a);
    case 'proxy':
      return submitProxy(deps, actor, a);
  }
}
