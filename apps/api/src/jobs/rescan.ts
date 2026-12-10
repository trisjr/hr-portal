// Quét `HR_Leaves`, `HR_Holidays`, Ngày làm thay và tính lại đúng người, đúng ngày (design mục 5, Q7, Q14, p1-decisions B15, J).
import type { Holiday, Leave, SwapWorkday } from '../shared/model/leave.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import { refreshRecords } from './refresh.js';
import { calendarWindow, openRange } from './schedule.js';
import type { JobContext } from './types.js';

interface LeaveSnapshot {
  leaves: Map<string, Leave>;
  holidays: Map<string, Holiday>;
  swapWorkdays: Map<string, SwapWorkday>;
}

/** Ngày lễ hoặc Ngày làm thay `H` đổi thì tính lại các ngày từ `H − 31` tới `H` (G5, Q14). */
const CALENDAR_REACH_DAYS = 31;

function leaveKey(l: Leave): string {
  return `${l.personnelId}|${l.date}|${l.type}|${l.half}`;
}

/** Ngày của các mục thêm, xóa hoặc dời ngày giữa hai lần quét; đổi tên không tính. */
function changedDates<T extends { date: LocalDate }>(prev: Map<string, T>, next: Map<string, T>, into: Set<LocalDate>): void {
  for (const [id, x] of next) {
    const old = prev.get(id);
    if (old === undefined || old.date !== x.date) {
      into.add(x.date);
      if (old) into.add(old.date);
    }
  }
  for (const [id, x] of prev) if (!next.has(id)) into.add(x.date);
}

/** Cặp người, ngày bị ảnh hưởng và các ngày lễ, Ngày làm thay bị đổi giữa hai lần quét. */
function diff(prev: LeaveSnapshot, next: LeaveSnapshot) {
  const people = new Set<string>();
  const calendarDates = new Set<LocalDate>();
  for (const [id, l] of next.leaves) {
    const old = prev.leaves.get(id);
    if (old === undefined || leaveKey(old) !== leaveKey(l)) {
      people.add(`${l.personnelId}|${l.date}`);
      if (old) people.add(`${old.personnelId}|${old.date}`);
    }
  }
  for (const [id, l] of prev.leaves) if (!next.leaves.has(id)) people.add(`${l.personnelId}|${l.date}`);
  changedDates(prev.holidays, next.holidays, calendarDates);
  changedDates(prev.swapWorkdays, next.swapWorkdays, calendarDates);
  return { people, calendarDates: [...calendarDates] };
}

/**
 * Snapshot chỉ nằm trong bộ nhớ. Lần quét đầu (hoặc `full`) tính lại toàn bộ khoảng ngày còn mở. Quét hoặc tính
 * lại lỗi thì giữ snapshot cũ và reject, để lần sau so lại từ snapshot cũ và nơi gọi (trang xuất công) biết lỗi (Q7).
 */
export class Rescanner {
  private snapshot: LeaveSnapshot | null = null;

  constructor(private readonly ctx: JobContext) {}

  async rescan(opts: { full: boolean }): Promise<void> {
    const ctx = this.ctx;
    await ctx.refreshCache();
    const now = ctx.clock.now();
    const today = localDateOf(now);
    const hw = calendarWindow(now);
    const [holidayList, swapWorkdayList] = await Promise.all([
      ctx.holidays.listInRange(hw.from, hw.to),
      ctx.swapWorkdays.listInRange(hw.from, hw.to),
    ]);
    const range = openRange(now, ctx.config.goLiveDate);
    const leaves = await ctx.leaves.listInRange(range.from, range.to);
    // Quét ngày lễ, Ngày làm thay tới hôm nay + 31 (Q14), lọc theo khoảng còn mở ở đầu dưới.
    const reach = <T extends { id: string; date: LocalDate }>(list: T[]) =>
      new Map(list.filter((x) => x.date >= range.from && x.date <= addDays(today, CALENDAR_REACH_DAYS)).map((x) => [x.id, x]));
    const next: LeaveSnapshot = {
      leaves: new Map(leaves.map((l) => [l.id, l])),
      holidays: reach(holidayList),
      swapWorkdays: reach(swapWorkdayList),
    };

    if (this.snapshot === null || opts.full) {
      await refreshRecords(ctx, range, now);
    } else {
      const { people, calendarDates: changed } = diff(this.snapshot, next);
      const everyoneFrom = changed.length === 0 ? null : changed.map((h) => addDays(h, -CALENDAR_REACH_DAYS)).sort()[0]!;
      const everyoneTo = changed.length === 0 ? null : [...changed].sort().at(-1)!;
      const touched = (pid: string, date: LocalDate) =>
        people.has(`${pid}|${date}`) || (everyoneFrom !== null && date >= everyoneFrom && date <= everyoneTo!);
      const dates = [...[...people].map((p) => p.split('|')[1] as LocalDate), ...(everyoneFrom ? [everyoneFrom, everyoneTo!] : [])];
      if (dates.length > 0) {
        dates.sort();
        const from = dates[0]! < range.from ? range.from : dates[0]!;
        await refreshRecords(ctx, { from, to: dates.at(-1)!, only: touched }, now);
      }
    }
    this.snapshot = next;
  }
}
