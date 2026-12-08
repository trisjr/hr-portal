import { isScheduled } from '../../jobs/recipients.js';
import { monthClosesAt, monthOf } from '../../jobs/schedule.js';
import { KeyedQueue } from '../../shared/keyed-queue.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { logworkApplies, type Employee } from '../../shared/model/employee.js';
import { activeCategoryNames, isLogworkLink, SITE_ORIGIN } from '../../shared/model/logwork.js';
import { isOpenRequest, requestIdOf, type RequestStatus } from '../../shared/model/request.js';
import type { AttendanceRules } from '../../shared/ports/attendance-rules.js';
import type { LogworkEntry, LogworkEntryOrigin } from '../../shared/model/logwork.js';
import type { LogworkLine } from '../../shared/ports/logwork.js';
import { formatTime } from '../../shared/format.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { alertAdmin, writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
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

/** Nội dung dòng logwork sau khi cắt khoảng trắng phải dài 1–500 ký tự. Lời báo giống thẻ không hợp lệ, như site vẫn báo. */
const LINE_CONTENT_MAX = 500;
const INVALID_CONTENT = 'This card is invalid or no longer usable.';

const REQUEST_ID_REUSED = 'This requestId was already used for a different line. Send a new requestId to add a new line.';

/** Vì sao một ngày không phải ngày nhập logwork của người đó (`logworkDayBlock`). */
export type LogworkDayBlock = 'future' | 'notWorkingDay';

const DAY_BLOCKED: Record<LogworkDayBlock, string> = {
  future: 'You cannot log work for a future day.',
  notWorkingDay: 'This is not a working day for you.',
};

/**
 * Ngày người phải logwork nhập logwork trên site (ADR 0003, #59): không sau hôm nay, và là ngày làm việc
 * trong phạm vi chấm công của người đó (`isScheduled`). Trang Logwork liệt kê đúng các ngày này; lượt ghi còn cần tháng
 * chưa chốt. `null`: ngày nhập được.
 */
