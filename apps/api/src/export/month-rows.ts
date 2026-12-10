import type { AttendanceRules, ShiftConfig } from '../shared/ports/attendance-rules.js';
import type { ReportDataset } from '../shared/ports/reports.js';
import { datasetCalendar } from '../reports/dataset-loader.js';
import { isWeekend, type WorkCalendar } from '../shared/calendar.js';
import { localDateOf, parseLocalDate, type LocalDate } from '../shared/time.js';
import { buildFacts, type DayFact } from '../reports/facts.js';
import { isCounted } from '../shared/model/employee.js';
import { daysOfMonth, firstDayOf, lastDayOf, type MonthRef } from '../reports/weeks.js';
import {
  cellKey,
  type DetailRow,
  type ExcelCell,
  type MonthRows,
  type PendingShift,
  type SummaryRow,
} from './columns.js';

export interface MonthRowsInput {
  dataset: ReportDataset;
  month: MonthRef;
  now: Date;
  rules: AttendanceRules;
  shifts: ShiftConfig;
  goLiveDate: LocalDate;
}

/** Ngày công trong mã bản ghi chấm công (`ATT-…`) hoặc mã đơn (`REQ-…`, log Admin xử lý và mở lại). */
function dateOfRecordId(recordId: string): LocalDate | null {
  const m = /^(?:ATT|REQ)-(\d{4})(\d{2})(\d{2})-/.exec(recordId);
  if (!m) return null;
  try {
    return parseLocalDate(`${m[1]}-${m[2]}-${m[3]}`);
  } catch {
    return null;
  }
}

/**
 * Ô của một ca. Mã lấy từ `cell` của `describeDay`, không tự suy. Ngày trước `GoLiveDate` luôn là `—`,
 * kể cả cuối tuần. Từ `GoLiveDate` trở đi: cuối tuần trống; ngày chưa tới (sau hôm nay giờ VN) trống;
 * ca đang mở của hôm nay (hoặc ngày trước mà vẫn chưa có mã) là `PENDING`.
 */
function excelCell(fact: DayFact, shiftIndex: 0 | 1, today: LocalDate, goLiveDate: LocalDate, calendar: WorkCalendar): ExcelCell {
  const weekend = isWeekend(fact.date, calendar);
  if (fact.date < goLiveDate) return { code: '—', weekend };
  if (weekend || fact.date > today) return { code: null, weekend };
  const cell = fact.shifts[shiftIndex].cell;
  return { code: cell === null || cell === 'PENDING' ? 'Pending' : cell, weekend };
}

export function buildMonthRows(input: MonthRowsInput): MonthRows {
  const { dataset, month, now, rules, shifts, goLiveDate } = input;
  const first = firstDayOf(month);
  const last = lastDayOf(month);
  const dates = daysOfMonth(month);
  const today = localDateOf(now);
  const calendar = datasetCalendar(dataset);

  // Người có dòng: phải chấm công, không phải `Active = Không` thiếu EndDate, còn hạn ít nhất một ngày.
  const people = dataset.employees
    .filter((e) => isCounted(e) && e.startDate <= last && (e.endDate === null || e.endDate >= first))
    .sort((a, b) => {
      if (a.unit === null && b.unit !== null) return 1;
      if (a.unit !== null && b.unit === null) return -1;
      return (a.unit?.name ?? '').localeCompare(b.unit?.name ?? '') || a.personnelId.localeCompare(b.personnelId);
    });

  const facts = buildFacts({
    dataset,
    dates,
    ctx: { now, goLiveDate },
    rules,
    shifts,
  });
  const byPerson = new Map<string, DayFact[]>();
  for (const f of facts) {
    const list = byPerson.get(f.personnelId);
    if (list) list.push(f);
    else byPerson.set(f.personnelId, [f]);
  }

  const summary: SummaryRow[] = [];
  const detail: DetailRow[] = [];
  const pendingShifts: PendingShift[] = [];

  for (const e of people) {
    const days = byPerson.get(e.personnelId) ?? [];
    const cells: Record<string, ExcelCell> = {};
    const shiftsOf = { X: 0, P: 0, 'Ô': 0, KL: 0, L: 0, Ro: 0 };
    let lateCount = 0;
    let shortfallMinutes = 0;
    let compensatedCount = 0;

    for (const fact of days) {
      const day = Number(fact.date.slice(8));
      for (const index of [0, 1] as const) {
        const shift = fact.shifts[index];
        const cell = excelCell(fact, index, today, goLiveDate, calendar);
        cells[cellKey(day, shift.shift)] = cell;
        if (cell.code === 'Pending') pendingShifts.push({ person: e.fullName, date: fact.date, shift: shift.shift });
        if (cell.code !== null && cell.code !== 'Pending' && cell.code !== '—') shiftsOf[cell.code] += 1;
        if (shift.cell !== '—' && shift.lateMinutes > 0) lateCount += 1;
      }
      shortfallMinutes += fact.shortfallMinutes;
      if (fact.isCompensated) compensatedCount += 1;
    }

    const half = (n: number) => n * 0.5;
    summary.push({
      personnelId: e.personnelId,
      fullName: e.fullName,
      unit: e.unit?.name ?? null,
      totalWork: half(shiftsOf.X),
      x: half(shiftsOf.X),
      p: half(shiftsOf.P),
      sick: half(shiftsOf['Ô']),
      kl: half(shiftsOf.KL),
      l: half(shiftsOf.L),
      ro: half(shiftsOf.Ro),
      lateCount,
      shortfallMinutes,
      deduction: rules.monthlyDeduction(shortfallMinutes),
      compensatedCount,
    });
    detail.push({ personnelId: e.personnelId, fullName: e.fullName, unit: e.unit?.name ?? null, cells });
  }

  // Log lọc theo ngày của bản ghi bị sửa (từ recordId), không theo thời điểm sửa, để không sót
  // log duyệt muộn sang tháng sau (design 12).
  const logs = dataset.logs
    .filter((l) => {
      const date = dateOfRecordId(l.recordId);
      return date !== null && date >= first && date <= last;
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const requests = dataset.requests
    .filter((r) => r.workDate >= first && r.workDate <= last)
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.requestId.localeCompare(b.requestId));

  return { summary, detail, pendingShifts, logs, requests, daysInMonth: dates.length };
}
