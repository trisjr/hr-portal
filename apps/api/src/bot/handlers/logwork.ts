import { monthClosesAt, monthOf } from '../../jobs/schedule.js';
import { loadCalendar, type WorkCalendar } from '../../shared/calendar.js';
import { KeyedQueue } from '../../shared/keyed-queue.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { mayLogwork, type Employee } from '../../shared/model/employee.js';
import { activeCategoryNames, isLogworkLink, SITE_ORIGIN } from '../../shared/model/logwork.js';
import { isOpenRequest, requestIdOf, type RequestStatus } from '../../shared/model/request.js';
import type { AttendanceRules } from '../../shared/ports/attendance-rules.js';
import type { LogworkDraft, LogworkEntry, LogworkEntryOrigin } from '../../shared/model/logwork.js';
import type { LogworkLine } from '../../shared/ports/logwork.js';
import { formatTime } from '../../shared/format.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { alertAdmin, writeDay } from '../day-write.js';
import { notice, type BotDeps, type DraftDeps } from '../deps.js';
import { emptyRecord } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';
import { viewOfIntent } from '../views.js';
import { appendStatusLog, groupCardIntent, updateGroupCard } from './approval.js';

/** Giờ của dòng logwork ngày `workDate`: `HH:MM`, hoặc `DD/MM HH:MM` khi dòng được thêm vào ngày khác (ghi bù). */
export function logworkStamp(workDate: LocalDate, addedAt: Date): string {
  const added = localDateOf(addedAt);
  return added === workDate ? formatTime(addedAt) : `${added.slice(8, 10)}/${added.slice(5, 7)} ${formatTime(addedAt)}`;
}

/** Nội dung cột `ClickUpTasks` của ngày `workDate`: mỗi dòng `[giờ] Hạng mục — Nội dung`, mỗi link một dòng thụt vào. */
export function formatLogworkLines(workDate: LocalDate, lines: LogworkLine[]): string {
  return lines
    .flatMap((l) => [`[${logworkStamp(workDate, l.addedAt)}] ${l.category} — ${l.content}`, ...l.links.map((u) => `  ${u}`)])
    .join('\n');
}

type LogworkWriteAction = Extract<ActionData, { verb: 'addLogwork' | 'editLogwork' | 'deleteLogwork' }>;
type WithoutPersonnel<T> = T extends unknown ? Omit<T, 'personnelId'> : never;

/**
 * Một lượt thêm, sửa, xóa dòng logwork của chính người ghi: không mang PersonnelID, người ghi luôn là `actor` của
 * `writeLogwork`. `content` chưa cắt khoảng trắng; `links` đã tách sẵn, mỗi phần tử một link.
 */
export type LogworkWrite = WithoutPersonnel<LogworkWriteAction>;

/** Kết quả `writeLogwork`: lời báo khi bị từ chối, hoặc dòng vừa thêm, sửa (không có khi xóa) và các dòng của ngày đó. */
export type LogworkWriteResult =
  | { ok: false; message: string }
  | { ok: true; line?: LogworkEntry; lines: LogworkEntry[] };

/** Nội dung dòng logwork sau khi cắt khoảng trắng phải dài 1–500 ký tự. Lời báo nêu rõ khoảng cho phép. */
const LINE_CONTENT_MAX = 500;
const INVALID_CONTENT = `Content must be 1 to ${LINE_CONTENT_MAX} characters.`;

/** Chi tiết dòng logwork sau khi cắt khoảng trắng dài tối đa 5.000 ký tự. Lời báo nêu rõ khoảng cho phép, như Nội dung. */
const LINE_DETAIL_MAX = 5000;
const INVALID_DETAIL = `Details must be 0 to ${LINE_DETAIL_MAX} characters.`;

/**
 * Chi tiết dòng logwork lưu từ ô nhập `raw`: cắt khoảng trắng hai đầu, giữ xuống dòng; rỗng thì `null` (không có Chi
 * tiết), `undefined` cũng là không có Chi tiết. Chữ thuần, không đổi gì khác.
 */
export function normalizeLogworkDetail(raw: string | undefined): string | null {
  const detail = raw?.trim() ?? '';
  return detail === '' ? null : detail;
}

