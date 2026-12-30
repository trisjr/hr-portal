import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { logworkDays } from '../api/logwork.js';
import { logworkDraftDto, logworkEntryDto } from '../api/serialize.js';
import { addFromAgent, logDraftWrite } from '../bot/handlers/logwork.js';
import { discardDraft, editDraft } from '../bot/handlers/logwork-draft.js';
import { firstDayOf, lastDayOf, monthClosesAt, monthOf, previousMonthOf } from '../jobs/schedule.js';
import { mustLogwork, type Employee } from '../shared/model/employee.js';
import { agentProjectOptions, projectByCode, DRAFT_ID_PREFIX, type LogworkEntry } from '../shared/model/logwork.js';
import { addDays, dayOfWeek, localDateOf, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { CONTENT_MAX, LIMITS_NOTE, sendAgentMessage, TITLE_MAX } from './agent-message.js';
import { TOOL_CALLS_PER_MINUTE, type ToolKind, type ToolRateLimiter } from './rate-limit.js';

/** Người gọi `/mcp`: chủ token, lấy từ token chứ không từ input của tool. */
export interface McpCaller {
  tokenId: string;
  actor: Employee;
  /** Token được bật quyền gửi Tin agent (ADR 0018). */
  canSendMessages: boolean;
  /** Token được bật quyền quản lý Ngày lễ và chủ token đang là Admin, CEO hoặc owner (ADR 0020). */
  canManageHolidays: boolean;
  /** Token được bật quyền quản lý Dự án logwork và chủ token đang là Admin hoặc CEO (ADR 0021). */
  canManageProjects: boolean;
}

const BAD_LIST_DATE = 'date must be a date in YYYY-MM-DD format, e.g. 2026-12-07.';
const futureDate = (today: LocalDate) => `date must not be after today, ${today} in Asia/Ho_Chi_Minh.`;
const BAD_DATE = 'workDate must be a date in YYYY-MM-DD format, e.g. 2026-12-07.';
const unknownCode = (code: string) =>
  `No project has the code "${code}". Send the code of an active project, exactly as listed by get_logwork_context.`;
const EMPTY_REQUEST_ID = 'requestId must not be empty. Send a new unique id, e.g. a UUID, for each new line.';
export const rateLimited = (kind: ToolKind) =>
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
  'A line is one finished piece of work on a work day: a project from the active list, content of 1 to 500 characters, and optional http or https links.',
  'Lines can be added only for scheduled working days up to today, in a month that is not closed.',
  WRITE_NOTE,
  SHIFT_RULE,
  DRAFTS_ONLY,
].join(' ');

/** Client như Claude hỏi người dùng xác nhận trước mỗi lượt gọi. */
export const ASK_USER = { 'anthropic/requiresUserInteraction': true };

export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;

const monthStatus = z.object({ month: z.string(), closesAt: z.string(), closed: z.boolean() });
const entry = z.object({
  lineId: z.string(),
  addedAt: z.string(),
  project: z.string(),
  content: z.string(),
  links: z.array(z.string()),
  detail: z.string().nullable(),
});

/** Dòng logwork trong kết quả tool liệt kê: `detail` chỉ có khi agent xin `includeDetail`. */
const listedLine = entry.extend({ detail: z.string().nullable().optional() });
/** Dự án đang dùng có mã: agent gửi `code` làm `project`; `description` giải thích dự án, `null` khi chưa có. */
const projectOption = z.object({ code: z.string(), name: z.string(), description: z.string().nullable(), hasChat: z.boolean() });
const PROJECT_INPUT = 'The code of an active project, exactly as listed by get_logwork_context.';
/** Chi tiết dòng logwork (#292): chỉ nằm trên HR Portal, không chép sang ClickUp. */
const DETAIL_INPUT =
  'Optional details: a longer plain-text description of the work (how, blockers, results, next steps), up to 5000 characters; line breaks are kept. Stays on HR Portal only.';
