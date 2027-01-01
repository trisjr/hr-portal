import { isWorkingDay, type WorkCalendar } from '../../shared/calendar.js';
import type { ShiftName } from '../../shared/model/attendance.js';
import type { ReportFigure, ReportSection, ReportTone } from '../../shared/ports/reports.js';
import { addDays, dayOfWeek, type LocalDate } from '../../shared/time.js';
import type { DayFact, PersonRef } from '../facts.js';
import { formatPercent } from '../format.js';
import { LABELS } from '../labels.js';
import { personOf, requiredShifts } from './day-status.js';
import { scheduledShifts, type RateValue } from './rates.js';
import type { LateItem, RepeatViolator } from './violations.js';

const C = LABELS.charts;

export type BreakdownSection = Extract<ReportSection, { kind: 'breakdown' }>;
export type RankingSection = Extract<ReportSection, { kind: 'ranking' }>;
export type MatrixSection = Extract<ReportSection, { kind: 'matrix' }>;

export const byName = (a: { fullName: string }, b: { fullName: string }) => a.fullName.localeCompare(b.fullName, 'vi');

const shiftName = (shift: ShiftName) => (shift === 'MORNING' ? LABELS.common.morning : LABELS.common.afternoon);

/** Nhãn ngắn của ngày, vd `Mon 30/11`. */
export function dayLabel(date: LocalDate): string {
  const [, month, day] = date.split('-');
  return `${C.weekdays[dayOfWeek(date) - 1]} ${day}/${month}`;
}

// ---------------------------------------------------------------------------
// Kỳ so sánh và figure của tỷ lệ
// ---------------------------------------------------------------------------

/** Fact của một kỳ (một ngày hoặc một tuần); `at` là khóa của kỳ. */
export interface Period<K> {
  at: K;
  facts: DayFact[];
}

export interface RatePeriod<K> {
  at: K;
  rate: RateValue;
}

/** `date` và các ngày làm việc theo `calendar` liền trước nó, cũ trước; `date` luôn là phần tử cuối, kể cả khi là ngày nghỉ. */
export function recentWorkdays(date: LocalDate, calendar: WorkCalendar, count = 5): LocalDate[] {
  const days: LocalDate[] = [date];
  for (let d = addDays(date, -1); days.length < count; d = addDays(d, -1)) {
    if (isWorkingDay(d, calendar)) days.unshift(d);
  }
  return days;
}

/** Nhóm fact theo ngày, theo thứ tự `dates`. */
export function periodsByDate(facts: DayFact[], dates: LocalDate[]): Period<LocalDate>[] {
  return dates.map((at) => ({ at, facts: facts.filter((f) => f.date === at) }));
}

export function ratePeriods<K>(periods: Period<K>[], rate: (facts: DayFact[]) => RateValue): RatePeriod<K>[] {
  return periods.map((p) => ({ at: p.at, rate: rate(p.facts) }));
}

/**
 * Figure của một tỷ lệ (thang 0..1, chưa có mục tiêu nên không có tone). Kỳ cuối là kỳ đang xem;
 * vạch so sánh là kỳ liền trước, chỉ có khi kỳ đó có dữ liệu.
 */
export function rateFigure<K>(periods: RatePeriod<K>[], name: (at: K) => string, prevLabel: string): ReportFigure {
  const current = periods[periods.length - 1];
  const previous = periods[periods.length - 2];
  const prevValue = previous?.rate.value ?? null;
  return {
    value: current?.rate.value ?? null,
    max: 1,
    ...(prevValue === null ? {} : { compare: { label: prevLabel, value: prevValue, display: formatPercent(prevValue) } }),
    trend: periods.map((p) => ({ label: name(p.at), value: p.rate.value, display: formatPercent(p.rate.value) })),
  };
}

/** Số đếm có meter `done` trên `total`; `total = 0` thì chưa có số (`value = null`). */
export function countFigure(done: number, total: number): ReportFigure {
  return total === 0 ? { value: null } : { value: done, max: total };
}

/** Chỉ số cảnh báo: dương thì đỏ, bằng 0 thì không có figure. */
export function alertFigure(count: number): { figure?: ReportFigure } {
  return count > 0 ? { figure: { value: count, tone: 'critical' } } : {};
}