/**
 * Lời báo khi Chi tiết `raw` dài quá 5.000 ký tự sau khi cắt khoảng trắng; `null` khi được, kể cả khi không có Chi tiết
 * (`undefined`). Site và MCP dùng chung.
 */
export function logworkDetailRejection(raw: string | undefined): string | null {
  return (raw?.trim().length ?? 0) > LINE_DETAIL_MAX ? INVALID_DETAIL : null;
}

const REQUEST_ID_REUSED = 'This requestId was already used for a different line. Send a new requestId to add a new line.';

/** Vì sao một ngày không phải ngày nhập logwork của người đó (`logworkDayBlock`). */
export type LogworkDayBlock = 'future' | 'notWorkingDay';

const DAY_BLOCKED: Record<LogworkDayBlock, string> = {
  future: 'You cannot log work for a future day.',
  notWorkingDay: 'This is not a working day for you.',
};

/**
 * Ngày nhập logwork trên site (ADR 0003, ADR 0013, #59): người đó `Active`, ngày không sau hôm nay, từ `GoLiveDate` và
 * `StartDate`, chưa quá `EndDate`, là ngày làm việc. Không đòi `AttendanceRequired`: lịch chấm công (`isScheduled`)
 * không dùng ở đây. Trang Logwork liệt kê đúng các ngày này; lượt ghi còn cần tháng chưa chốt. `null`: ngày nhập được.
 */
export function logworkDayBlock(
  employee: Employee,
  workDate: LocalDate,
  c: {
    today: LocalDate;
    /** Lịch phủ `workDate`. */
    calendar: WorkCalendar;
    config: Pick<BotDeps['config'], 'goLiveDate'>;
    rules: Pick<AttendanceRules, 'isWorkingDay'>;
  },
): LogworkDayBlock | null {
  if (workDate > c.today) return 'future';
  const inTenure =
    employee.active &&
    workDate >= c.config.goLiveDate &&
    workDate >= employee.startDate &&
    (employee.endDate === null || workDate <= employee.endDate);
  if (!inTenure || !c.rules.isWorkingDay(workDate, c.calendar)) {
    return 'notWorkingDay';
  }
  return null;
}

/**
 * Lượt đọc dòng logwork rồi ghi `LogworkStatus` của một bản ghi, lần lượt theo RecordID. Ghi dòng xong mới xếp lượt
 * tính lại, nên lượt sau cùng thấy mọi dòng đã ghi trước nó. Check-out chiều đọc và ghi trong cùng hàng đợi này.
 */
export const logworkTurns = new KeyedQueue();

/**
 * Lượt thêm dòng qua MCP có `requestId`, lần lượt theo người và `requestId`: hai lượt gọi lại chạy đồng thời thì lượt sau
 * thấy dòng lượt trước vừa thêm, không đụng unique index `(personnel_id, request_id)`.
 */
export const requestTurns = new KeyedQueue();

/**
 * Ghi một dòng của `actor`, nội dung đã cắt khoảng trắng, dòng thêm mới mang nơi thêm `origin`. Trả id dòng đã ghi kèm
 * dòng vừa thêm, sửa (`null` khi đã xóa); `null` khi sửa, xóa dòng mà người đó không có vào ngày đó.
 */
