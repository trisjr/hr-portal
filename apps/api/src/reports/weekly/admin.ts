import type { LeaveType } from '../../shared/model/leave.js';
import type { ReportDocument } from '../../shared/ports/reports.js';
import type { IsoWeek, LocalDate } from '../../shared/time.js';
import { isEligible } from '../../shared/model/employee.js';
import { formatDate } from '../../shared/format.js';
import { formatNumber, formatPercent, formatWeek } from '../format.js';
import type { WeeklyInput } from '../input.js';
import { LABELS } from '../labels.js';
import {
  alertFigure,
  attendanceGrid,
  gridSection,
  dayLabel,
  rateFigure,
  ratePeriods,
  shiftBreakdown,
  shiftMix,
  violatorRanking,
  type AttendanceGrid,
  type RatePeriod,
  type ShiftMix,
} from '../metrics/charts.js';
import { attendanceRate, onTimeRate, scheduledShifts, type RateValue } from '../metrics/rates.js';
import { pendingApprovals, pendingFor, type PendingItem } from '../metrics/pending.js';
import { personnelChanges, type PersonnelChange } from '../metrics/personnel.js';
import {
  repeatViolators,
  roShiftsOf,
  type RepeatViolator,
  type RoShiftItem,
} from '../metrics/violations.js';
import { auditCounts, leaveDays, proxyLogsOf, reportDates, upcomingDates, weekPeriods, type AuditCounts } from './common.js';

const L = LABELS.adminWeekly;

export interface AdminWeeklyData {
  week: IsoWeek;
  activeCount: number;
  attendance: RateValue & { openShifts: number };
  onTime: RateValue;
  /** 3 tuần, cũ trước, tuần đang báo cáo ở cuối. */
  attendanceTrend: RatePeriod<IsoWeek>[];
  onTimeTrend: RatePeriod<IsoWeek>[];
  byDay: { date: LocalDate; mix: ShiftMix }[];
  grid: AttendanceGrid;
  changes: PersonnelChange;
  checkIns: number;
  checkOuts: number;
  fullDays: number;
  missingShifts: number;
  late: number;
  early: number;
  shortfallMinutes: number;
  leaves: Record<LeaveType, number>;
  missing: RoShiftItem[];
  audit: AuditCounts;
  adjustments: { cases: number; byActor: Record<string, number> };
  backlog: PendingItem[];
  repeatViolators: RepeatViolator[];
}

export function adminWeeklyData(input: WeeklyInput): AdminWeeklyData {
  const { dataset, ctx, week } = input;
  const dates = reportDates(dataset, week, ctx.now);
  const periods = weekPeriods(input, week);
  const facts = periods[periods.length - 1]!.facts;
  const shifts = scheduledShifts(facts);
  const lastDate = dates[dates.length - 1];

  const missing = roShiftsOf(facts);
  const inWeek = new Set(dates);
  const requests = dataset.requests.filter((r) => inWeek.has(r.workDate));

  const names = new Map(dataset.employees.map((e) => [e.personnelId, e.fullName]));
  const proxy = proxyLogsOf(dataset.logs, week, ctx.now);
  const byActor: Record<string, Set<string>> = {};
  for (const log of proxy) {
    const actor = names.get(log.actor) ?? log.actor;
    (byActor[actor] ??= new Set()).add(log.recordId);
  }

  return {
    week,
    activeCount: lastDate === undefined ? 0 : dataset.employees.filter((e) => isEligible(e, lastDate)).length,
    attendance: attendanceRate(facts),
    onTime: onTimeRate(facts),
    attendanceTrend: ratePeriods(periods, attendanceRate),
    onTimeTrend: ratePeriods(periods, onTimeRate),
    byDay: dates.map((date) => ({ date, mix: shiftMix(facts.filter((f) => f.date === date)) })),
    grid: attendanceGrid(facts, dates, upcomingDates(dataset, week, ctx.now)),
    changes: personnelChanges(facts, dataset.employees, dates),
    checkIns: shifts.filter((s) => s.hasIn).length,
    checkOuts: shifts.filter((s) => s.hasOut).length,
    fullDays: facts.filter((f) =>
      f.shifts.every((s) => s.status === 'ON_TIME' || s.status === 'LATE'),
    ).length,
    missingShifts: missing.length,
    late: shifts.filter((s) => s.lateMinutes > 0).length,
    early: shifts.filter((s) => s.earlyMinutes > 0).length,
    shortfallMinutes: facts.reduce((sum, f) => sum + f.shortfallMinutes, 0),
    leaves: leaveDays(facts),
    missing,
    audit: auditCounts(requests),
    adjustments: {
      cases: new Set(proxy.map((l) => l.recordId)).size,
      byActor: Object.fromEntries(Object.entries(byActor).map(([actor, ids]) => [actor, ids.size])),
    },
    backlog: pendingFor({ role: 'Admin' }, pendingApprovals(dataset)),
    repeatViolators: repeatViolators(facts),
  };
}