// ---------------------------------------------------------------------------
// Cơ cấu ca và cơ cấu người
// ---------------------------------------------------------------------------

export interface ShiftMix {
  onTime: number;
  late: number;
  leave: number;
  holiday: number;
  missing: number;
  /** Ca chưa có trạng thái: đang mở hoặc đang chờ quyết. */
  open: number;
}

/** Đếm theo `status` của mọi ca theo lịch (bỏ ca `—`). */
export function shiftMix(facts: DayFact[]): ShiftMix {
  const mix: ShiftMix = { onTime: 0, late: 0, leave: 0, holiday: 0, missing: 0, open: 0 };
  for (const s of scheduledShifts(facts)) {
    switch (s.status) {
      case null:
        mix.open += 1;
        break;
      case 'ON_TIME':
        mix.onTime += 1;
        break;
      case 'LATE':
        mix.late += 1;
        break;
      case 'P':
      case 'Ô':
      case 'KL':
        mix.leave += 1;
        break;
      case 'L':
        mix.holiday += 1;
        break;
      case 'Ro':
        mix.missing += 1;
        break;
    }
  }
  return mix;
}

interface StackRow {
  label: string;
  values: number[];
  open: number;
}

function stacked(
  heading: string,
  parts: { label: string; tone: ReportTone }[],
  openLabel: string,
  rows: StackRow[],
  emptyText: string,
  summary: (total: number, items: string[]) => string,
): BreakdownSection {
  const total = rows.reduce((sum, r) => sum + r.values.reduce((a, b) => a + b, 0) + r.open, 0);
  if (total === 0) {
    return { kind: 'breakdown', heading, summary: emptyText, emptyText, parts, openLabel, rows: [] };
  }
  const items = [
    ...parts.map((p, i) => ({ label: p.label, n: rows.reduce((sum, r) => sum + (r.values[i] ?? 0), 0) })),
    { label: openLabel, n: rows.reduce((sum, r) => sum + r.open, 0) },
  ]
    .filter((x) => x.n > 0)
    .map((x) => `${x.n} ${x.label.toLowerCase()}`);
  return { kind: 'breakdown', heading, summary: summary(total, items), emptyText, parts, openLabel, rows };
}

/**
 * Cơ cấu ca: một hàng một thanh. Phần Holiday chỉ có khi ít nhất một hàng có ca `L`.
 * Không có ca nào thì `rows = []`.
 */
export function shiftBreakdown(heading: string, rows: { label: string; mix: ShiftMix }[]): BreakdownSection {
  const P = C.shiftParts;
  const withHoliday = rows.some((r) => r.mix.holiday > 0);
  const specs: { label: string; tone: ReportTone; of: (m: ShiftMix) => number }[] = [
    { label: P.onTime, tone: 'good', of: (m) => m.onTime },
    { label: P.late, tone: 'warning', of: (m) => m.late },
    { label: P.leave, tone: 'neutral', of: (m) => m.leave },
    ...(withHoliday ? [{ label: P.holiday, tone: 'neutral' as const, of: (m: ShiftMix) => m.holiday }] : []),
    { label: P.missing, tone: 'critical', of: (m) => m.missing },
  ];
  return stacked(
    heading,
    specs.map(({ label, tone }) => ({ label, tone })),
    C.shiftOpen,
    rows.map((r) => ({ label: r.label, values: specs.map((s) => s.of(r.mix)), open: r.mix.open })),
    C.noShifts,
    C.shiftsSummary,
  );
}

export interface MemberMix {
  onTime: number;
  late: number;
  leave: number;
  missing: number;
  /** Chưa có mốc In và chưa có ca nào thành `Ro`. */
  open: number;
}

/**
 * Mỗi người đúng một nhóm (người không có ca theo lịch nào thì bị bỏ):
 * không còn ca phải làm là Leave; có In ở ca phải làm là Late (có ca muộn) hoặc On time;
 * chưa có In và có ca `Ro` là Missing; còn lại là chưa có kết quả.
 */
