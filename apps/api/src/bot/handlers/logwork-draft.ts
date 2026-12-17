import { KeyedQueue } from '../../shared/keyed-queue.js';
import type { Employee } from '../../shared/model/employee.js';
import type { LogworkDraft } from '../../shared/model/logwork.js';
import { localDateOf } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { notice, type DraftDeps } from '../deps.js';
import type { ActionResult } from '../view.js';
import { checkOutView, draftRejection, normalizeLogworkDetail } from './logwork.js';

/**
 * Lượt sửa một bản nháp logwork của chính người sửa: `content` chưa cắt khoảng trắng, `links` mỗi phần tử một link.
 * `detail` chưa cắt khoảng trắng; không có (tab web cũ, agent cũ) thì giữ Chi tiết đang lưu, `""` thì xóa.
 */
export interface DraftEdit {
  draftId: string;
  category: string;
  content: string;
  links: string[];
  detail?: string;
}

/** Kết quả sửa bản nháp: lời báo khi bị từ chối, hoặc bản nháp sau khi sửa. */
export type DraftWriteResult = { ok: false; message: string } | { ok: true; draft: LogworkDraft };

export const DRAFT_GONE = 'This draft no longer exists.';

/**
 * Lượt sửa, bỏ, xác nhận bản nháp, lần lượt theo người: bản nháp vừa bỏ không thành dòng, bản nháp vừa sửa thành dòng
 * với nội dung mới. Lượt xác nhận tất cả kiểm mọi bản nháp rồi ghi trong cùng một lượt.
 */
export const draftTurns = new KeyedQueue();

/** Bản nháp `draftId` của người `personnelId`; `undefined` khi người đó không có. */
export const findDraft = async (deps: DraftDeps, personnelId: string, draftId: string) =>
  (await deps.logworkDrafts.list(personnelId)).find((d) => d.draftId === draftId);

/**
 * Sửa hạng mục, nội dung, link, Chi tiết của bản nháp `a.draftId` của chính `actor` (ADR 0011). Bản nháp không mang ngày nên chỉ
 * kiểm hạng mục, nội dung, link, như lúc tạo; chỉ nhận hạng mục đang dùng: bản nháp mang hạng mục đã ngừng dùng phải đổi
 * hạng mục mới xác nhận được.
 */
export async function editDraft(deps: DraftDeps, actor: Employee, a: DraftEdit): Promise<DraftWriteResult> {
  const pid = actor.personnelId;
  return draftTurns.run(pid, async () => {
    const current = await findDraft(deps, pid, a.draftId);
    if (current === undefined) return { ok: false, message: DRAFT_GONE };
    const rejection = await draftRejection(deps, a);
    if (rejection !== null) return { ok: false, message: rejection };
    // Không có khóa `detail`: giữ Chi tiết đang lưu, không xóa.
    const detail = a.detail === undefined ? current.detail : normalizeLogworkDetail(a.detail);
    const updated = await deps.logworkDrafts.update(
      { draftId: a.draftId, personnelId: pid },
      { category: a.category, content: a.content.trim(), links: a.links, detail },
    );
    return updated === null ? { ok: false, message: DRAFT_GONE } : { ok: true, draft: updated };
  });
}

/**
 * Lượt sửa, bỏ bản nháp từ trang Logwork của chủ (router đã kiểm PersonnelID là của `actor`): trả màn Check-out chiều
 * của hôm nay như lượt ghi dòng logwork, hoặc lời báo khi bị từ chối.
 */
export async function handleDraftWrite(
  deps: DraftDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'editDraft' | 'discardDraft' }>,
): Promise<ActionResult> {
  const result = a.verb === 'editDraft' ? await editDraft(deps, actor, a) : await discardDraft(deps, actor, a);
  if (!result.ok) return notice(result.message);
  const now = deps.clock.now();
  return checkOutView(deps, actor.personnelId, localDateOf(now), now);
}

/** Bỏ bản nháp `a.draftId` của chính `actor`. Không xét luật ghi nào (ADR 0011). */
export async function discardDraft(
  deps: DraftDeps,
  actor: Employee,
  a: { draftId: string },
): Promise<{ ok: false; message: string } | { ok: true }> {
  const pid = actor.personnelId;
  return draftTurns.run(pid, async () => {
    const removed = await deps.logworkDrafts.remove({ draftId: a.draftId, personnelId: pid });
    return removed === null ? { ok: false, message: DRAFT_GONE } : { ok: true };
  });
}
