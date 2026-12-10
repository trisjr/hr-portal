// Decorator cache cho dữ liệu nền trên đường bấm (Q11, design mục 5, p1-decisions G2 và J).
import type { Employee } from '../shared/model/employee.js';
import type { Holiday, Leave, SwapWorkday } from '../shared/model/leave.js';
import type { Clock } from '../shared/ports/clock.js';
import type { BotStateRepo, EmployeeRepo, HolidayRepo, LeaveRepo, SwapWorkdayRepo } from '../shared/ports/repos.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import { firstDayOf, previousMonthOf } from './schedule.js';

export interface CachedRepos {
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo;
  swapWorkdays: SwapWorkdayRepo;
  botState: BotStateRepo;
}

export interface RepoCache extends CachedRepos {
  /**
   * Đọc lại `HR_Employees`, `HR_Leaves`, `HR_Holidays` và Ngày làm thay từ repo gốc. Lỗi thì giữ cache cũ
   * và reject. Các lượt gọi chồng nhau chạy lần lượt, lượt sau luôn đọc sau lượt trước.
   */
  refresh(): Promise<void>;
}

/** Khoảng ngày cache phủ, tính lúc làm mới: [đầu tháng trước, hôm nay + 62]. */
const COVER_AHEAD_DAYS = 62;

interface Snapshot {
  from: LocalDate;
  to: LocalDate;
  employees: Employee[];
  leaves: Leave[];
  holidays: Holiday[];
  swapWorkdays: SwapWorkday[];
}

const copy = <T>(v: T): T => structuredClone(v);
const within = (date: LocalDate, from: LocalDate, to: LocalDate) => date >= from && date <= to;

/**
 * Bọc `EmployeeRepo`, `LeaveRepo`, `HolidayRepo`, `SwapWorkdayRepo`. Chưa làm mới lần nào, hoặc khoảng ngày được hỏi vượt khoảng
 * phủ, thì đọc repo gốc. Nhật ký thẻ (`getCard`, `putCard`, `listCards`) luôn đi thẳng repo gốc.
 */
export function createRepoCache(inner: CachedRepos, clock: Clock): RepoCache {
  let snapshot: Snapshot | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  async function load(): Promise<void> {
    const today = localDateOf(clock.now());
    const from = firstDayOf(previousMonthOf(today));
    const to = addDays(today, COVER_AHEAD_DAYS);
    const [employees, leaves, holidays, swapWorkdays] = await Promise.all([
      inner.employees.list(),
      inner.leaves.listInRange(from, to),
      inner.holidays.listInRange(from, to),
      inner.swapWorkdays.listInRange(from, to),
    ]);
    snapshot = { from, to, employees, leaves, holidays, swapWorkdays };
  }

  const covers = (s: Snapshot | null, from: LocalDate, to: LocalDate): s is Snapshot =>
    s !== null && from >= s.from && to <= s.to;

  return {
    refresh() {
      const run = chain.then(load, load);
      chain = run.catch(() => undefined);
      return run;
    },
    employees: {
      list: () => (snapshot ? Promise.resolve(copy(snapshot.employees)) : inner.employees.list()),
    },
    leaves: {
      listInRange(from, to) {
        const s = snapshot;
        if (!covers(s, from, to)) return inner.leaves.listInRange(from, to);
        return Promise.resolve(copy(s.leaves.filter((l) => within(l.date, from, to))));
      },
    },
    holidays: {
      listInRange(from, to) {
        const s = snapshot;
        if (!covers(s, from, to)) return inner.holidays.listInRange(from, to);
        return Promise.resolve(copy(s.holidays.filter((h) => within(h.date, from, to))));
      },
    },
    swapWorkdays: {
      listInRange(from, to) {
        const s = snapshot;
        if (!covers(s, from, to)) return inner.swapWorkdays.listInRange(from, to);
        return Promise.resolve(copy(s.swapWorkdays.filter((x) => within(x.date, from, to))));
      },
    },
    botState: {
      getCard: (key) => inner.botState.getCard(key),
      putCard: (entry) => inner.botState.putCard(entry),
      listCards: (workDate) => inner.botState.listCards(workDate),
    },
  };
}
