import type { LogworkMonthDto } from '@hr-portal/contract';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { logworkMonth, parseMonth } from '../api/logwork.js';
import { logworkDraftDto, logworkEntryDto } from '../api/serialize.js';
import { addFromAgent, logDraftWrite } from '../bot/handlers/logwork.js';
import { discardDraft, editDraft } from '../bot/handlers/logwork-draft.js';
import { firstDayOf, monthClosesAt, monthOf, previousMonthOf } from '../jobs/schedule.js';
import { mustLogwork, type Employee } from '../shared/model/employee.js';
import { agentCategoryOptions, categoryNameByCode, DRAFT_ID_PREFIX } from '../shared/model/logwork.js';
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
const unknownCode = (code: string) =>
  `No category has the code "${code}". Send the code of an active category, exactly as listed by get_logwork_context.`;
const EMPTY_REQUEST_ID = 'requestId must not be empty. Send a new unique id, e.g. a UUID, for each new line.';
const rateLimited = (kind: ToolKind) =>
  `Too many ${kind} calls: at most ${TOOL_CALLS_PER_MINUTE[kind]} per minute for this token. Stop and try again in a minute.`;

const WRITE_NOTE =
  "A line's time is when it was added and cannot be edited; a line added for an earlier day shows its entry date.";

/** Luật bản nháp (ADR 0011), nói cho agent trong mô tả tool và `rules`. */
const SHIFT_RULE =
  'A new line goes into Logwork only while the person is on shift at the moment you call: a shift has an In punch, no Out punch, and its Out window is still open. At any other time it is saved as a draft instead: a draft is not Logwork until the person confirms it on the Logwork page. A draft has no day: the workDate you send is ignored, and a confirmed draft becomes a line of the day the person confirms it. You cannot confirm drafts or choose which of the two happens.';

/** Agent chỉ sửa, bỏ bản nháp (ADR 0011). */
const DRAFTS_ONLY =
  'You can edit or discard only drafts: Logwork lines, including lines you recorded while the person was on shift, change only on the Logwork page.';

const RULES = [
  'You read and write the Logwork of the token owner only.',
  'A line is one finished piece of work on a work day: a category from the active list, content of 1 to 500 characters, and optional http or https links.',
  'Lines can be added only for scheduled working days up to today, in a month that is not closed.',
  WRITE_NOTE,
  SHIFT_RULE,
  DRAFTS_ONLY,
].join(' ');

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;

const monthStatus = z.object({ month: z.string(), closesAt: z.string(), closed: z.boolean() });
const entry = z.object({
  lineId: z.string(),
  addedAt: z.string(),
  category: z.string(),
  content: z.string(),
  links: z.array(z.string()),
  detail: z.string().nullable(),
});

const dayLines = z.array(entry);
/** Hạng mục đang dùng có mã: agent gửi `code` làm `category`; `description` giải thích hạng mục, `null` khi chưa có. */
const categoryOption = z.object({ code: z.string(), name: z.string(), description: z.string().nullable() });
const CATEGORY_INPUT = 'The code of an active category, exactly as listed by get_logwork_context.';
/** Chi tiết dòng logwork (#292): chỉ nằm trên HR Portal, không chép sang ClickUp. */
const DETAIL_INPUT =
  'Optional details: a longer plain-text description of the work (how, blockers, results, next steps), up to 5000 characters; line breaks are kept. Stays on HR Portal only.';
/** Bản nháp logwork trong kết quả tool đọc, có cờ `draft` để agent không lẫn với dòng logwork. */
const draftEntry = z.object({
  draft: z.literal(true),
  draftId: z.string(),
  createdAt: z.string(),
  category: z.string(),
  content: z.string(),
  links: z.array(z.string()),
  detail: z.string().nullable(),
});
/** Bản nháp trong kết quả tool ghi: không có cờ `draft`. */
const draftOut = draftEntry.omit({ draft: true });
/** Bản nháp trong kết quả tool đọc: thêm cờ `draft`. */
const flagged = <T extends object>(d: T) => ({ draft: true as const, ...d });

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