async function writeEntry(
  deps: BotDeps,
  actor: Employee,
  a: LogworkWrite,
  now: Date,
  origin: LogworkEntryOrigin,
): Promise<{ lineId: string; line: LogworkEntry | null } | null> {
  const key = { personnelId: actor.personnelId, workDate: a.workDate };
  switch (a.verb) {
    case 'addLogwork': {
      const line = await deps.logworkEntries.add(
        { ...key, addedAt: now, category: a.category, content: a.content.trim(), links: a.links, detail: normalizeLogworkDetail(a.detail) },
        origin,
      );
      return { lineId: line.lineId, line };
    }
    case 'editLogwork': {
      let detail: string | null;
      if (a.detail === undefined) {
        // Lượt sửa không có khóa `detail` (tab web cũ chưa biết Chi tiết): giữ Chi tiết đang lưu, không xóa. Đọc trong hàng
        // đợi `logworkTurns` (xem `writeLogwork`), nên lượt sửa khác cùng lúc không bị ghi đè bằng Chi tiết cũ.
        const current = (await deps.logworkEntries.listDay(actor.personnelId, a.workDate)).find((e) => e.lineId === a.lineId);
        if (current === undefined) return null;
        detail = current.detail;
      } else {
        detail = normalizeLogworkDetail(a.detail);
      }
      const line = await deps.logworkEntries.update(
        { ...key, lineId: a.lineId },
        { category: a.category, content: a.content.trim(), links: a.links, detail },
      );
      return line === null ? null : { lineId: line.lineId, line };
    }
    case 'deleteLogwork':
      return (await deps.logworkEntries.remove({ ...key, lineId: a.lineId })) ? { lineId: a.lineId, line: null } : null;
  }
}

/**
 * Hạng mục ghi được: hạng mục đang dùng (`LogworkCategoryRepo`), hoặc khi sửa thì hạng mục hiện tại của dòng đó dù đã
 * ngừng dùng hay đổi tên (#67). Xóa thì không kiểm tra.
 */
async function categoryAllowed(deps: BotDeps, actor: Employee, a: LogworkWrite): Promise<boolean> {
  if (a.verb === 'deleteLogwork') return true;
  const active = activeCategoryNames(await deps.logworkCategories.list());
  if (active.includes(a.category)) return true;
  if (a.verb !== 'editLogwork') return false;
  const current = (await deps.logworkEntries.listDay(actor.personnelId, a.workDate)).find((e) => e.lineId === a.lineId);
  // Dòng không còn thì để `writeEntry` báo dòng không còn, không báo sai hạng mục.
  return current === undefined || current.category === a.category;
}

/**
 * Giữ ngày thiếu logwork của người đó ngày `workDate` khớp với dòng logwork khi Admin chưa quyết (#61): việc còn mở xong
 * là "has logwork" khi ngày đó có dòng; xóa hết dòng thì việc đó mở lại để Admin quyết. Mỗi lần đổi có một dòng log và
 * thẻ trong Nhóm Admin cập nhật. Việc đã Accept, Reject thì giữ nguyên. Lỗi thì báo Admin, dòng logwork vẫn giữ.
 */
async function syncMissingLogwork(deps: BotDeps, person: Employee, workDate: LocalDate, hasLines: boolean, now: Date): Promise<void> {
  const requestId = requestIdOf('NO_LOGWORK', workDate, person.personnelId, null);
  const affected = (s: RequestStatus) => (hasLines ? isOpenRequest(s) : s === 'HAS_LOGWORK');
  try {
    const request = await deps.requests.get(requestId);
    if (request === null || !affected(request.status)) return;
    let previous = request.status;
    let changed = false;
    // Admin quyết cùng lúc thì quyết định thắng: chỉ đổi khi việc vẫn ở trạng thái đã đọc.
    const updated = await deps.requests.mutate(requestId, (current) => {
      if (!affected(current.status)) return current;
      previous = current.status;
      changed = true;
      return hasLines
        ? { ...current, status: 'HAS_LOGWORK', decidedBy: person.personnelId, decidedAt: now, version: current.version + 1 }
        : { ...current, status: 'OPEN', decidedBy: null, decidedAt: null, version: current.version + 1 };
    });
    if (!changed) return;
    await appendStatusLog(deps, {
      at: now,
      actor: person.personnelId,
      subject: person.personnelId,
      source: 'HAS_LOGWORK',
      recordId: requestId,
      field: 'Status',
      oldValue: previous,
      newValue: updated.status,
      reason: null,
    });
    const employees = await deps.employees.list();
    const outcome = { status: hasLines ? ('Has logwork' as const) : ('Reopened' as const), by: null, at: now };
    await updateGroupCard(deps, updated, groupCardIntent(updated, employees, outcome), outcome.status, now);
  } catch (e) {
    deps.logger.error('Không cập nhật được ngày thiếu logwork sau dòng logwork', { requestId, error: String(e) });
    await alertAdmin(
      deps,
      `LOGWORK-SYNC-${requestId}-${now.getTime()}`,
      `${person.fullName} changed logwork, but updating missing logwork item ${requestId} failed: ${String(e)}`,
      now,
    );
  }
}

