import type { LogworkMonthDto } from '@hr-portal/contract';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { logworkMonth, parseMonth } from '../api/logwork.js';
import { logworkDraftDto, logworkEntryDto } from '../api/serialize.js';
import { addFromAgent, writeLogwork, type LogworkWriteResult } from '../bot/handlers/logwork.js';
import { firstDayOf, lastDayOf, monthClosesAt, monthOf, previousMonthOf } from '../jobs/schedule.js';
import type { Employee } from '../shared/model/employee.js';
import { activeCategoryNames, type LogworkDraft, type LogworkEntryOrigin } from '../shared/model/logwork.js';
import { localDateOf, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { TOOL_CALLS_PER_MINUTE, type ToolKind, type ToolRateLimiter } from './rate-limit.js';

/** Người gọi `/mcp`: chủ token, lấy từ token chứ không từ input của tool. */
export interface McpCaller {
  tokenId: string;
  actor: Employee;
}

const BAD_MONTH = 'month must be in YYYY-MM format, e.g. 2026-12.';
const BAD_DATE = 'workDate must be a date in YYYY-MM-DD format, e.g. 2026-12-07.';
const EMPTY_REQUEST_ID = 'requestId must not be empty. Send a new unique id, e.g. a UUID, for each new line.';
const rateLimited = (kind: ToolKind) =>
  `Too many ${kind} calls: at most ${TOOL_CALLS_PER_MINUTE[kind]} per minute for this token. Stop and try again in a minute.`;

const WRITE_NOTE =
  "A line's time is when it was added and cannot be edited; a line added for an earlier day shows its entry date.";

/** Luật bản nháp (ADR 0011), nói cho agent trong mô tả tool và `rules`. */
const SHIFT_RULE =
  'A new line goes into Logwork only while the person is on shift at the moment you call: a shift has an In punch, no Out punch, and its Out window is still open. At any other time it is saved as a draft instead: a draft is not Logwork until the person confirms it on the Logwork page. You cannot confirm drafts or choose which of the two happens.';

const RULES = [
  'You read and write the Logwork of the token owner only.',
  'A line is one finished piece of work on a work day: a category from the active list, content of 1 to 500 characters, and optional http or https links.',
  'Lines can be added only for scheduled working days up to today, in a month that is not closed.',
  WRITE_NOTE,
  SHIFT_RULE,
].join(' ');

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;

const monthStatus = z.object({ month: z.string(), closesAt: z.string(), closed: z.boolean() });
const entry = z.object({
  lineId: z.string(),
  addedAt: z.string(),
  category: z.string(),
  content: z.string(),
  links: z.array(z.string()),
});

const dayLines = z.array(entry);
const writtenLine = z.object({ line: entry.extend({ workDate: z.string() }), lines: dayLines });
/** Bản nháp logwork trong kết quả tool đọc, có cờ `draft` để agent không lẫn với dòng logwork. */
const draftEntry = z.object({
  draft: z.literal(true),
  draftId: z.string(),
  createdAt: z.string(),
  category: z.string(),
  content: z.string(),
  links: z.array(z.string()),
});
const draftOf = (d: LogworkDraft) => ({ draft: true as const, ...logworkDraftDto(d) });

/** Ngày `YYYY-MM-DD` có thật; sai thì `null`. */
function localDate(s: string): LocalDate | null {
  try {
    return parseLocalDate(s);
  } catch {
    return null;
  }
}

const json = <T extends Record<string, unknown>>(output: T) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(output) }],
  structuredContent: output,
});
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true });

/** Đuôi của tool thêm, sửa dòng: lời báo khi bị từ chối, hoặc dòng vừa ghi kèm `workDate` và các dòng của ngày đó. */
function writtenLineResult(result: LogworkWriteResult) {
  if (!result.ok) return failure(result.message);
  const line = result.line!;
  return json({ line: { ...logworkEntryDto(line), workDate: line.workDate }, lines: result.lines.map(logworkEntryDto) });
}