export function memberMix(facts: DayFact[]): MemberMix {
  const mix: MemberMix = { onTime: 0, late: 0, leave: 0, missing: 0, open: 0 };
  for (const f of facts) {
    if (scheduledShifts([f]).length === 0) continue;
    const required = requiredShifts(f);
    if (required.length === 0) mix.leave += 1;
    else if (required.some((s) => s.hasIn)) {
      if (required.some((s) => s.hasIn && s.lateMinutes > 0)) mix.late += 1;
      else mix.onTime += 1;
    } else if (f.shifts.some((s) => s.status === 'Ro')) mix.missing += 1;
    else mix.open += 1;
  }
  return mix;
}

/** Cơ cấu người: một thanh. `emptyText` do báo cáo quyết (không có thành viên, hay không có ca). */
export function memberBreakdown(heading: string, label: string, mix: MemberMix, emptyText: string): BreakdownSection {
  const P = C.shiftParts;
  return stacked(
    heading,
    [
      { label: P.onTime, tone: 'good' },
      { label: P.late, tone: 'warning' },
      { label: P.leave, tone: 'neutral' },
      { label: P.missing, tone: 'critical' },
    ],
    C.memberOpen,
    [{ label, values: [mix.onTime, mix.late, mix.leave, mix.missing], open: mix.open }],
    emptyText,
    C.membersSummary,
  );
}

// ---------------------------------------------------------------------------
// Xếp hạng
// ---------------------------------------------------------------------------

function ranking(
  heading: string,
  emptyText: string,
  rows: RankingSection['rows'],
  summary: () => string,
): RankingSection {
  if (rows.length === 0) return { kind: 'ranking', heading, summary: emptyText, emptyText, rows };
  return { kind: 'ranking', heading, summary: summary(), emptyText, rows };
}

/** Đi muộn trong ngày: phút giảm dần; ca được ân hạn thì trung tính. */
export function lateRanking(heading: string, items: LateItem[], emptyText: string): RankingSection {
  const sorted = [...items].sort((a, b) => b.lateMinutes - a.lateMinutes || byName(a, b));
  return ranking(
    heading,
    emptyText,
    sorted.map((l) => ({
      label: l.fullName,
      value: l.lateMinutes,
      display: C.minutes(l.lateMinutes),
      note: C.shiftNote(shiftName(l.shift), l.graced),
      tone: l.graced ? 'neutral' : 'warning',
    })),
    () => C.lateSummary(sorted.length, sorted[0]!.lateMinutes),
  );
}

/** Người vi phạm lặp lại: số vi phạm giảm dần, rồi theo tên. */
export function violatorRanking(heading: string, violators: RepeatViolator[], emptyText: string): RankingSection {
  const sorted = [...violators].sort((a, b) => b.count - a.count || byName(a, b));
  return ranking(
    heading,
    emptyText,
    sorted.map((v) => ({ label: v.fullName, value: v.count, display: C.violations(v.count), tone: 'warning' })),
    () => C.repeatSummary(sorted.length, sorted[0]!.count),
  );
}

/** Mọi thành viên: số ca muộn cộng số ca về sớm giảm dần, rồi theo tên. */
export function memberRanking(
  heading: string,
  members: { person: PersonRef; late: number; early: number }[],
  emptyText: string,
): RankingSection {
  const sorted = [...members]
    .map((m) => ({ ...m, total: m.late + m.early }))
    .sort((a, b) => b.total - a.total || byName(a.person, b.person));
  return ranking(
    heading,
    emptyText,
    sorted.map((m) => ({
      label: m.person.fullName,
      value: m.total,
      display: C.memberDisplay(m.late, m.early),
      tone: m.total > 0 ? 'warning' : 'neutral',
    })),
    () => C.memberSummary(sorted.length, sorted.filter((m) => m.total > 0).length),
  );
}

// ---------------------------------------------------------------------------
// Lưới người × ngày × ca
// ---------------------------------------------------------------------------

export type GridCode = 'X' | 'P' | 'Ô' | 'KL' | 'L' | 'Ro' | 'PENDING';

export interface GridCell {
  code: GridCode;
  lateMinutes: number;
  graced: boolean;
}

export interface GridRow {
  person: PersonRef;
  /** Số ô `Ro` và số ca muộn của người đó, để sắp hàng. */
  missing: number;
  late: number;
  /** Theo thứ tự ngày rồi ca sáng, ca chiều. `null`: không tính công (người không còn trong hạn, ca ngoài phạm vi, ca chưa có mã). */
  cells: (GridCell | null)[];
}

