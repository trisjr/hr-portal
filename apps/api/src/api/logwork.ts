import type { LogworkDayDto, LogworkMonthDto, LogworkPersonDto } from '@hr-portal/contract';
import { logworkDayBlock } from '../bot/handlers/logwork.js';
import { isFullDayLeave } from '../jobs/recipients.js';
import { firstDayOf, lastDayOf, monthClosesAt } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import { loadCalendar } from '../shared/calendar.js';
import { mayLogwork, mustLogwork, type Employee } from '../shared/model/employee.js';
import { sameUnit } from '../shared/model/unit.js';
import { activeProjectOptions, type LogworkEntry } from '../shared/model/logwork.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { proxyLabel } from './admin.js';
import { logworkDraftDto, logworkEntryDto } from './serialize.js';

const pad = (n: number) => String(n).padStart(2, '0');

/** Tháng `YYYY-MM` trên đường dẫn; sai định dạng, hay năm ngoài 2000–2099 (hàm ngày và Postgres không tính được mọi năm), thì `null`. */
export function parseMonth(s: string): MonthRef | null {
  const m = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(s);
  return m === null ? null : { year: Number(m[1]), month: Number(m[2]) };
}

/**
 * Người xem `viewer` đọc được logwork của `target` (#60): của chính mình; Admin và CEO đọc mọi người; Head đọc người cùng
 * Unit. Không ai ghi logwork của người khác (router chặn).
 */
export function canReadLogwork(viewer: Employee, target: Employee): boolean {
  if (viewer.personnelId === target.personnelId) return true;
  if (viewer.role === 'Admin' || viewer.role === 'CEO') return true;
  return viewer.role === 'Head' && viewer.unit !== null && sameUnit(target.unit, viewer.unit);
}

/** Bộ chọn người của trang Logwork: chính `viewer` và người được nhập logwork mà `viewer` đọc được, sắp theo mã. */
export async function logworkPeople(deps: SiteDeps, viewer: Employee): Promise<LogworkPersonDto[]> {
  return (await deps.employees.list())
    .filter(
      (e) =>
        e.personnelId === viewer.personnelId || (mayLogwork(e) && canReadLogwork(viewer, e)),
    )
    .sort((a, b) => (a.personnelId < b.personnelId ? -1 : a.personnelId > b.personnelId ? 1 : 0))
    .map((e) => ({ personnelId: e.personnelId, label: proxyLabel(e) }));
}

/** Một ngày nhập logwork của `employee` kèm các dòng của ngày đó theo giờ. */
export interface LogworkDayLines {
  date: LocalDate;
  onLeave: boolean;
  entries: LogworkEntry[];
}

/**
 * Các ngày nhập logwork (`logworkDayBlock`) của `employee` trong [`from`, `until`] tính tới hôm nay lúc `now`, cũ nhất
 * trước, kèm dòng của từng ngày. Người không được nhập logwork thì rỗng.
 */
export async function logworkDays(
  deps: SiteDeps,
  employee: Employee,
  from: LocalDate,
  until: LocalDate,
  now: Date,
): Promise<LogworkDayLines[]> {
  if (!mayLogwork(employee)) return [];
  const today = localDateOf(now);
  const to = until < today ? until : today;
  if (to < from) return [];
  const pid = employee.personnelId;
  const [calendar, leaves, requests, entries] = await Promise.all([
    loadCalendar(deps, from, to),
    deps.leaves.listInRange(from, to),
    deps.requests.listInRange(from, to),
    deps.logworkEntries.listRange(pid, from, to),
  ]);
  const byDate = new Map<LocalDate, LogworkEntry[]>();
  for (const e of entries) byDate.set(e.workDate, [...(byDate.get(e.workDate) ?? []), e]);

  const days: LogworkDayLines[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (logworkDayBlock(employee, date, { today, calendar, config: deps.config, rules: deps.rules }) === null) {
      days.push({ date, onLeave: isFullDayLeave(leaves, requests, pid, date), entries: byDate.get(date) ?? [] });
    }
  }
  return days;
}

/**
 * Trang Logwork của `employee` cho tháng `month` lúc `now` (#59): các ngày nhập logwork của tháng (`logworkDayBlock`),
 * mới nhất trước, kèm dòng của từng ngày. Qua giờ chốt công của tháng thì `closed`: trang chỉ xem. `o.owner`: người xem
 * là chính `employee`; chỉ khi đó trang kèm mọi bản nháp logwork của người đó, không theo tháng (ADR 0011).
 */
export async function logworkMonth(
  deps: SiteDeps,
  employee: Employee,
  month: MonthRef,
  now: Date,
  o: { owner: boolean },
): Promise<LogworkMonthDto> {
  const closesAt = monthClosesAt(month);
  const base = {
    month: `${month.year}-${pad(month.month)}`,
    person: { personnelId: employee.personnelId, fullName: employee.fullName },
    closesAt: closesAt.toISOString(),
    closed: now >= closesAt,
  };
  if (!mayLogwork(employee)) return { ...base, required: mustLogwork(employee), projects: [], days: [], drafts: [] };

  const [lines, drafts, projects] = await Promise.all([
    logworkDays(deps, employee, firstDayOf(month), lastDayOf(month), now),
    o.owner ? deps.logworkDrafts.list(employee.personnelId) : Promise.resolve([]),
    deps.logworkProjects.list(),
  ]);
  const days: LogworkDayDto[] = lines.map((d) => ({ ...d, entries: d.entries.map(logworkEntryDto) }));
  return {
    ...base,
    required: mustLogwork(employee),
    projects: activeProjectOptions(projects),
    days: days.reverse(),
    drafts: drafts.map(logworkDraftDto),
  };
}