/** Đăng ký tool logwork cho `caller`. Mỗi lượt gọi tool trừ vào hạn mức theo loại của token trước khi chạy. */
export function registerLogworkTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  const allowed = (kind: ToolKind) => limiter.take(caller.tokenId, kind);
  const { actor } = caller;
  /** Nơi ghi của lượt sửa, xóa qua token này; lượt thêm qua `addFromAgent` mang `requestId` riêng. */
  const viaMcp: LogworkEntryOrigin = { source: 'mcp', tokenId: caller.tokenId, requestId: null };
  /** Đầu mỗi tool ghi: trừ một lượt ghi rồi đọc `workDate`. Trả ngày đã đọc, hoặc lỗi để trả agent. */
  const startWrite = (workDate: string): LocalDate | ReturnType<typeof failure> => {
    if (!allowed('write')) return failure(rateLimited('write'));
    return localDate(workDate) ?? failure(BAD_DATE);
  };

  server.registerTool(
    'get_logwork_context',
    {
      title: 'Get Logwork context',
      description:
        "Who you act for, today in Asia/Ho_Chi_Minh, the active Logwork categories in Admin order, the close time of this month and last month, and the person's drafts of those two months (flagged draft: not Logwork until the person confirms them on the Logwork page). Call this before writing Logwork.",
      outputSchema: z.object({
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        today: z.string(),
        categories: z.array(z.string()),
        months: z.array(monthStatus),
        drafts: z.array(draftEntry.extend({ workDate: z.string() })),
        rules: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const today = localDateOf(now);
      const thisMonth = monthOf(today);
      const months = [thisMonth, previousMonthOf(today)].map((m) => {
        const closesAt = monthClosesAt(m);
        return { month: firstDayOf(m).slice(0, 7), closesAt: closesAt.toISOString(), closed: now >= closesAt };
      });
      const drafts = await deps.logworkDrafts.listRange(actor.personnelId, firstDayOf(previousMonthOf(today)), lastDayOf(thisMonth));
      return json({
        person: { personnelId: actor.personnelId, fullName: actor.fullName },
        required: actor.logworkRequired,
        today,
        categories: activeCategoryNames(await deps.logworkCategories.list()),
        months,
        drafts: drafts.map((d) => ({ ...draftOf(d), workDate: d.workDate })),
        rules: RULES,
      });
    },
  );

  server.registerTool(
    'list_logwork_days',
    {
      title: 'List Logwork days',
      description:
        "The days of a month that need Logwork, up to today, newest first, with their lines and the person's drafts (flagged draft: not Logwork until the person confirms them on the Logwork page). A day is flagged empty when it has no line and is not a full-day leave; drafts do not count. Same data as the person's Logwork page.",
      inputSchema: z.object({
        month: z.string().optional().describe('Month as YYYY-MM. Defaults to the current month in Asia/Ho_Chi_Minh.'),
      }),
      outputSchema: z.object({
        month: z.string(),
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        closesAt: z.string(),
        closed: z.boolean(),
        categories: z.array(z.string()),
        days: z.array(
          z.object({ date: z.string(), onLeave: z.boolean(), empty: z.boolean(), entries: z.array(entry), drafts: z.array(draftEntry) }),
        ),
      }),
      annotations: READ_ONLY,
    },
    async ({ month }) => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const ref = month === undefined ? monthOf(localDateOf(now)) : parseMonth(month);
      if (ref === null) return failure(BAD_MONTH);
      const page: LogworkMonthDto = await logworkMonth(deps, actor, ref, now, true);
      return json({
        ...page,
        days: page.days.map((d) => ({
          ...d,
          empty: d.entries.length === 0 && !d.onLeave,
          drafts: d.drafts.map((x) => ({ draft: true as const, ...x })),
        })),
      });
    },
  );

  server.registerTool(
    'add_logwork_entry',
    {
      title: 'Add a Logwork line',
      description: [
        'Add one Logwork line for the token owner: one finished piece of work on a working day up to today, in a month that is not closed.',
        'category must be one of the active categories from get_logwork_context. content is 1 to 500 characters; links are optional http or https URLs.',
        'Send a new requestId for each new line and reuse it only to retry the same call: a retry returns the same line or draft instead of adding a second one.',
        WRITE_NOTE,
        SHIFT_RULE,
        'Returns result "recorded" with the new line (its lineId) and the lines of that day, or result "draft" with the draft (its draftId) and a message: tell the person to confirm the draft on the Logwork page.',
      ].join(' '),
      inputSchema: z.object({
        workDate: z.string().describe('Work day as YYYY-MM-DD.'),
        category: z.string().describe('An active category name, exactly as listed by get_logwork_context.'),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links (PR, doc, ticket).'),
        requestId: z.string().describe('A unique id for this line, e.g. a UUID. Reuse it only when retrying the same call.'),
      }),
      outputSchema: z.object({
        result: z.enum(['recorded', 'draft']),
        line: entry.extend({ workDate: z.string() }).optional(),
        lines: dayLines.optional(),
        draft: draftEntry.omit({ draft: true }).extend({ workDate: z.string() }).optional(),
        message: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ workDate, category, content, links, requestId }) => {
      const date = startWrite(workDate);
      if (typeof date !== 'string') return date;
      if (requestId.trim() === '') return failure(EMPTY_REQUEST_ID);
      const result = await addFromAgent(
        deps,
        actor,
        { verb: 'addLogwork', workDate: date, category, content, links: links ?? [] },
        { tokenId: caller.tokenId, requestId },
      );
      if (!result.ok) return failure(result.message);
      if (result.kind === 'recorded') {
        const { line, lines } = result;
        return json({ result: 'recorded', line: { ...logworkEntryDto(line), workDate: line.workDate }, lines: lines.map(logworkEntryDto) });
      }
      const { draft } = result;
      const page = `${deps.config.site.baseUrl}/logwork/${draft.workDate.slice(0, 7)}`;
      return json({
        result: 'draft',
        draft: { ...logworkDraftDto(draft), workDate: draft.workDate },
        message: `Saved as a draft, not as Logwork, because ${actor.fullName} was not on shift when it was added. Tell them to review and confirm it on the Logwork page: ${page}`,
      });
    },
  );

  server.registerTool(
    'update_logwork_entry',
    {
      title: 'Edit a Logwork line',
      description: [
        "Replace the category, content and links of one of the token owner's Logwork lines, including lines typed on the site, on a working day up to today in a month that is not closed.",
        'Use the lineId and workDate from list_logwork_days. category must be an active category, or the line\'s current category even if it is no longer active.',
        'content is 1 to 500 characters; links are optional http or https URLs and replace the old links.',
        WRITE_NOTE,
        'Returns the edited line and the lines of that day.',
      ].join(' '),
      inputSchema: z.object({
        workDate: z.string().describe('Work day of the line as YYYY-MM-DD.'),
        lineId: z.string().describe('The lineId from list_logwork_days.'),
        category: z.string().describe("An active category name, or the line's current category."),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links. Omit to remove all links.'),
      }),
      outputSchema: writtenLine,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ workDate, lineId, category, content, links }) => {
      const date = startWrite(workDate);
      if (typeof date !== 'string') return date;
      const result = await writeLogwork(
        deps,
        actor,
        { verb: 'editLogwork', workDate: date, lineId, category, content, links: links ?? [] },
        viaMcp,
      );
      return writtenLineResult(result);
    },
  );

  server.registerTool(
    'delete_logwork_entry',
    {
      title: 'Delete a Logwork line',
      description: [
        "Delete one of the token owner's Logwork lines, including lines typed on the site, on a working day up to today in a month that is not closed.",
        'Use the lineId and workDate from list_logwork_days, and only after the person confirms.',
        'Deleting the last line of a day leaves that day without Logwork again.',
        'Returns deleted and the remaining lines of that day.',
      ].join(' '),
      inputSchema: z.object({
        workDate: z.string().describe('Work day of the line as YYYY-MM-DD.'),
        lineId: z.string().describe('The lineId from list_logwork_days.'),
      }),
      outputSchema: z.object({ deleted: z.boolean(), lines: dayLines }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      // Client như Claude hỏi người dùng xác nhận trước mỗi lượt xóa.
      _meta: { 'anthropic/requiresUserInteraction': true },
    },
    async ({ workDate, lineId }) => {
      const date = startWrite(workDate);
      if (typeof date !== 'string') return date;
      const result = await writeLogwork(deps, actor, { verb: 'deleteLogwork', workDate: date, lineId }, viaMcp);
      if (!result.ok) return failure(result.message);
      return json({ deleted: true, lines: result.lines.map(logworkEntryDto) });
    },
  );
}
