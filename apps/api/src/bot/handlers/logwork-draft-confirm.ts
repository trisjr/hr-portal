import { isFullDayLeave } from '../../jobs/recipients.js';
import type { Employee } from '../../shared/model/employee.js';
import type { LogworkDraft } from '../../shared/model/logwork.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { notice, type DraftDeps } from '../deps.js';
import type { ActionResult } from '../view.js';
import { checkOutView, dayRejection, requestTurns, writeLogwork, writeRejection, type LogworkWrite } from './logwork.js';
import { DRAFT_GONE, draftTurns, findDraft } from './logwork-draft.js';

type ConfirmAction = Extract<ActionData, { verb: 'confirmDraft' | 'confirmDrafts' }>;
type ConfirmResult = { ok: false; message: string } | { ok: true };

const ON_LEAVE = 'You are on leave all day today. Confirm drafts on a working day.';

/** Lượt thêm dòng mà bản nháp `d` sẽ thành khi xác nhận vào ngày `workDate`, mang theo Chi tiết của bản nháp. */
const addOf = (d: LogworkDraft, workDate: LocalDate): LogworkWrite => ({
  verb: 'addLogwork',
  workDate,
  category: d.category,
  content: d.content,
  links: d.links,
  ...(d.detail !== null ? { detail: d.detail } : {}),
});

/** Tên bản nháp trong lời báo: hạng mục và đầu nội dung. */
const nameOf = (d: LogworkDraft) => `${d.category} — "${d.content.length > 60 ? `${d.content.slice(0, 59)}…` : d.content}"`;

/**
 * Lời báo khi hôm nay (lúc `now`) `actor` không xác nhận được bản nháp nào (ADR 0011): luật ngày của site cho hôm nay
 * (không phải ngày làm việc, lễ), hay nghỉ phép cả ngày. Không tự dời dòng sang ngày khác: bản nháp chờ ngày làm việc.
 */
async function todayRejection(deps: DraftDeps, actor: Employee, now: Date): Promise<string | null> {
  const today = localDateOf(now);
  const day = await dayRejection(deps, actor, today, now);
  if (day !== null) return day;
  const [leaves, requests] = await Promise.all([deps.leaves.listInRange(today, today), deps.requests.listInRange(today, today)]);
  return isFullDayLeave(leaves, requests, actor.personnelId, today) ? ON_LEAVE : null;
}

/**
 * Xác nhận bản nháp `d` của `actor` lúc `now` thành dòng của hôm nay: ghi dòng trước, gỡ bản nháp sau, nên lỗi giữa
 * chừng không làm mất bản nháp. Dòng mang nơi thêm `mcp` với token và `requestId` của bản nháp; `requestId` đó đã có
 * dòng (lượt xác nhận trước dừng sau khi ghi) thì chỉ gỡ bản nháp, không ghi dòng thứ hai. Chạy trong hàng đợi
 * `requestId` của agent: lượt agent gọi lại thấy hoặc bản nháp, hoặc dòng đã xác nhận. `null`: bản nháp không còn.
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
      const written = await writeLogwork(deps, actor, addOf(draft, localDateOf(now)), origin, now);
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
 * Chủ xác nhận bản nháp `a.draftId` của chính mình (ADR 0011): bản nháp thành dòng của hôm nay như thêm dòng trên site
 * lúc xác nhận, chịu mọi luật ghi của site cho hôm nay; hôm nay nghỉ phép cả ngày cũng không xác nhận được. Phạm luật
 * thì bản nháp còn nguyên. Chỉ đọc, gỡ bản nháp của `actor`, nên không ai xác nhận hộ được.
 */
export async function confirmDraft(deps: DraftDeps, actor: Employee, a: { draftId: string }): Promise<ConfirmResult> {
  const pid = actor.personnelId;
  return draftTurns.run(pid, async () => {
    const draft = await findDraft(deps, pid, a.draftId);
    if (draft === undefined) return { ok: false, message: DRAFT_GONE };
    const now = deps.clock.now();
    const rejection = await todayRejection(deps, actor, now);
    if (rejection !== null) return { ok: false, message: rejection };
    return (await confirmOne(deps, actor, draft, now)) ?? { ok: false, message: DRAFT_GONE };
  });
}

/**
 * Chủ xác nhận mọi bản nháp của chính mình (ADR 0011), cả hoặc không. Hôm nay không xác nhận được thì báo một lời; một
 * bản nháp phạm luật thì không xác nhận bản nào, lời báo nêu từng bản nháp cần sửa. Không phạm thì xác nhận từng bản theo
 * thứ tự tạo, mọi dòng cùng giờ nhập là lúc xác nhận. Không có bản nháp thì không làm gì.
 */
export async function confirmDrafts(deps: DraftDeps, actor: Employee): Promise<ConfirmResult> {
  const pid = actor.personnelId;
  return draftTurns.run(pid, async () => {
    const drafts = await deps.logworkDrafts.list(pid);
    if (drafts.length === 0) return { ok: true };
    const now = deps.clock.now();
    const today = await todayRejection(deps, actor, now);
    if (today !== null) return { ok: false, message: today };
    const rejected: string[] = [];
    for (const d of drafts) {
      const rejection = await writeRejection(deps, actor, addOf(d, localDateOf(now)), now);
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

/** Lượt xác nhận bản nháp từ trang Logwork: trả màn Check-out chiều của hôm nay như lượt ghi dòng. */
export async function handleConfirmDrafts(deps: DraftDeps, actor: Employee, a: ConfirmAction): Promise<ActionResult> {
  const result = a.verb === 'confirmDraft' ? await confirmDraft(deps, actor, a) : await confirmDrafts(deps, actor);
  if (!result.ok) return notice(result.message);
  const now = deps.clock.now();
  return checkOutView(deps, actor.personnelId, localDateOf(now), now);
}
