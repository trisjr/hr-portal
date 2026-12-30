import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addHolidays, dateOf, deleteHolidays, holidayList, renameHolidays } from '../api/holidays.js';
import { addSwapWorkday, deleteSwapWorkday, renameSwapWorkday, swapWorkdayList } from '../api/swap-workdays.js';
import { calendarWindow, lastDayOf, monthClosesAt, monthOf } from '../jobs/schedule.js';
import { localDateOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import type { ToolKind, ToolRateLimiter } from './rate-limit.js';
import { ASK_USER, failure, json, rateLimited, READ_ONLY, type McpCaller } from './tools.js';

const BAD_DATE = 'Dates must be real dates in YYYY-MM-DD format, e.g. 2026-12-07.';

/** Hệ quả của lượt ghi lên ngày đã qua và tháng đã chốt, nói cho agent trong mô tả tool. */
const PAST_NOTE =
  'It applies to the whole company. For today or a past day, attendance is recomputed right away for everyone, and notifications already sent and Admin decisions already recorded are not withdrawn: warn the user before you call. If the result lists reexportMonths, tell the user to export those timesheets again on the Export page.';
const WINDOW_NOTE = 'Days before editableFrom in list_holidays cannot be changed.';
const RETRY_NOTE = 'If a call times out, call list_holidays before trying again.';
const ALL_OR_NOTHING = 'If any day is refused, nothing is changed.';

const DATE_INPUT = 'Day as YYYY-MM-DD.';
const NAME_INPUT = 'Name, 1 to 100 characters.';

const day = z.object({ date: z.string(), name: z.string(), editable: z.boolean() });
const written = z.object({
  dates: z.array(z.string()),
  recomputedDates: z.array(z.string()),
  reexportMonths: z.array(z.string()),
});

const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const ADD = { ...WRITE, destructiveHint: false, idempotentHint: false } as const;
const RENAME = { ...WRITE, destructiveHint: true, idempotentHint: true } as const;
const DELETE = { ...WRITE, destructiveHint: true, idempotentHint: false } as const;

/** Tháng `YYYY-MM` của các ngày trong `dates` đã chốt lúc `now`, không lặp. */
const closedMonthsOf = (dates: LocalDate[], now: Date) => [
  ...new Set(dates.filter((d) => now >= monthClosesAt(monthOf(d))).map((d) => d.slice(0, 7))),
];

/**
 * Đăng ký tool quản lý Ngày lễ và Ngày làm thay (ADR 0020); chỉ cho `caller.canManageHolidays`. Tool ghi gọi đúng hàm mà
 * trang Ngày lễ dùng, nên cùng luật tên, khung sửa được, trùng ngày và tính lại công. Tính vào hạn mức đọc, ghi của token.
 */
export function registerHolidayTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  const limited = (kind: ToolKind) => (limiter.take(caller.tokenId, kind) ? null : failure(rateLimited(kind)));

  /**
   * Một lượt ghi: hết hạn mức hoặc có ngày sai dạng thì không gọi `run`; `run` từ chối thì trả câu lỗi của trang; xong thì
   * ghi một dòng log. `datesOf` lấy các ngày đã ghi từ kết quả. `recompute`: lượt ghi có tính lại công (thêm, xóa), khi
   * đó báo các ngày và tháng bị ảnh hưởng.
   */
  const write = async <T>(
    tool: string,
    input: string[],
    recompute: boolean,
    run: () => Promise<{ kind: 'ok'; value: T } | { kind: 'invalid' | 'not-found'; error: { error: string } }>,
    datesOf: (value: T) => string[],
  ) => {
    const over = limited('write');
    if (over) return over;
    if (input.some((d) => dateOf(d) === null)) return failure(BAD_DATE);
    const result = await run();
    if (result.kind !== 'ok') return failure(result.error.error);
    const dates = datesOf(result.value) as LocalDate[];
    deps.logger.info('Sửa Ngày lễ qua MCP', { personnelId: caller.actor.personnelId, tokenId: caller.tokenId, tool, dates });
    const now = deps.clock.now();
    const today = localDateOf(now);
    const recomputedDates = recompute ? dates.filter((d) => d >= deps.config.goLiveDate && d <= today) : [];
    return json({ dates, recomputedDates, reexportMonths: closedMonthsOf(recomputedDates, now) });
  };

  server.registerTool(
    'list_holidays',
    {
      title: 'List holidays and swap workdays',
      description:
        "The company's holidays (days off for everyone) and swap workdays (a Saturday or Sunday the whole company works) of one year, one item per day. editable is false for days that can no longer be changed; editableFrom is the first day that can. closedMonths are the months with editable days whose timesheet is already closed: adding or deleting a day there means exporting that timesheet again. Call this before any change.",
      inputSchema: z.object({
        year: z.number().int().min(1000).max(9999).optional().describe('Year, e.g. 2026. Defaults to this year in Asia/Ho_Chi_Minh.'),
      }),
      outputSchema: z.object({
        year: z.number(),
        today: z.string(),
        editableFrom: z.string(),
        closedMonths: z.array(z.string()),
        holidays: z.array(day),
        swapWorkdays: z.array(day),
      }),
      annotations: READ_ONLY,
    },
    async ({ year }) => {
      const over = limited('read');
      if (over) return over;
      const now = deps.clock.now();
      const today = localDateOf(now);
      const editableFrom = calendarWindow(now).from;
      const y = year ?? Number(today.slice(0, 4));
      const [holidays, swapWorkdays] = await Promise.all([holidayList(deps, y), swapWorkdayList(deps, y)]);
      // Khung sửa được bắt đầu từ ngày 1 tháng trước, nên chỉ tháng trước có thể vừa sửa được vừa đã chốt.
      const lastDay = lastDayOf(monthOf(editableFrom));
      const closedMonths = lastDay >= deps.config.goLiveDate ? closedMonthsOf([lastDay], now) : [];
      return json({ year: y, today, editableFrom, closedMonths, holidays, swapWorkdays });
    },
  );

  server.registerTool(
    'add_holiday',
    {
      title: 'Add a holiday',
      description: `Add one holiday period: every day from from to to, weekends included, becomes a day off for everyone with the same name, at most 31 days. A holiday wins over leave and punches. A day that is already a holiday or a swap workday is refused. ${ALL_OR_NOTHING} ${WINDOW_NOTE} ${PAST_NOTE} ${RETRY_NOTE}`,
      inputSchema: z.object({
        name: z.string().describe(NAME_INPUT),
        from: z.string().describe('First day as YYYY-MM-DD.'),
        to: z.string().describe('Last day as YYYY-MM-DD. Same as from for a single day.'),
      }),
      outputSchema: written,
      annotations: ADD,
      _meta: ASK_USER,
    },
    async (input) => write('add_holiday', [input.from, input.to], true, () => addHolidays(deps, input), (v) => v.map((h) => h.date)),
  );

  server.registerTool(
    'rename_holiday',
    {
      title: 'Rename a holiday',
      description: `Give every holiday in dates the same new name. Attendance does not change. To rename a whole period, send all its days. ${ALL_OR_NOTHING} ${WINDOW_NOTE}`,
      inputSchema: z.object({ dates: z.array(z.string()).describe('Holidays to rename, each as YYYY-MM-DD.'), name: z.string().describe(NAME_INPUT) }),
      outputSchema: written,
      annotations: RENAME,
      _meta: ASK_USER,
    },
    async (input) => write('rename_holiday', input.dates, false, () => renameHolidays(deps, input), (v) => v.map((h) => h.date)),
  );

  server.registerTool(
    'delete_holiday',
    {
      title: 'Delete holidays',
      description: `Delete every holiday in dates; each day goes back to normal attendance, computed from punches and leave. To delete a whole period, send all its days. ${ALL_OR_NOTHING} ${WINDOW_NOTE} ${PAST_NOTE} ${RETRY_NOTE}`,
      inputSchema: z.object({ dates: z.array(z.string()).describe('Holidays to delete, each as YYYY-MM-DD.') }),
      outputSchema: written,
      annotations: DELETE,
      _meta: ASK_USER,
    },
    async (input) => write('delete_holiday', input.dates, true, () => deleteHolidays(deps, input), (v) => v.dates),
  );

  server.registerTool(
    'add_swap_workday',
    {
      title: 'Add a swap workday',
      description: `Make one Saturday or Sunday a normal working day for the whole company, usually in exchange for a longer holiday. A day that is already a holiday or a swap workday is refused. On a past day, shifts missing a punch become Ro. ${WINDOW_NOTE} ${PAST_NOTE} ${RETRY_NOTE}`,
      inputSchema: z.object({ date: z.string().describe(DATE_INPUT), name: z.string().describe(NAME_INPUT) }),
      outputSchema: written,
      annotations: ADD,
      _meta: ASK_USER,
    },
    async (input) => write('add_swap_workday', [input.date], true, () => addSwapWorkday(deps, input), (v) => [v.date]),
  );

  server.registerTool(
    'rename_swap_workday',
    {
      title: 'Rename a swap workday',
      description: `Rename one swap workday. Attendance does not change. ${WINDOW_NOTE}`,
      inputSchema: z.object({ date: z.string().describe(DATE_INPUT), name: z.string().describe(NAME_INPUT) }),
      outputSchema: written,
      annotations: RENAME,
      _meta: ASK_USER,
    },
    async (input) => write('rename_swap_workday', [input.date], false, () => renameSwapWorkday(deps, input), (v) => [v.date]),
  );

  server.registerTool(
    'delete_swap_workday',
    {
      title: 'Delete a swap workday',
      description: `Delete one swap workday; the day becomes a weekend again. Punches already recorded that day stay stored but no longer count. ${WINDOW_NOTE} ${PAST_NOTE} ${RETRY_NOTE}`,
      inputSchema: z.object({ date: z.string().describe(DATE_INPUT) }),
      outputSchema: written,
      annotations: DELETE,
      _meta: ASK_USER,
    },
    async (input) => write('delete_swap_workday', [input.date], true, () => deleteSwapWorkday(deps, input), (v) => [v.date]),
  );
}
