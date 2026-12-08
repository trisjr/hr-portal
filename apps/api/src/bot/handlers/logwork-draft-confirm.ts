import type { Employee } from '../../shared/model/employee.js';
import type { LogworkDraft } from '../../shared/model/logwork.js';
import type { LogworkDraftRepo } from '../../shared/ports/repos.js';
import type { ActionData } from '../action-data.js';
import { notice, type BotDeps } from '../deps.js';
import { viewResult, type ActionResult } from '../view.js';
import { viewOfIntent } from '../views.js';
import { requestTurns, writeLogwork, writeRejection, type LogworkWrite } from './logwork.js';

type ConfirmAction = Extract<ActionData, { verb: 'confirmDraft' | 'confirmDrafts' }>;

const DRAFT_GONE = 'This draft no longer exists.';

/** Lượt thêm dòng mà bản nháp `d` sẽ thành khi xác nhận. */
const addOf = (d: LogworkDraft): LogworkWrite => ({
  verb: 'addLogwork',
  workDate: d.workDate,
  category: d.category,
  content: d.content,
  links: d.links,
});

/** Tên bản nháp trong lời báo: hạng mục và đầu nội dung. */
const nameOf = (d: LogworkDraft) => `${d.category} — "${d.content.length > 60 ? `${d.content.slice(0, 59)}…` : d.content}"`;

/**
 * Chủ xác nhận bản nháp logwork của chính mình ngày `a.workDate` (ADR 0011): một bản nháp (`confirmDraft`) hoặc mọi bản
 * nháp của ngày đó (`confirmDrafts`). Kiểm lại mọi luật ghi của site với một giờ chung; một bản nháp phạm luật thì không
 * xác nhận bản nào, lời báo nêu từng bản nháp cần sửa. Không phạm thì lần lượt theo thứ tự tạo, gỡ bản nháp và ghi dòng
 * qua `writeLogwork` như thêm dòng trên site lúc đó: giờ nhập là lúc xác nhận, nơi thêm là `mcp` với token và
 * `requestId` của bản nháp (chỉ để lần vết; agent gọi lại `requestId` đó thì nhận dòng này). Chỉ đọc, gỡ bản nháp của
 * `actor`, nên không ai xác nhận hộ được.
 */
export async function confirmDrafts(
  deps: BotDeps & { logworkDrafts: LogworkDraftRepo },
  actor: Employee,
  a: ConfirmAction,
): Promise<{ ok: false; message: string } | { ok: true }> {
  const pid = actor.personnelId;
  const ofDay = await deps.logworkDrafts.listRange(pid, a.workDate, a.workDate);
  const chosen = a.verb === 'confirmDraft' ? ofDay.filter((d) => d.draftId === a.draftId) : ofDay;
  if (a.verb === 'confirmDraft' && chosen.length === 0) return { ok: false, message: DRAFT_GONE };

  const now = deps.clock.now();
  const rejected: string[] = [];
  for (const d of chosen) {
    const rejection = await writeRejection(deps, actor, addOf(d), now);
    if (rejection !== null) rejected.push(a.verb === 'confirmDraft' ? rejection : `${nameOf(d)}: ${rejection}`);
  }
  if (a.verb === 'confirmDraft' && rejected.length > 0) return { ok: false, message: rejected[0]! };
  if (rejected.length > 0) {
    return { ok: false, message: `No drafts were confirmed. Fix these drafts first:\n${rejected.join('\n')}` };
  }

  for (const d of chosen) {
    // Cùng hàng đợi với lượt agent gọi lại `requestId` này: lượt đó thấy hoặc bản nháp, hoặc dòng đã xác nhận.
    const written = await requestTurns.run(`${pid}:${d.requestId}`, async () => {
      const taken = await deps.logworkDrafts.remove({ draftId: d.draftId, personnelId: pid });
      // Lượt khác vừa bỏ hay xác nhận bản nháp này.
      if (taken === null) return null;
      const { draftId, ...draft } = taken;
      const origin = { source: 'mcp', tokenId: taken.tokenId, requestId: taken.requestId } as const;
      let result;
      try {
        result = await writeLogwork(deps, actor, addOf(taken), origin, now);
      } catch (e) {
        // Lỗi trước khi dòng được ghi (nơi lưu lỗi): trả bản nháp lại, không để mất việc của chủ.
        if ((await deps.logworkEntries.findByRequestId(pid, taken.requestId)) === null) await deps.logworkDrafts.add(draft);
        throw e;
      }
      if (!result.ok) {
        // Luật đổi giữa lúc kiểm và lúc ghi: trả bản nháp lại cho chủ.
        await deps.logworkDrafts.add(draft);
        return result;
      }
      deps.logger.info('Xác nhận bản nháp logwork', { personnelId: pid, draftId, lineId: result.line!.lineId });
      return result;
    });
    if (written === null && a.verb === 'confirmDraft') return { ok: false, message: DRAFT_GONE };
    if (written !== null && !written.ok) return written;
  }
  return { ok: true };
}

/** Lượt xác nhận bản nháp từ trang Logwork: xác nhận qua `confirmDrafts`, trả màn Check-out chiều của ngày đó như lượt ghi dòng. */
export async function handleConfirmDrafts(
  deps: BotDeps & { logworkDrafts: LogworkDraftRepo },
  actor: Employee,
  a: ConfirmAction,
): Promise<ActionResult> {
  const now = deps.clock.now();
  const result = await confirmDrafts(deps, actor, a);
  if (!result.ok) return notice(result.message);
  const intent = { kind: 'CHECK_OUT', workDate: a.workDate, shift: 'Chiều' } as const;
  return viewResult(await viewOfIntent(deps, actor.personnelId, intent, now));
}
