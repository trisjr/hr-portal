// Tạo và làm mới bản ghi chấm công theo `computeDay` (Q12, p1-decisions B6), đặt `LogworkStatus` (Q17).
import { MAX_RECOMPUTE_PASSES } from '../bot/day-write.js';
import { emptyRecord } from '../bot/punches.js';
import { formatLogworkLines } from '../bot/handlers/logwork.js';
import { recordIdOf, type AttendanceRecord, type LogworkStatus } from '../shared/model/attendance.js';
import { mustLogwork, type Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import { calendarWithin, loadCalendar, type WorkCalendar } from '../shared/calendar.js';
import type { DayInput, DayResult } from '../shared/ports/attendance-rules.js';
import { addDays, instantAt, localDateOf, type LocalDate } from '../shared/time.js';
import { isScheduled } from '../domain/schedule.js';
import { mustPunch } from './recipients.js';
import type { JobContext } from './types.js';

/** Phần `JobContext` mà làm mới bản ghi đọc: `BotDeps` đủ, nên module dữ liệu nền gọi được ngoài jobs. */
export type RefreshContext = Pick<
  JobContext,
  'config' | 'rules' | 'logger' | 'logwork' | 'employees' | 'leaves' | 'requests' | 'holidays' | 'swapWorkdays' | 'attendance'
>;

const COMPUTED: (keyof DayResult)[] = [
  'shift1Status',
  'shift2Status',
  'dailyCode',
  'lateMinutes',
  'earlyMinutes',
  'shortfallMinutes',
  'isCompensated',
];

/** Số bản ghi ghi song song: đủ nhanh mà không chiếm hết giới hạn request của Graph client. */
const WRITE_CONCURRENCY = 4;

const byDay = (personnelId: string, date: LocalDate) => `${personnelId}|${date}`;

function groupByDay<T>(items: T[], keyOf: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return map;
}

async function runAll(tasks: (() => Promise<unknown>)[], concurrency: number): Promise<unknown[]> {
  const errors: unknown[] = [];
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++]!;
      try {
        await task();
      } catch (e) {
        errors.push(e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return errors;
}

/** Dữ liệu một lần đọc hàng loạt cho [`from`, `to`]. */
export interface DayData {
  employees: Employee[];
  records: Map<string, AttendanceRecord>;
  leaves: Map<string, Leave[]>;
  requests: Map<string, HrRequest[]>;
  /** Lịch phủ [`from`, `to + 31`]. */
  calendar: WorkCalendar;
}

/** Nghỉ phép, đơn, ngày lễ của [`from`, `to`]: phần đầu vào của `computeDay` ngoài bản ghi. */
async function loadContext(ctx: RefreshContext, from: LocalDate, to: LocalDate) {
  const [leaves, requests, calendar] = await Promise.all([
    ctx.leaves.listInRange(from, to),
    ctx.requests.listInRange(from, to),
    loadCalendar(ctx, from, addDays(to, 31)),
  ]);
  return {
    leaves: groupByDay(leaves, (l) => byDay(l.personnelId, l.date)),
    requests: groupByDay(requests, (r) => byDay(r.personnelId, r.workDate)),
    calendar,
  };
}

export async function loadDays(ctx: RefreshContext, from: LocalDate, to: LocalDate): Promise<DayData> {
  const [employees, records, context] = await Promise.all([
    ctx.employees.list(),
    ctx.attendance.listInRange(from, to),
    loadContext(ctx, from, to),
  ]);
  return { employees, records: new Map(records.map((r) => [r.recordId, r])), ...context };
}

/** Khóa so sánh ngữ cảnh của một người một ngày; thứ tự phần tử không quan trọng. */
function contextKey(ctx: RefreshContext, data: DayData, e: Employee, date: LocalDate): string {
  const i = dayInputOf(ctx, data, e, date, new Date(0))(null);
  return JSON.stringify([[i.leaves, i.requests].map((xs) => xs.map((x) => JSON.stringify(x)).sort()), i.calendar]);
}

/** `DayInput` của một người một ngày; lịch cắt theo [`workDate`, `workDate + 31`] (G5). */
export function dayInputOf(ctx: RefreshContext, data: DayData, e: Employee, date: LocalDate, now: Date) {
  const end = addDays(date, 31);
  return (record: AttendanceRecord | null): DayInput => ({
    now,
    workDate: date,
    goLiveDate: ctx.config.goLiveDate,
    employee: e,
    record,
    leaves: data.leaves.get(byDay(e.personnelId, date)) ?? [],
    calendar: calendarWithin(data.calendar, date, end),
    requests: data.requests.get(byDay(e.personnelId, date)) ?? [],
    shifts: ctx.config.shifts,
  });
}

export interface RefreshScope {
  from: LocalDate;
  to: LocalDate;
  /** Chỉ làm mới cặp người, ngày thỏa điều kiện; bỏ trống là mọi người, mọi ngày. */
  only?: (personnelId: string, date: LocalDate) => boolean;
}

/**
 * Làm mới bản ghi của [`from`, `to`] (cắt tới hôm nay): đọc hàng loạt một lần, tính `computeDay` trong bộ nhớ,
 * chỉ `mutate` bản ghi mới hoặc có trường tính toán đổi. Bản ghi chỉ tạo mới cho người phải chấm công, vào
 * ngày làm việc đã tới giờ vào ca sáng; ngày không làm việc chỉ làm mới bản ghi đã có (Q12).
 * Một bản ghi ghi lỗi không chặn bản ghi khác; cuối lượt ném lỗi gộp. Trả số bản ghi đã ghi.
 *
 * Cả lô ghi sau một lần đọc, nên một đơn (vd `LATE_GRACE` được duyệt) hay nghỉ phép đổi trong lúc đó có thể bị
 * ghi đè bằng ngữ cảnh cũ. Ghi xong thì đọc lại nghỉ phép, đơn, ngày lễ của cả khoảng **một lần** và tính lại
 * bản ghi có ngữ cảnh đổi, tối đa `MAX_RECOMPUTE_PASSES` lượt như `writeDay` (`src/bot/day-write.ts`).
 */
export async function refreshRecords(ctx: RefreshContext, scope: RefreshScope, now: Date): Promise<number> {
  const today = localDateOf(now);
  const to = scope.to < today ? scope.to : today;
  const from = scope.from < ctx.config.goLiveDate ? ctx.config.goLiveDate : scope.from;
  if (from > to) return 0;
  const data = await loadDays(ctx, from, to);
  const pairs: { e: Employee; date: LocalDate }[] = [];

  for (let date = from; date <= to; date = addDays(date, 1)) {
    const working = ctx.rules.isWorkingDay(date, data.calendar);
    const started = now.getTime() >= instantAt(date, ctx.config.shifts.morning.start).getTime();
    for (const e of data.employees) {
      if (scope.only && !scope.only(e.personnelId, date)) continue;
      const existing = data.records.get(recordIdOf(date, e.personnelId));
      if (existing === undefined) {
        if (!started || !mustPunch(e, date, ctx.config.goLiveDate, working)) continue;
      } else {
        const result = ctx.rules.computeDay(dayInputOf(ctx, data, e, date, now)(existing));
        if (COMPUTED.every((f) => existing[f] === result[f])) continue;
      }
      pairs.push({ e, date });
    }
  }

  // `fn` thuần, đặt giá trị tuyệt đối, tính trên `current` mới nhất (design mục 5).
  const writeAll = async (list: typeof pairs, used: DayData) => {
    const written: typeof pairs = [];
    const errors = await runAll(
      list.map((p) => async () => {
        const input = dayInputOf(ctx, used, p.e, p.date, now);
        await ctx.attendance.mutate(recordIdOf(p.date, p.e.personnelId), (current) => {
          const base = current ?? emptyRecord(p.e, p.date);
          return { ...base, ...ctx.rules.computeDay(input(base)) };
        });
        written.push(p);
      }),
      WRITE_CONCURRENCY,
    );
    return { written, errors };
  };

  const first = await writeAll(pairs, data);
  await recomputeIfStale(ctx, first.written, data, { from, to }, now, writeAll);
  if (first.errors.length > 0) {
    throw new Error(`Làm mới ${first.errors.length}/${pairs.length} bản ghi lỗi, lỗi đầu: ${String(first.errors[0])}`);
  }
  return pairs.length;
}

/**
 * Đọc lại ngữ cảnh của cả khoảng một lần mỗi lượt (không đọc từng người); bản ghi vừa ghi mà ngữ cảnh đổi thì
 * ghi lại. Lỗi ở đây không làm hỏng lượt ghi đã xong: chỉ ghi log, lần làm mới sau tính lại.
 */
async function recomputeIfStale(
  ctx: RefreshContext,
  written: { e: Employee; date: LocalDate }[],
  data: DayData,
  range: { from: LocalDate; to: LocalDate },
  now: Date,
  writeAll: (list: typeof written, used: DayData) => Promise<{ written: typeof written; errors: unknown[] }>,
): Promise<void> {
  let pending = written;
  let used = data;
  try {
    for (let pass = 1; pending.length > 0; pass++) {
      const fresh: DayData = { ...used, ...(await loadContext(ctx, range.from, range.to)) };
      const stale = pending.filter((p) => contextKey(ctx, used, p.e, p.date) !== contextKey(ctx, fresh, p.e, p.date));
      if (stale.length === 0) return;
      if (pass > MAX_RECOMPUTE_PASSES) {
        ctx.logger.error('Ngữ cảnh ngày vẫn đổi sau số lượt tính lại tối đa', {
          from: range.from,
          to: range.to,
          records: stale.length,
          passes: MAX_RECOMPUTE_PASSES,
        });
        return;
      }
      used = fresh;
      pending = (await writeAll(stale, fresh)).written;
    }
  } catch (e) {
    ctx.logger.error('Không tính lại được bản ghi theo ngữ cảnh mới', { from: range.from, to: range.to, error: String(e) });
  }
}

/** Trạng thái đọc lại được (Q17): chưa có, `MISSING`. Các trạng thái còn lại không bị đè. */
const REREAD: (LogworkStatus | null)[] = [null, 'MISSING'];

/**
 * Đọc dòng logwork và đặt `LogworkStatus` cho người phải chấm công và phải logwork ngày `date`, khi trạng thái là
 * `null` hoặc `MISSING` (Q17, design mục 10): bản ghi không có Out chiều tự bấm vẫn có trạng thái trước khi job cuối ngày
 * xét ngày thiếu logwork. Chỉ cho ngày làm việc (`logworkStatusOf` không loại ngày nghỉ).
 */
export async function refreshLogwork(ctx: RefreshContext, date: LocalDate, now: Date): Promise<void> {
  const data = await loadDays(ctx, date, date);
  if (!ctx.rules.isWorkingDay(date, data.calendar)) return;
  const candidates = data.employees.filter((e) => {
    if (!isScheduled(e, date, ctx.config.goLiveDate) || !mustLogwork(e)) return false;
    return REREAD.includes(data.records.get(recordIdOf(date, e.personnelId))?.logworkStatus ?? null);
  });
  const reads = await Promise.all(candidates.map(async (e) => ({ e, daily: await ctx.logwork.getDailyLogwork(e, date) })));

  const tasks = reads.map(({ e, daily }) => () => {
    const input = dayInputOf(ctx, data, e, date, now);
    const { leaves, requests } = input(null);
    const status = ctx.rules.logworkStatusOf({ employee: e, daily, leaves, requests });
    const before = data.records.get(recordIdOf(date, e.personnelId));
    if (before !== undefined && before.logworkStatus === status && status !== 'LOGGED') return Promise.resolve();
    return ctx.attendance.mutate(recordIdOf(date, e.personnelId), (current) => {
      const base = current ?? { ...emptyRecord(e, date), ...ctx.rules.computeDay(input(null)) };
      // Handler có thể đã đặt `LOGGED`, `EXPLAINED` trong lúc đọc dòng logwork: không đè.
      if (current !== null && !REREAD.includes(current.logworkStatus)) return current;
      const clickUpTasks = daily.lines.length > 0 ? formatLogworkLines(date, daily.lines) : base.clickUpTasks;
      return { ...base, logworkStatus: status, clickUpTasks };
    });
  });
  const errors = await runAll(tasks, WRITE_CONCURRENCY);
  if (errors.length > 0) throw new Error(`Ghi LogworkStatus lỗi ${errors.length} bản ghi, lỗi đầu: ${String(errors[0])}`);
}