/** Bản nháp logwork trong kết quả tool đọc, có cờ `draft` để agent không lẫn với dòng logwork. */
const draftEntry = z.object({
  draft: z.literal(true),
  draftId: z.string(),
  createdAt: z.string(),
  project: z.string(),
  content: z.string(),
  links: z.array(z.string()),
  detail: z.string().nullable(),
});
/** Bản nháp trong kết quả tool ghi: không có cờ `draft`. */
const draftOut = draftEntry.omit({ draft: true });
/** Bản nháp trong kết quả tool đọc: thêm cờ `draft`. */
const flagged = <T extends object>(d: T) => ({ draft: true as const, ...d });

type ListMode = 'daily' | 'weekly' | 'monthly';

/** Khoảng ngày [from, end] của `mode` quanh ngày mốc `ref`: một ngày, tuần thứ 2 tới chủ nhật, hay cả tháng. */
function rangeOf(mode: ListMode, ref: LocalDate): [LocalDate, LocalDate] {
  if (mode === 'daily') return [ref, ref];
  if (mode === 'weekly') {
    const monday = addDays(ref, 1 - dayOfWeek(ref));
    return [monday, addDays(monday, 6)];
  }
  const month = monthOf(ref);
  return [firstDayOf(month), lastDayOf(month)];
}

/** Dòng logwork cho tool liệt kê: bỏ `detail` khi agent không xin. */
const listedLineOf = (e: LogworkEntry, includeDetail: boolean) => {
  const { detail, ...rest } = logworkEntryDto(e);
  return includeDetail ? { ...rest, detail } : rest;
};

/** Ngày `YYYY-MM-DD` có thật; sai thì `null`. */
function localDate(s: string): LocalDate | null {
  try {
    return parseLocalDate(s);
  } catch {
    return null;
  }
}