export interface AttendanceGrid {
  dates: LocalDate[];
  /** Các ngày chưa tới của tuần, sau `dates`: chỉ thành cột trống. */
  upcoming: LocalDate[];
  rows: GridRow[];
}

/** Người nhiều ô `Ro` trước, rồi nhiều ca muộn, rồi theo tên. Chỉ tính các fact còn trong hạn. */
export function attendanceGrid(facts: DayFact[], dates: LocalDate[], upcoming: LocalDate[] = []): AttendanceGrid {
  const people = new Map<string, { person: PersonRef; days: Map<LocalDate, DayFact> }>();
  for (const f of facts) {
    if (!f.eligible) continue;
    const entry = people.get(f.personnelId) ?? { person: personOf(f), days: new Map() };
    entry.person = personOf(f);
    entry.days.set(f.date, f);
    people.set(f.personnelId, entry);
  }
  const rows = [...people.values()].map(({ person, days }): GridRow => {
    const cells = dates.flatMap((date) =>
      [0, 1].map((i): GridCell | null => {
        const s = days.get(date)?.shifts[i];
        if (s === undefined || s.cell === null || s.cell === '—') return null;
        return { code: s.cell, lateMinutes: s.lateMinutes, graced: s.graced };
      }),
    );
    return {
      person,
      missing: cells.filter((c) => c?.code === 'Ro').length,
      late: cells.filter((c) => c !== null && c.lateMinutes > 0).length,
      cells,
    };
  });
  rows.sort((a, b) => b.missing - a.missing || b.late - a.late || byName(a.person, b.person));
  return { dates, upcoming, rows };
}

type MatrixCell = NonNullable<MatrixSection['rows'][number]['cells'][number]>;

function gridCell(cell: GridCell, day: string, shift: string): MatrixCell {
  const M = C.cellMeaning;
  const title = (meaning: string) => C.cellTitle(day, shift, meaning);
  if (cell.code === 'X' && cell.lateMinutes > 0) {
    return {
      code: String(cell.lateMinutes),
      tone: cell.graced ? 'neutral' : 'warning',
      title: title(M.late(cell.lateMinutes, cell.graced)),
    };
  }
  switch (cell.code) {
    case 'X':
      return { code: 'X', tone: 'good', title: title(M.onTime) };
    case 'Ro':
      return { code: 'Ro', tone: 'critical', title: title(M.Ro) };
    case 'PENDING':
      return { code: C.pendingCode, tone: 'neutral', title: title(M.PENDING) };
    default:
      return { code: cell.code, tone: 'neutral', title: title(M[cell.code]) };
  }
}

export function gridSection(heading: string, grid: AttendanceGrid, emptyText: string): MatrixSection {
  const legend = C.legend.map((l) => ({ ...l }));
  const columns = [
    ...grid.dates.flatMap((date) => [
      { group: dayLabel(date), label: C.gridColumn.morning },
      { group: dayLabel(date), label: C.gridColumn.afternoon },
    ]),
    ...grid.upcoming.flatMap((date) => [
      { group: dayLabel(date), label: C.gridColumn.morning, upcoming: true },
      { group: dayLabel(date), label: C.gridColumn.afternoon, upcoming: true },
    ]),
  ];
  const upcomingCells: null[] = grid.upcoming.flatMap(() => [null, null]);
  if (grid.rows.length === 0) {
    return { kind: 'matrix', heading, summary: emptyText, emptyText, columns, rows: [], legend };
  }
  const rows = grid.rows.map((r) => ({
    label: r.person.fullName,
    cells: [
      ...r.cells.map((cell, i) => {
        if (cell === null) return null;
        const date = grid.dates[Math.floor(i / 2)]!;
        return gridCell(cell, dayLabel(date), i % 2 === 0 ? LABELS.common.morning : LABELS.common.afternoon);
      }),
      ...upcomingCells,
    ],
  }));
  const missing = grid.rows.reduce((sum, r) => sum + r.missing, 0);
  const late = grid.rows.reduce((sum, r) => sum + r.late, 0);
  return {
    kind: 'matrix',
    heading,
    summary: C.gridSummary(grid.rows.length, grid.dates.length, missing, late),
    emptyText,
    columns,
    rows,
    legend,
  };
}