type LogworkAdd = Extract<LogworkWrite, { verb: 'addLogwork' }>;

/**
 * Bản nháp đã có với `requestId` khớp lượt thêm `a`: cùng hạng mục, nội dung (đã cắt khoảng trắng), link và Chi tiết
 * (đã chuẩn hóa: không gửi, rỗng hay chỉ khoảng trắng đều là không có Chi tiết).
 */
const sameFields = (existing: Pick<LogworkEntry, 'category' | 'content' | 'links' | 'detail'>, a: LogworkAdd) =>
  existing.category === a.category &&
  existing.content === a.content.trim() &&
  existing.links.length === a.links.length &&
  existing.links.every((l, i) => l === a.links[i]) &&
  existing.detail === normalizeLogworkDetail(a.detail);

/** Dòng đã có với `requestId` khớp lượt thêm `a`: cùng ngày và cùng các trường như bản nháp. */
const sameAdd = (existing: LogworkEntry, a: LogworkAdd) => existing.workDate === a.workDate && sameFields(existing, a);

/**
 * Lời báo khi người đó không ghi logwork được vào ngày `workDate` lúc `now` (ADR 0003, #59): không phải logwork, ngày
 * không phải ngày nhập logwork, hay tháng đã chốt. `null` khi ghi được.
 */
export async function dayRejection(deps: BotDeps, actor: Employee, workDate: LocalDate, now: Date): Promise<string | null> {
  if (!mayLogwork(actor)) return 'Your account is no longer active.';
  const calendar = await loadCalendar(deps, workDate, workDate);
  const blocked = logworkDayBlock(actor, workDate, { today: localDateOf(now), calendar, config: deps.config, rules: deps.rules });
  if (blocked !== null) return DAY_BLOCKED[blocked];
  if (now >= monthClosesAt(monthOf(workDate))) return 'This month is closed. Logwork can no longer be changed.';
  return null;
}

/**
 * Lời báo khi hạng mục, nội dung, link của bản nháp phạm luật ghi của site; `null` khi được. Bản nháp không mang ngày
 * nên lúc tạo, sửa chỉ kiểm các trường này (ADR 0011); xác nhận mới kiểm mọi luật cho ngày xác nhận.
 */
export async function draftRejection(
  deps: BotDeps,
  f: Pick<LogworkEntry, 'category' | 'content' | 'links'> & { detail?: string },
): Promise<string | null> {
  const length = f.content.trim().length;
  if (length < 1 || length > LINE_CONTENT_MAX) return INVALID_CONTENT;
  const detailError = logworkDetailRejection(f.detail);
  if (detailError !== null) return detailError;
  if (!f.links.every(isLogworkLink)) return 'Links must start with http:// or https://.';
  if (!activeCategoryNames(await deps.logworkCategories.list()).includes(f.category)) return 'Choose a category from the list.';
  return null;
}

/**
 * Lời báo khi lượt ghi `a` của `actor` lúc `now` phạm một luật ghi logwork của site (ADR 0003, #59, #67); `null` khi
 * ghi được. Dòng logwork và bản nháp logwork (ADR 0011) cùng chịu các luật này, cùng thứ tự kiểm.
 */
export async function writeRejection(deps: BotDeps, actor: Employee, a: LogworkWrite, now: Date): Promise<string | null> {
  if (a.verb !== 'deleteLogwork') {
    const length = a.content.trim().length;
    if (length < 1 || length > LINE_CONTENT_MAX) return INVALID_CONTENT;
    const detailError = logworkDetailRejection(a.detail);
    if (detailError !== null) return detailError;
  }
  const day = await dayRejection(deps, actor, a.workDate, now);
  if (day !== null) return day;
  if (a.verb !== 'deleteLogwork' && !a.links.every(isLogworkLink)) return 'Links must start with http:// or https://.';
  if (!(await categoryAllowed(deps, actor, a))) return 'Choose a category from the list.';
  return null;
}