const metric = (label: string, value: number | string) => ({ label, value: String(value) });

export function renderAdminWeekly(data: AdminWeeklyData): ReportDocument {
  const H = L.headings;
  const M = L.metric;
  const T = LABELS.common.leaveType;
  return {
    title: L.title(formatWeek(data.week)),
    sections: [
      {
        kind: 'metrics',
        heading: H.personnel,
        items: [
          metric(M.active, data.activeCount),
          metric(M.joined, data.changes.joined.length),
          metric(M.left, data.changes.left.length),
          metric(M.transferred, data.changes.transferred.length),
        ],
      },
      {
        kind: 'metrics',
        heading: H.rates,
        items: [
          {
            label: M.attendanceRate,
            value: LABELS.common.attendanceDetail(
              formatPercent(data.attendance.value),
              data.attendance,
              data.attendance.openShifts,
            ),
            figure: rateFigure(data.attendanceTrend, formatWeek, LABELS.charts.prevWeek),
          },
          {
            label: M.onTimeRate,
            value: LABELS.common.rateDetail(data.onTime, formatPercent(data.onTime.value)),
            figure: rateFigure(data.onTimeTrend, formatWeek, LABELS.charts.prevWeek),
          },
        ],
      },
      {
        kind: 'metrics',
        heading: H.attendance,
        items: [
          metric(M.checkIns, data.checkIns),
          metric(M.checkOuts, data.checkOuts),
          metric(M.fullDays, data.fullDays),
          { ...metric(M.missingShifts, data.missingShifts), ...alertFigure(data.missingShifts) },
        ],
      },
      {
        kind: 'metrics',
        heading: H.compliance,
        items: [metric(M.late, data.late), metric(M.early, data.early), metric(M.shortfall, data.shortfallMinutes)],
      },
      {
        kind: 'metrics',
        heading: H.leaves,
        items: (['P', 'KL', 'Ô'] as const).map((t) => metric(T[t], formatNumber(data.leaves[t]))),
      },
      shiftBreakdown(
        H.byDay,
        data.byDay.map((d) => ({ label: dayLabel(d.date), mix: d.mix })),
      ),
      violatorRanking(H.repeat, data.repeatViolators, L.emptyText.repeat),
      gridSection(H.grid, data.grid, L.emptyText.noAttendance),
      {
        kind: 'list',
        heading: H.backlog,
        emptyText: L.emptyText.backlog,
        items: data.backlog.map((p) => ({
          text: L.backlogLine(p.requesterName, LABELS.common.requestType[p.request.type], formatDate(p.request.workDate)),
          approvalRequestId: p.request.requestId,
        })),
      },
      {
        kind: 'metrics',
        heading: H.audit,
        items: [metric(M.approved, data.audit.approved), metric(M.rejected, data.audit.rejected), metric(M.pending, data.audit.pending)],
      },
      {
        kind: 'metrics',
        heading: H.adjustments,
        items: [
          metric(M.cases, data.adjustments.cases),
          ...Object.entries(data.adjustments.byActor).map(([actor, n]) => metric(actor, n)),
        ],
      },
    ],
  };
}
