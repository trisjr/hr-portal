import { KeyedQueue } from '../../shared/keyed-queue.js';
import type { Employee } from '../../shared/model/employee.js';
import type { LogworkDraft } from '../../shared/model/logwork.js';
import type { LogworkDraftRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { notice, type BotDeps } from '../deps.js';
import { viewResult, type ActionResult } from '../view.js';
import { viewOfIntent } from '../views.js';
import { requestTurns, writeLogwork, writeRejection, type LogworkWrite } from './logwork.js';

type ConfirmAction = Extract<ActionData, { verb: 'confirmDraft' | 'confirmDrafts' }>;
type DraftDeps = BotDeps & { logworkDrafts: LogworkDraftRepo };
type ConfirmResult = { ok: false; message: string } | { ok: true };

const DRAFT_GONE = 'This draft no longer exists.';

/**
 * Lượt xác nhận bản nháp, lần lượt theo người và ngày: lượt xác nhận cả ngày kiểm mọi bản nháp rồi ghi trong cùng một
 * lượt, lượt xác nhận khác của ngày đó chờ tới khi xong.
 */
const confirmTurns = new KeyedQueue();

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
 * Xác nhận bản nháp `d` của `actor` lúc `now`: ghi dòng trước, gỡ bản nháp sau, nên lỗi giữa chừng không làm mất
 * bản nháp. Dòng mang nơi thêm `mcp` với token và `requestId` của bản nháp; `requestId` đó đã có dòng (lượt xác nhận
 * trước dừng sau khi ghi) thì chỉ gỡ bản nháp, không ghi dòng thứ hai. Chạy trong hàng đợi `requestId` của agent: lượt
 * agent gọi lại thấy hoặc bản nháp, hoặc dòng đã xác nhận. `null`: bản nháp không còn (lượt khác vừa bỏ, xác nhận).
 */
async function confirmOne(deps: DraftDeps, actor: Employee, d: LogworkDraft, now: Date): Promise<ConfirmResult | null> {
  const pid = actor.personnelId;
  return requestTurns.run(`${pid}:${d.requestId}`, async () => {
    const draft = await deps.logworkDrafts.findByRequestId(pid, d.requestId);
    if (draft === null || draft.draftId !== d.draftId) return null;
    const key = { draftId: draft.draftId, personnelId: pid };
    const existing = await deps.logworkEntries.findByRequestId(pid, draft.requestId);
    if (existing === null) {
      const origin = { source: 'mcp', tokenId: draft.tokenId, requestId: draft.requestId } as const;
      const written = await writeLogwork(deps, actor, addOf(draft), origin, now);
      // Luật đổi từ lúc kiểm: bản nháp còn nguyên cho chủ sửa.
      if (!written.ok) return written;
      await deps.logworkDrafts.remove(key);
      deps.logger.info('Xác nhận bản nháp logwork', { personnelId: pid, draftId: draft.draftId, lineId: written.line!.lineId });
    } else {
      await deps.logworkDrafts.remove(key);
      deps.logger.info('Xác nhận bản nháp logwork', { personnelId: pid, draftId: draft.draftId, lineId: existing.lineId });
    }
    return { ok: true };
  });
}

/**
 * Chủ xác nhận bản nháp `a.draftId` ngày `a.workDate` của chính mình (ADR 0011): bản nháp thành dòng của ngày đó như
 * thêm dòng trên site lúc xác nhận, chịu mọi luật ghi của site; phạm luật thì bản nháp còn nguyên. Chỉ đọc, gỡ bản nháp
 * của `actor`, nên không ai xác nhận hộ được.
 */
export async function confirmDraft(deps: DraftDeps, actor: Employee, a: { workDate: LocalDate; draftId: string }): Promise<ConfirmResult> {
  const pid = actor.personnelId;
  return confirmTurns.run(`${pid}:${a.workDate}`, async () => {
    const draft = (await deps.logworkDrafts.listRange(pid, a.workDate, a.workDate)).find((d) => d.draftId === a.draftId);
    if (draft === undefined) return { ok: false, message: DRAFT_GONE };
    return (await confirmOne(deps, actor, draft, deps.clock.now())) ?? { ok: false, message: DRAFT_GONE };
  });
}

/**
 * Chủ xác nhận mọi bản nháp của chính mình ngày `a.workDate` (ADR 0011). Kiểm lại mọi luật ghi của site với một giờ
 * chung; một bản nháp phạm luật thì không xác nhận bản nào, lời báo nêu từng bản nháp cần sửa. Không phạm thì xác nhận
 * từng bản theo thứ tự tạo, mọi dòng cùng giờ nhập là lúc xác nhận.
 */
export async function confirmDrafts(deps: DraftDeps, actor: Employee, a: { workDate: LocalDate }): Promise<ConfirmResult> {
  const pid = actor.personnelId;
  return confirmTurns.run(`${pid}:${a.workDate}`, async () => {
    const drafts = await deps.logworkDrafts.listRange(pid, a.workDate, a.workDate);
    const now = deps.clock.now();
    const rejected: string[] = [];
    for (const d of drafts) {
      const rejection = await writeRejection(deps, actor, addOf(d), now);
      if (rejection !== null) rejected.push(`${nameOf(d)}: ${rejection}`);
    }
    if (rejected.length > 0) {
      return { ok: false, message: `No drafts were confirmed. Fix these drafts first:\n${rejected.join('\n')}` };
    }
    for (const d of drafts) {
      const done = await confirmOne(deps, actor, d, now);
      if (done !== null && !done.ok) return done;
    }
    return { ok: true };
  });
}

/** Lượt xác nhận bản nháp từ trang Logwork: trả màn Check-out chiều của ngày đó như lượt ghi dòng. */
export async function handleConfirmDrafts(deps: DraftDeps, actor: Employee, a: ConfirmAction): Promise<ActionResult> {
  const now = deps.clock.now();
  const result = a.verb === 'confirmDraft' ? await confirmDraft(deps, actor, a) : await confirmDrafts(deps, actor, a);
  if (!result.ok) return notice(result.message);
  const intent = { kind: 'CHECK_OUT', workDate: a.workDate, shift: 'Chiều' } as const;
  return viewResult(await viewOfIntent(deps, actor.personnelId, intent, now));
}