/**
 * Lần vết một lượt agent tạo, sửa, bỏ bản nháp qua MCP thành công, như dòng ghi qua MCP: không bao giờ ghi token hay hash
 * của token.
 */
export function logDraftWrite(
  deps: Pick<BotDeps, 'logger'>,
  e: { personnelId: string; draftId: string; verb: 'addLogwork' | 'editDraft' | 'discardDraft'; tokenId: string },
): void {
  deps.logger.info('Ghi bản nháp logwork qua MCP', { personnelId: e.personnelId, draftId: e.draftId, verb: e.verb, tokenId: e.tokenId });
}

/** Kết quả lượt thêm dòng của agent (`addFromAgent`): lời báo khi bị từ chối, dòng logwork đã ghi, hoặc bản nháp. */
export type AgentAddResult =
  | { ok: false; message: string }
  | { ok: true; kind: 'recorded'; line: LogworkEntry; lines: LogworkEntry[] }
  | { ok: true; kind: 'draft'; draft: LogworkDraft };

/**
 * Lượt thêm dòng do agent AI của chính `actor` gửi qua MCP bằng token `tokenId` (ADR 0010, ADR 0011), lần lượt theo
 * người và `requestId`. `requestId` đã có dòng hay bản nháp thì trả đúng cái đó (dòng trước, để bản nháp đã xác nhận trả
 * dòng của nó) khi cùng nội dung, khác thì từ chối; không ghi gì, kể cả khi tháng đã chốt hay ca đã đổi từ đó. Còn lại:
 * `actor` đang trong ca lúc gọi thì ghi dòng logwork qua `writeLogwork`; không thì bỏ qua `a.workDate`, chỉ kiểm hạng
 * mục, nội dung, link rồi lưu bản nháp không mang ngày. Agent không chọn được cách nào.
 */
export async function addFromAgent(
  deps: DraftDeps,
  actor: Employee,
  a: LogworkAdd,
  origin: { tokenId: string; requestId: string },
): Promise<AgentAddResult> {
  const { tokenId, requestId } = origin;
  return requestTurns.run(`${actor.personnelId}:${requestId}`, async () => {
    const pid = actor.personnelId;
    const line = await deps.logworkEntries.findByRequestId(pid, requestId);
    if (line !== null) {
      if (!sameAdd(line, a)) return { ok: false, message: REQUEST_ID_REUSED };
      return { ok: true, kind: 'recorded', line, lines: await deps.logworkEntries.listDay(pid, line.workDate) };
    }
    const existing = await deps.logworkDrafts.findByRequestId(pid, requestId);
    if (existing !== null) {
      return sameFields(existing, a) ? { ok: true, kind: 'draft', draft: existing } : { ok: false, message: REQUEST_ID_REUSED };
    }

    const now = deps.clock.now();
    const today = await deps.attendance.get(recordIdOf(localDateOf(now), pid));
    if (deps.rules.isOnShift(today, now, deps.config.shifts)) {
      const written = await writeLogwork(deps, actor, a, { source: 'mcp', tokenId, requestId }, now);
      return written.ok ? { ok: true, kind: 'recorded', line: written.line!, lines: written.lines } : written;
    }
    const rejection = await draftRejection(deps, a);
    if (rejection !== null) return { ok: false, message: rejection };
    const draft = await deps.logworkDrafts.add({
      personnelId: pid,
      createdAt: now,
      category: a.category,
      content: a.content.trim(),
      links: a.links,
      detail: normalizeLogworkDetail(a.detail),
      tokenId,
      requestId,
    });
    logDraftWrite(deps, { personnelId: pid, draftId: draft.draftId, verb: a.verb, tokenId });
    return { ok: true, kind: 'draft', draft };
  });
}