export function logworkDayBlock(
  employee: Employee,
  workDate: LocalDate,
  c: {
    today: LocalDate;
    /** Ngày lễ phủ `workDate`. */
    holidays: LocalDate[];
    config: Pick<BotDeps['config'], 'goLiveDate'>;
    rules: Pick<AttendanceRules, 'isWorkingDay'>;
  },
): LogworkDayBlock | null {
  if (workDate > c.today) return 'future';
  if (!isScheduled(employee, workDate, c.config.goLiveDate) || !c.rules.isWorkingDay(workDate, c.holidays)) {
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
const requestTurns = new KeyedQueue();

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
        { ...key, addedAt: now, category: a.category, content: a.content.trim(), links: a.links },
        origin,
      );
      return { lineId: line.lineId, line };
    }
    case 'editLogwork': {
      const line = await deps.logworkEntries.update(
        { ...key, lineId: a.lineId },
        { category: a.category, content: a.content.trim(), links: a.links },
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
  const affected = (s: RequestStatus) => (hasLines ? isOpenRequest(s) : s === 'Đã có logwork');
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
        ? { ...current, status: 'Đã có logwork', decidedBy: person.personnelId, decidedAt: now, version: current.version + 1 }
        : { ...current, status: 'Chờ duyệt', decidedBy: null, decidedAt: null, version: current.version + 1 };
    });
    if (!changed) return;
    await appendStatusLog(deps, {
      at: now,
      actor: person.personnelId,
      subject: person.personnelId,
      source: 'Có logwork',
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

/**
 * Lượt thêm dòng qua MCP gọi lại với `requestId` đã có dòng (#164): cùng ngày, hạng mục, nội dung (đã cắt khoảng trắng)
 * và link thì trả dòng cũ cùng các dòng của ngày đó, không ghi gì; khác thì từ chối. `null` khi `requestId` chưa có dòng.
 */
async function replayAdd(
  deps: BotDeps,
  actor: Employee,
  a: Extract<LogworkWrite, { verb: 'addLogwork' }>,
  requestId: string,
): Promise<LogworkWriteResult | null> {
  const existing = await deps.logworkEntries.findByRequestId(actor.personnelId, requestId);
  if (existing === null) return null;
  const same =
    existing.workDate === a.workDate &&
    existing.category === a.category &&
    existing.content === a.content.trim() &&
    existing.links.length === a.links.length &&
    existing.links.every((l, i) => l === a.links[i]);
  if (!same) return { ok: false, message: REQUEST_ID_REUSED };
  return { ok: true, line: existing, lines: await deps.logworkEntries.listDay(actor.personnelId, existing.workDate) };
}

/**
 * Lõi ghi logwork (#161): thêm, sửa, xóa dòng logwork của chính `actor` vào một ngày nhập logwork (`logworkDayBlock`)
 * trong tháng chưa chốt (ADR 0003, #59), rồi cập nhật ngày thiếu logwork và tính lại `LogworkStatus`, `ClickUpTasks` của
 * ngày đó qua `writeDay`, trong hàng đợi theo RecordID. Trang site và công cụ MCP cùng gọi để cùng chịu mọi luật ghi; chỉ
 * sửa, xóa được dòng của chính `actor`. Trả dòng vừa ghi và các dòng của ngày sau lượt ghi.
 *
 * `origin`: lượt ghi do agent AI của chính người đó gửi qua MCP (ADR 0010) mang id token cá nhân đã dùng và, khi thêm
 * dòng, `requestId` để gọi lại sau khi rớt kết nối không thêm dòng thứ hai.
 */
export async function writeLogwork(
  deps: BotDeps,
  actor: Employee,
  a: LogworkWrite,
  origin: LogworkEntryOrigin = SITE_ORIGIN,
): Promise<LogworkWriteResult> {
  const { requestId } = origin;
  if (a.verb === 'addLogwork' && requestId !== null) {
    return requestTurns.run(`${actor.personnelId}:${requestId}`, () => writeOnce(deps, actor, a, origin));
  }
  return writeOnce(deps, actor, a, origin);
}

/** Thân của `writeLogwork`, chạy sau khi đã xếp lượt theo `requestId` khi cần. */
async function writeOnce(deps: BotDeps, actor: Employee, a: LogworkWrite, origin: LogworkEntryOrigin): Promise<LogworkWriteResult> {
  const reject = (message: string): LogworkWriteResult => ({ ok: false, message });
  const now = deps.clock.now();
  // Gọi lại sau khi rớt kết nối trả đúng kết quả cũ, kể cả khi tháng đã chốt từ đó.
  if (a.verb === 'addLogwork' && origin.requestId !== null) {
    const replay = await replayAdd(deps, actor, a, origin.requestId);
    if (replay !== null) return replay;
  }
  if (a.verb !== 'deleteLogwork') {
    const length = a.content.trim().length;
    if (length < 1 || length > LINE_CONTENT_MAX) return reject(INVALID_CONTENT);
  }
  if (!logworkApplies(actor)) return reject('You do not need to log work.');
  const holidays = (await deps.holidays.listInRange(a.workDate, a.workDate)).map((h) => h.date);
  const blocked = logworkDayBlock(actor, a.workDate, { today: localDateOf(now), holidays, config: deps.config, rules: deps.rules });
  if (blocked !== null) return reject(DAY_BLOCKED[blocked]);
  if (now >= monthClosesAt(monthOf(a.workDate))) return reject('This month is closed. Logwork can no longer be changed.');
  if (a.verb !== 'deleteLogwork' && !a.links.every(isLogworkLink)) {
    return reject('Links must start with http:// or https://.');
  }
  if (!(await categoryAllowed(deps, actor, a))) return reject('Choose a category from the list.');
  const written = await writeEntry(deps, actor, a, now, origin);
  if (written === null) return reject('This logwork line no longer exists.');
  if (origin.source === 'mcp') {
    // Lần vết lượt ghi của agent (ADR 0010): không bao giờ ghi token hay hash của token.
    deps.logger.info('Ghi logwork qua MCP', {
      personnelId: actor.personnelId,
      lineId: written.lineId,
      verb: a.verb,
      tokenId: origin.tokenId,
    });
  }

  const lines = await logworkTurns.run(recordIdOf(a.workDate, actor.personnelId), async () => {
    const daily = await deps.logwork.getDailyLogwork(actor, a.workDate);
    await syncMissingLogwork(deps, actor, a.workDate, daily.lines.length > 0, now);
    await writeDay(deps, {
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

/** Lượt thêm, sửa, xóa dòng logwork từ màn Check-out chiều hay trang Logwork: ghi qua `writeLogwork`, trả màn Check-out chiều của ngày đó. */
export async function handleLogworkWrite(deps: BotDeps, actor: Employee, a: LogworkWriteAction): Promise<ActionResult> {
  const now = deps.clock.now();
  const result = await writeLogwork(deps, actor, a);
  if (!result.ok) return notice(result.message);
  const intent = { kind: 'CHECK_OUT', workDate: a.workDate, shift: 'Chiều' } as const;
  return viewResult(await viewOfIntent(deps, actor.personnelId, intent, now));
}