export const json = <T extends Record<string, unknown>>(output: T) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(output) }],
  structuredContent: output,
});
export const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true });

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
  /** Mã agent gửi đổi sang tên dự án để ghi lên dòng; không có dự án mang mã đó thì `null`. */
  const projectNameOf = async (code: string) => projectByCode(await deps.logworkProjects.list(), code)?.name ?? null;
  const logDraft = (draftId: string, verb: 'editDraft' | 'discardDraft') =>
    logDraftWrite(deps, { personnelId: actor.personnelId, draftId, verb, tokenId: caller.tokenId });

  server.registerTool(
    'get_logwork_context',
    {
      title: 'Get Logwork context',
      description:
        "Who you act for, today in Asia/Ho_Chi_Minh, the active Logwork projects in Admin order (code to send as project, name, a description of what the project covers or null, and hasChat: whether the project has a Teams group chat), the close time of this month and last month, and all the person's drafts (flagged draft: not Logwork until the person confirms them on the Logwork page). Call this before writing Logwork.",
      outputSchema: z.object({
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        today: z.string(),
        projects: z.array(projectOption),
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
        projects: agentProjectOptions(await deps.logworkProjects.list()),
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
      description: [
        "The person's Logwork lines, by mode. daily (default): the day of date. weekly: Monday to Sunday of the week of date, may span two months. monthly: the month of date. Days stop at today; date defaults to today in Asia/Ho_Chi_Minh and cannot be after it. top5: the 5 most recently added lines of any day, newest first, each with its workDate; use it to see what was just logged.",
        'daily, weekly and monthly return the days that have lines, newest first, and emptyDays: days that need Logwork, have no line and are not a full-day leave. daily also returns logworkDay: false when date is not a day for Logwork (weekend, holiday, before start).',
        'Lines leave out details unless includeDetail is true. Drafts and projects are not listed here: get them from get_logwork_context.',
      ].join(' '),
      inputSchema: z.object({
        mode: z.enum(['daily', 'weekly', 'monthly', 'top5']).optional().describe('daily (default), weekly, monthly or top5.'),
        date: z.string().optional().describe('Reference day as YYYY-MM-DD. Defaults to today in Asia/Ho_Chi_Minh. Ignored by top5.'),
        includeDetail: z.boolean().optional().describe('Also return the details of each line. Defaults to false.'),
      }),
      outputSchema: z.object({
        mode: z.enum(['daily', 'weekly', 'monthly', 'top5']),
        from: z.string().optional(),
        to: z.string().optional(),
        logworkDay: z.boolean().optional(),
        days: z.array(z.object({ date: z.string(), lines: z.array(listedLine) })).optional(),
        emptyDays: z.array(z.string()).optional(),
        lines: z.array(listedLine.extend({ workDate: z.string() })).optional(),
      }),
      annotations: READ_ONLY,
    },
    async ({ mode = 'daily', date, includeDetail = false }) => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const today = localDateOf(now);
      if (mode === 'top5') {
        const entries = await deps.logworkEntries.listRange(actor.personnelId, deps.config.goLiveDate, today);
        const latest = entries.sort((a, b) => b.addedAt.getTime() - a.addedAt.getTime()).slice(0, 5);
        return json({ mode, lines: latest.map((e) => ({ ...listedLineOf(e, includeDetail), workDate: e.workDate })) });
      }
      const ref = date === undefined ? today : localDate(date);
      if (ref === null) return failure(BAD_LIST_DATE);
      if (ref > today) return failure(futureDate(today));
      const [from, end] = rangeOf(mode, ref);
      const to = end < today ? end : today;
      const days = await logworkDays(deps, actor, from, to, now);
      return json({
        mode,
        from,
        to,
        ...(mode === 'daily' ? { logworkDay: days.length > 0 } : {}),
        days: days
          .filter((d) => d.entries.length > 0)
          .reverse()
          .map((d) => ({ date: d.date, lines: d.entries.map((e) => listedLineOf(e, includeDetail)) })),
        emptyDays: days.filter((d) => d.entries.length === 0 && !d.onLeave).map((d) => d.date).reverse(),
      });
    },
  );

  server.registerTool(
    'add_logwork_entry',
    {
      title: 'Add a Logwork line',
      description: [
        'Add one Logwork line for the token owner: one finished piece of work on a working day up to today, in a month that is not closed.',
        'project is the code of one of the active projects from get_logwork_context. content is 1 to 500 characters; links are optional http or https URLs.',
        'Send a new requestId for each new line and reuse it only to retry the same call: a retry returns the same line or draft instead of adding a second one.',
        WRITE_NOTE,
        SHIFT_RULE,
        'Returns result "recorded" with the new line (its lineId) and the lines of that day without their details, or result "draft" with the draft (its draftId) and a message: tell the person to confirm the draft on the Logwork page.',
      ].join(' '),
      inputSchema: z.object({
        workDate: z.string().describe('Work day as YYYY-MM-DD. Ignored when the line is saved as a draft.'),
        project: z.string().describe(PROJECT_INPUT),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links (PR, doc, ticket).'),
        detail: z.string().optional().describe(DETAIL_INPUT),
        requestId: z.string().describe('A unique id for this line, e.g. a UUID. Reuse it only when retrying the same call.'),
      }),
      outputSchema: z.object({
        result: z.enum(['recorded', 'draft']),
        line: entry.extend({ workDate: z.string() }).optional(),
        lines: z.array(listedLine).optional(),
        draft: draftOut.optional(),
        message: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ workDate, project, content, links, detail, requestId }) => {
      const limited = writeLimited();
      if (limited !== null) return limited;
      const date = localDate(workDate);
      if (date === null) return failure(BAD_DATE);
      if (requestId.trim() === '') return failure(EMPTY_REQUEST_ID);
      const name = await projectNameOf(project);
      if (name === null) return failure(unknownCode(project));
      const result = await addFromAgent(
        deps,
        actor,
        { verb: 'addLogwork', workDate: date, project: name, content, links: links ?? [], detail },
        { tokenId: caller.tokenId, requestId },
      );
      if (!result.ok) return failure(result.message);
      if (result.kind === 'recorded') {
        const { line, lines } = result;
        return json({
          result: 'recorded',
          line: { ...logworkEntryDto(line), workDate: line.workDate },
          lines: lines.map((e) => listedLineOf(e, false)),
        });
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
        "Replace the project, content and links of one of the token owner's drafts, and optionally its details.",
        'Use the draftId from add_logwork_entry or get_logwork_context. project is the code of an active project from get_logwork_context.',
        'content is 1 to 500 characters; links are optional http or https URLs and replace the old links. The draft keeps its creation time.',
        'detail is optional plain text up to 5000 characters. Unlike links, omitting detail keeps the current details and an empty string clears them.',
        DRAFTS_ONLY,
        'Returns the edited draft.',
      ].join(' '),
      inputSchema: z.object({
        draftId: z.string().describe('The draftId of the draft.'),
        project: z.string().describe(PROJECT_INPUT),
        content: z.string().describe('What was done, 1 to 500 characters.'),
        links: z.array(z.string()).optional().describe('Optional http or https links. Omit to remove all links.'),
        detail: z.string().optional().describe('Optional details, up to 5000 characters. Omit to keep the current details; send "" to clear them.'),
      }),
      outputSchema: z.object({ draft: draftOut }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ draftId, project, content, links, detail }) => {
      const limited = writeLimited();
      if (limited !== null) return limited;
      if (isLineId(draftId)) return changeOnSite();
      const name = await projectNameOf(project);
      if (name === null) return failure(unknownCode(project));
      const result = await editDraft(deps, actor, {
        draftId,
        project: name,
        content,
        links: links ?? [],
        detail,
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
        'Use the draftId from add_logwork_entry or get_logwork_context, and only after the person confirms.',
        DRAFTS_ONLY,
        'Returns deleted.',
      ].join(' '),
      inputSchema: z.object({
        draftId: z.string().describe('The draftId of the draft.'),
      }),
      outputSchema: z.object({ deleted: z.boolean() }),
      // Bỏ lần hai trả isError: không idempotent.
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      _meta: ASK_USER,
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

/** Đăng ký tool gửi Tin agent (ADR 0018); chỉ cho token có quyền gửi. Tính vào hạn mức ghi của token. */
export function registerMessageTool(
  server: McpServer,
  deps: SiteDeps,
  outbox: NonNullable<SiteDeps['agentMessages']>,
  caller: McpCaller,
  limiter: ToolRateLimiter,
): void {
  server.registerTool(
    'send_teams_message',
    {
      title: 'Send a Teams message',
      description: [
        "Send one Teams message from the token owner to a project's group chat or to one colleague. It cannot be edited or recalled, so show the user the recipient and the full text and send only after they agree.",
        'Send exactly one of project and person. project is the code of a project with hasChat true in get_logwork_context; everyone in that chat sees the message.',
        'person is the email or short name of an active person, or the owner themselves. Ask the user when you do not know it: there is no tool to look people up.',
        `title is 1 to ${TITLE_MAX} characters and content is 1 to ${CONTENT_MAX}. Line breaks, **bold** and lists work. Markdown links and images are refused: put one link in link, which becomes a button named after its host.`,
        'The card always says who sent it and that an AI agent sent it; do not add a signature.',
        'Send a new requestId for each new message and reuse it only to repeat the same call: a repeat never sends again, it returns the current status.',
        LIMITS_NOTE,
        'Returns status "queued" (accepted, not delivered yet), "sent" or "failed". Do not repeat the call just to wait for "sent".',
      ].join(' '),
      inputSchema: z.object({
        project: z.string().optional().describe('Code of the project whose group chat gets the message, ignoring case. Leave out when sending person.'),
        person: z.string().optional().describe('Email or short name of the colleague, ignoring case. Leave out when sending project.'),
        title: z.string().describe(`Title, 1 to ${TITLE_MAX} characters.`),
        content: z.string().describe(`Message text, 1 to ${CONTENT_MAX} characters.`),
        link: z.string().optional().describe('Optional http or https URL for the button.'),
        requestId: z.string().describe('A unique id for this message, e.g. a UUID. Reuse it only when repeating the same call.'),
      }),
      outputSchema: z.object({ status: z.enum(['queued', 'sent', 'failed']), message: z.string().optional() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      _meta: ASK_USER,
    },
    async (input) => {
      if (!limiter.take(caller.tokenId, 'write')) return failure(rateLimited('write'));
      const result = await sendAgentMessage(deps, outbox, caller, input);
      if (!result.ok) return failure(result.message);
      const { status, message } = result;
      return json({ status, ...(message === undefined ? {} : { message }) });
    },
  );
}
