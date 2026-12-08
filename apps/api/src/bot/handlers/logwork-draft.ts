import type { Employee } from '../../shared/model/employee.js';
import type { LogworkDraft } from '../../shared/model/logwork.js';
import type { LogworkDraftRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { notice, type BotDeps } from '../deps.js';
import { viewResult, type ActionResult } from '../view.js';
import { viewOfIntent } from '../views.js';
import { writeRejection } from './logwork.js';

type DraftDeps = BotDeps & { logworkDrafts: LogworkDraftRepo };

/** Lượt sửa một bản nháp logwork của chính người sửa: `content` chưa cắt khoảng trắng, `links` mỗi phần tử một link. */
export interface DraftEdit {
  workDate: LocalDate;
  draftId: string;
  category: string;
  content: string;
  links: string[];
}

/** Kết quả sửa bản nháp: lời báo khi bị từ chối, hoặc bản nháp sau khi sửa. */
export type DraftWriteResult = { ok: false; message: string } | { ok: true; draft: LogworkDraft };

const DRAFT_GONE = 'This draft no longer exists.';

/**
 * Sửa hạng mục, nội dung, link của bản nháp `a.draftId` ngày `a.workDate` của chính `actor` (ADR 0011). Chịu lại mọi
 * luật ghi của dòng logwork trên ngày của bản nháp, và chỉ nhận hạng mục đang dùng: bản nháp mang hạng mục đã ngừng dùng
 * phải đổi hạng mục mới xác nhận được.
 */
export async function editDraft(deps: DraftDeps, actor: Employee, a: DraftEdit): Promise<DraftWriteResult> {
  const pid = actor.personnelId;
  const draft = (await deps.logworkDrafts.listRange(pid, a.workDate, a.workDate)).find((d) => d.draftId === a.draftId);
  if (draft === undefined) return { ok: false, message: DRAFT_GONE };
  const write = { verb: 'addLogwork', workDate: draft.workDate, category: a.category, content: a.content, links: a.links } as const;
  const rejection = await writeRejection(deps, actor, write, deps.clock.now());
  if (rejection !== null) return { ok: false, message: rejection };
  const updated = await deps.logworkDrafts.update(
    { draftId: a.draftId, personnelId: pid },
    { category: a.category, content: a.content.trim(), links: a.links },
  );
  return updated === null ? { ok: false, message: DRAFT_GONE } : { ok: true, draft: updated };
}

/**
 * Lượt sửa, bỏ bản nháp từ trang Logwork của chủ (router đã kiểm PersonnelID là của `actor`): trả màn Check-out chiều
 * của ngày đó như lượt ghi dòng logwork, hoặc lời báo khi bị từ chối.
 */
export async function handleDraftWrite(
  deps: DraftDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'editDraft' | 'discardDraft' }>,
): Promise<ActionResult> {
  const result = a.verb === 'editDraft' ? await editDraft(deps, actor, a) : await discardDraft(deps, actor, a);
  if (!result.ok) return notice(result.message);
  const intent = { kind: 'CHECK_OUT', workDate: a.workDate, shift: 'Chiều' } as const;
  return viewResult(await viewOfIntent(deps, actor.personnelId, intent, deps.clock.now()));
}

/**
 * Bỏ bản nháp `a.draftId` ngày `a.workDate` của chính `actor`; như khi sửa, ngày phải là ngày của bản nháp. Không xét
 * luật ghi nào: tháng đã chốt vẫn bỏ được (ADR 0011).
 */
export async function discardDraft(
  deps: DraftDeps,
  actor: Employee,
  a: { workDate: LocalDate; draftId: string },
): Promise<{ ok: false; message: string } | { ok: true }> {
  const pid = actor.personnelId;
  const draft = (await deps.logworkDrafts.listRange(pid, a.workDate, a.workDate)).find((d) => d.draftId === a.draftId);
  if (draft === undefined) return { ok: false, message: DRAFT_GONE };
  const removed = await deps.logworkDrafts.remove({ draftId: a.draftId, personnelId: pid });
  return removed === null ? { ok: false, message: DRAFT_GONE } : { ok: true };
}