/**
 * Lõi ghi logwork (#161): thêm, sửa, xóa dòng logwork của chính `actor` vào một ngày nhập logwork (`logworkDayBlock`)
 * trong tháng chưa chốt (ADR 0003, #59), rồi cập nhật ngày thiếu logwork và tính lại `LogworkStatus`, `ClickUpTasks` của
 * ngày đó qua `writeDay`, trong hàng đợi theo RecordID. Trang site thêm, sửa, xóa dòng qua đây; qua MCP chỉ có thêm dòng
 * (ADR 0011): agent thêm lúc chủ đang trong ca (`addFromAgent`), hay chủ xác nhận bản nháp. Agent không sửa, xóa dòng
 * logwork. Mọi lượt cùng chịu mọi luật ghi; chỉ sửa, xóa được dòng của chính `actor`. Trả dòng vừa ghi và các dòng của
 * ngày sau lượt ghi.
 *
 * `origin`: dòng thêm qua MCP (ADR 0010, ADR 0011) mang id token cá nhân và `requestId` của lượt agent đã gửi
 * (`addFromAgent` hay bản nháp được xác nhận, đã xếp lượt và xét gọi lại). `now`: giờ của lượt ghi, mặc định giờ của
 * `Clock`; xác nhận cả ngày bản nháp truyền một giờ chung cho mọi dòng.
 */
export async function writeLogwork(
  deps: BotDeps,
  actor: Employee,
  a: LogworkWrite,
  origin: LogworkEntryOrigin = SITE_ORIGIN,
  now: Date = deps.clock.now(),
): Promise<LogworkWriteResult> {
  const rejection = await writeRejection(deps, actor, a, now);
  if (rejection !== null) return { ok: false, message: rejection };
  const recordId = recordIdOf(a.workDate, actor.personnelId);
  // Ghi dòng trong hàng đợi theo RecordID: lượt sửa đọc rồi ghi Chi tiết đang lưu không xen giữa lượt ghi khác cùng ngày.
  const written = await logworkTurns.run(recordId, () => writeEntry(deps, actor, a, now, origin));
  if (written === null) return { ok: false, message: 'This logwork line no longer exists.' };
  if (origin.source === 'mcp') {
    // Lần vết lượt ghi của agent (ADR 0010): không bao giờ ghi token hay hash của token.
    deps.logger.info('Ghi logwork qua MCP', {
      personnelId: actor.personnelId,
      lineId: written.lineId,
      verb: a.verb,
      tokenId: origin.tokenId,
    });
  }

  const lines = await logworkTurns.run(recordId, async () => {
    const daily = await deps.logwork.getDailyLogwork(actor, a.workDate);
    await syncMissingLogwork(deps, actor, a.workDate, daily.lines.length > 0, now);
    // Người không chấm công không có bản ghi chấm công (ADR 0013): logwork của họ không lên bảng công.
    if (actor.attendanceRequired) await writeDay(deps, {
      employee: actor,
      workDate: a.workDate,
      now,
      actor: actor.personnelId,
      reason: null,
      apply: (current, ctx) => ({
        record: {
          ...(current ?? emptyRecord(actor, a.workDate)),
          logworkStatus: deps.rules.logworkStatusOf({ employee: actor, daily, leaves: ctx.leaves, requests: ctx.requests }),
          clickUpTasks: daily.lines.length > 0 ? formatLogworkLines(a.workDate, daily.lines) : null,
        },
        changes: [],
      }),
    });
    return deps.logworkEntries.listDay(actor.personnelId, a.workDate);
  });
  return written.line === null ? { ok: true, lines } : { ok: true, line: written.line, lines };
}

/** Màn Check-out chiều của ngày `workDate` lúc `now`: màn trả về sau lượt ghi dòng logwork hay bản nháp từ site. */
export async function checkOutView(deps: BotDeps, personnelId: string, workDate: LocalDate, now: Date): Promise<ActionResult> {
  return viewResult(await viewOfIntent(deps, personnelId, { kind: 'CHECK_OUT', workDate, shift: 'AFTERNOON' }, now));
}

/** Lượt thêm, sửa, xóa dòng logwork từ màn Check-out chiều hay trang Logwork: ghi qua `writeLogwork`, trả màn Check-out chiều của ngày đó. */
export async function handleLogworkWrite(deps: BotDeps, actor: Employee, a: LogworkWriteAction): Promise<ActionResult> {
  const now = deps.clock.now();
  const result = await writeLogwork(deps, actor, a);
  if (!result.ok) return notice(result.message);
  return checkOutView(deps, actor.personnelId, a.workDate, now);
}