/** Đăng ký tool logwork cho `caller`. Mỗi lượt gọi tool trừ vào hạn mức theo loại của token trước khi chạy. */
export function registerLogworkTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  const allowed = (kind: ToolKind) => limiter.take(caller.tokenId, kind);
  const { actor } = caller;
  /** Đầu mỗi tool ghi: trừ một lượt ghi; hết hạn mức thì lỗi để trả agent. */
  const writeLimited = () => (allowed('write') ? null : failure(rateLimited('write')));
  /** `id` không phải id bản nháp thì là id dòng logwork: agent không sửa, xóa được (ADR 0011). */
  const isLineId = (id: string) => !id.startsWith(DRAFT_ID_PREFIX);
  /** Trang Logwork của tháng hiện tại: chủ xác nhận bản nháp ở đó, và sửa dòng của tháng nào cũng từ đó. */
  const logworkPage = () => `${deps.config.site.baseUrl}/logwork/${localDateOf(deps.clock.now()).slice(0, 7)}`;
  const changeOnSite = () =>
    failure(
      `This is a Logwork line, not a draft, and it was not changed. You can edit or discard only drafts. Tell ${actor.fullName} to change the line on the Logwork page: ${logworkPage()}`,
    );
  /** Mã agent gửi đổi sang tên hạng mục để ghi lên dòng; không có hạng mục mang mã đó thì `null`. */
  const categoryNameOf = async (code: string) => categoryNameByCode(await deps.logworkCategories.list(), code);
  const logDraft = (draftId: string, verb: 'editDraft' | 'discardDraft') =>
    logDraftWrite(deps, { personnelId: actor.personnelId, draftId, verb, tokenId: caller.tokenId });

  server.registerTool(
    'get_logwork_context',
    {
      title: 'Get Logwork context',
      description:
        "Who you act for, today in Asia/Ho_Chi_Minh, the active Logwork categories in Admin order (code to send as category, name, and a description of what the category covers or null), the close time of this month and last month, and all the person's drafts (flagged draft: not Logwork until the person confirms them on the Logwork page). Call this before writing Logwork.",
      outputSchema: z.object({
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        today: z.string(),
        categories: z.array(categoryOption),
        months: z.array(monthStatus),
        drafts: z.array(draftEntry),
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
      const drafts = await deps.logworkDrafts.list(actor.personnelId);
      return json({
        person: { personnelId: actor.personnelId, fullName: actor.fullName },
        required: mustLogwork(actor),
        today,
        categories: agentCategoryOptions(await deps.logworkCategories.list()),
        months,
        drafts: drafts.map((d) => flagged(logworkDraftDto(d))),
        rules: RULES,
      });
    },
  );

  server.registerTool(
    'list_logwork_days',
    {
      title: 'List Logwork days',
      description:
        "The days of a month that need Logwork, up to today, newest first, with their lines, and all the person's drafts as one list that belongs to no day or month (flagged draft: not Logwork until the person confirms them on the Logwork page). A day is flagged empty when it has no line and is not a full-day leave; drafts do not count. Same data as the person's Logwork page.",
      inputSchema: z.object({
        month: z.string().optional().describe('Month as YYYY-MM. Defaults to the current month in Asia/Ho_Chi_Minh.'),
      }),
      outputSchema: z.object({
        month: z.string(),
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        closesAt: z.string(),
        closed: z.boolean(),
        categories: z.array(categoryOption),
        days: z.array(z.object({ date: z.string(), onLeave: z.boolean(), empty: z.boolean(), entries: z.array(entry) })),
        drafts: z.array(draftEntry),
      }),
      annotations: READ_ONLY,
    },
    async ({ month }) => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const ref = month === undefined ? monthOf(localDateOf(now)) : parseMonth(month);
      if (ref === null) return failure(BAD_MONTH);
      const page: LogworkMonthDto = await logworkMonth(deps, actor, ref, now, { owner: true });
      return json({
        ...page,
        categories: page.categories.length === 0 ? [] : agentCategoryOptions(await deps.logworkCategories.list()),
        days: page.days.map((d) => ({ ...d, empty: d.entries.length === 0 && !d.onLeave })),
        drafts: page.drafts.map(flagged),
      });
    },
  );

  server.registerTool(
    'add_logwork_entry',
    {
      title: 'Add a Logwork line',
      description: [
        'Add one Logwork line for the token owner: one finished piece of work on a working day up to today, in a month that is not closed.',
        'category is the code of one of the active categories from get_logwork_context. content is 1 to 500 characters; links are optional http or https URLs.',
        'Send a new requestId for each new line and reuse it only to retry the same call: a retry returns the same line or draft instead of adding a second one.',
        WRITE_NOTE,
        SHIFT_RULE,
        'Returns result "recorded" with the new line (its lineId) and the lines of that day, or result "draft" with the draft (its draftId) and a message: tell the person to confirm the draft on the Logwork page.',
      ].join(' '),
      inputSchema: z.object({
        workDate: z.string().describe('Work day as YYYY-MM-DD. Ignored when the line is saved as a draft.'),
        category: z.string().describe(CATEGORY_INPUT),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links (PR, doc, ticket).'),
        detail: z.string().optional().describe(DETAIL_INPUT),
        requestId: z.string().describe('A unique id for this line, e.g. a UUID. Reuse it only when retrying the same call.'),
      }),
      outputSchema: z.object({
        result: z.enum(['recorded', 'draft']),
        line: entry.extend({ workDate: z.string() }).optional(),
        lines: dayLines.optional(),
        draft: draftOut.optional(),
        message: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ workDate, category, content, links, detail, requestId }) => {
      const limited = writeLimited();
      if (limited !== null) return limited;
      const date = localDate(workDate);
      if (date === null) return failure(BAD_DATE);
      if (requestId.trim() === '') return failure(EMPTY_REQUEST_ID);
      const name = await categoryNameOf(category);
      if (name === null) return failure(unknownCode(category));
      const result = await addFromAgent(
        deps,
        actor,
        { verb: 'addLogwork', workDate: date, category: name, content, links: links ?? [], ...(detail !== undefined ? { detail } : {}) },
        { tokenId: caller.tokenId, requestId },
      );
      if (!result.ok) return failure(result.message);
      if (result.kind === 'recorded') {
        const { line, lines } = result;
        return json({ result: 'recorded', line: { ...logworkEntryDto(line), workDate: line.workDate }, lines: lines.map(logworkEntryDto) });
      }
      const { draft } = result;
      return json({
        result: 'draft',
        draft: logworkDraftDto(draft),
        message: `Saved as a draft, not as Logwork, because ${actor.fullName} was not on shift when it was added. Tell them to review and confirm it on the Logwork page: ${logworkPage()}`,
      });
    },
  );

  server.registerTool(
    'update_logwork_entry',
    {
      title: 'Edit a Logwork draft',
      description: [
        "Replace the category, content and links of one of the token owner's drafts, and optionally its details.",
        'Use the draftId from add_logwork_entry, list_logwork_days or get_logwork_context. category is the code of an active category from get_logwork_context.',
        'content is 1 to 500 characters; links are optional http or https URLs and replace the old links. The draft keeps its creation time.',
        'detail is optional plain text up to 5000 characters. Unlike links, omitting detail keeps the current details and an empty string clears them.',
        DRAFTS_ONLY,
        'Returns the edited draft.',
      ].join(' '),
      inputSchema: z.object({
        draftId: z.string().describe('The draftId of the draft.'),
        category: z.string().describe(CATEGORY_INPUT),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links. Omit to remove all links.'),
        detail: z.string().optional().describe('Optional details, up to 5000 characters. Omit to keep the current details; send "" to clear them.'),
      }),
      outputSchema: z.object({ draft: draftOut }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ draftId, category, content, links, detail }) => {
      const limited = writeLimited();
      if (limited !== null) return limited;
      if (isLineId(draftId)) return changeOnSite();
      const name = await categoryNameOf(category);
      if (name === null) return failure(unknownCode(category));
      const result = await editDraft(deps, actor, {
        draftId,
        category: name,
        content,
        links: links ?? [],
        ...(detail !== undefined ? { detail } : {}),
      });
      if (!result.ok) return failure(result.message);
      logDraft(draftId, 'editDraft');
      return json({ draft: logworkDraftDto(result.draft) });
    },
  );

  server.registerTool(
    'delete_logwork_entry',
    {
      title: 'Discard a Logwork draft',
      description: [
        "Discard one of the token owner's drafts.",
        'Use the draftId from add_logwork_entry, list_logwork_days or get_logwork_context, and only after the person confirms.',
        DRAFTS_ONLY,
        'Returns deleted.',
      ].join(' '),
      inputSchema: z.object({
        draftId: z.string().describe('The draftId of the draft.'),
      }),
      outputSchema: z.object({ deleted: z.boolean() }),
      // Bỏ lần hai trả isError: không idempotent.
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      // Client như Claude hỏi người dùng xác nhận trước mỗi lượt xóa.
      _meta: { 'anthropic/requiresUserInteraction': true },
    },
    async ({ draftId }) => {
      const limited = writeLimited();
      if (limited !== null) return limited;
      if (isLineId(draftId)) return changeOnSite();
      const result = await discardDraft(deps, actor, { draftId });
      if (!result.ok) return failure(result.message);
      logDraft(draftId, 'discardDraft');
      return json({ deleted: true });
    },
  );
}
