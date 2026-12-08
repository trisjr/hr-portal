import type { LogworkMonthDto } from '@hr-portal/contract';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { logworkMonth, parseMonth } from '../api/logwork.js';
import { monthClosesAt, monthOf } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import type { Employee } from '../shared/model/employee.js';
import { activeCategoryNames } from '../shared/model/logwork.js';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { TOOL_CALLS_PER_MINUTE, type ToolKind, type ToolRateLimiter } from './rate-limit.js';

/** Người gọi `/mcp`: chủ token, lấy từ token chứ không từ input của tool. */
export interface McpCaller {
  tokenId: string;
  actor: Employee;
}

const BAD_MONTH = 'month must be in YYYY-MM format, e.g. 2026-12.';
const rateLimited = (kind: ToolKind) =>
  `Too many ${kind} calls: at most ${TOOL_CALLS_PER_MINUTE[kind]} per minute for this token. Stop and try again in a minute.`;

const RULES = [
  'You read and write the Logwork of the token owner only.',
  'A line is one finished piece of work on a work day: a category from the active list, content of 1 to 500 characters, and optional http or https links.',
  'Lines can be added only for scheduled working days up to today, in a month that is not closed.',
  "A line's time is when it was added and cannot be edited; a back-dated line shows its entry date.",
].join(' ');

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;

const pad = (n: number) => String(n).padStart(2, '0');
const label = (m: MonthRef) => `${m.year}-${pad(m.month)}`;
const previous = (m: MonthRef): MonthRef => (m.month === 1 ? { year: m.year - 1, month: 12 } : { year: m.year, month: m.month - 1 });

const monthStatus = z.object({ month: z.string(), closesAt: z.string(), closed: z.boolean() });
const entry = z.object({
  lineId: z.string(),
  addedAt: z.string(),
  category: z.string(),
  content: z.string(),
  links: z.array(z.string()),
});

const json = <T extends Record<string, unknown>>(output: T) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(output) }],
  structuredContent: output,
});
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true });

/** Đăng ký tool logwork cho `caller`. Mỗi lượt gọi tool trừ vào hạn mức theo loại của token trước khi chạy. */
export function registerLogworkTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  const allowed = (kind: ToolKind) => limiter.take(caller.tokenId, kind);
  const { actor } = caller;

  server.registerTool(
    'get_logwork_context',
    {
      title: 'Get Logwork context',
      description:
        'Who you act for, today in Asia/Ho_Chi_Minh, the active Logwork categories in Admin order, and the close time of this month and last month. Call this before writing Logwork.',
      outputSchema: z.object({
        person: z.object({ personnelId: z.string(), fullName: z.string() }),
        required: z.boolean(),
        today: z.string(),
        categories: z.array(z.string()),
        months: z.array(monthStatus),
        rules: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const today = localDateOf(now);
      const thisMonth = monthOf(today);
      const months = [thisMonth, previous(thisMonth)].map((m) => {
        const closesAt = monthClosesAt(m);
        return { month: label(m), closesAt: closesAt.toISOString(), closed: now >= closesAt };
      });
      return json({
        person: { personnelId: actor.personnelId, fullName: actor.fullName },
        required: actor.logworkRequired,
        today,
        categories: activeCategoryNames(await deps.logworkCategories.list()),
        months,
        rules: RULES,
      });
    },
  );

  server.registerTool(
    'list_logwork_days',
    {
      title: 'List Logwork days',
      description:
        "The days of a month that need Logwork, up to today, newest first, with their lines. A day is flagged empty when it has no line and is not a full-day leave. Same data as the person's Logwork page.",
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
        days: z.array(z.object({ date: z.string(), onLeave: z.boolean(), empty: z.boolean(), entries: z.array(entry) })),
      }),
      annotations: READ_ONLY,
    },
    async ({ month }) => {
      if (!allowed('read')) return failure(rateLimited('read'));
      const now = deps.clock.now();
      const ref = month === undefined ? monthOf(localDateOf(now)) : parseMonth(month);
      if (ref === null) return failure(BAD_MONTH);
      const page: LogworkMonthDto = await logworkMonth(deps, actor, ref, now);
      return json({ ...page, days: page.days.map((d) => ({ ...d, empty: d.entries.length === 0 && !d.onLeave })) });
    },
  );
}
