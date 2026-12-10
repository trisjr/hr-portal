import type { LeaveType } from '../../shared/model/leave.js';
import { sameUnit, type Unit } from '../../shared/model/unit.js';
import type { ReportDocument } from '../../shared/ports/reports.js';
import type { IsoWeek, LocalDate } from '../../shared/time.js';
import { headUnitOf } from '../daily/head.js';
import type { PersonRef } from '../facts.js';
import { formatNumber, formatPercent, formatWeek } from '../format.js';
import type { WeeklyInput } from '../input.js';
import { LABELS } from '../labels.js';
import {
  attendanceGrid,
  dayLabel,
  gridSection,
  memberRanking,
  rateFigure,
  ratePeriods,
  shiftBreakdown,
  shiftMix,
  violatorRanking,
  type AttendanceGrid,
  type RatePeriod,
  type ShiftMix,
} from '../metrics/charts.js';
import { personOf } from '../metrics/day-status.js';
import { logworkLinesByPerson } from '../metrics/logwork.js';
import { pendingApprovals, pendingFor } from '../metrics/pending.js';
import { attendanceRate, onTimeRate, scheduledShifts, type RateValue } from '../metrics/rates.js';
import { repeatViolators, type RepeatViolator } from '../metrics/violations.js';
import { auditCounts, leaveDays, reportDates, upcomingDates, weekPeriods, type AuditCounts } from './common.js';

const L = LABELS.headWeekly;

export interface HeadWeeklyData {
  week: IsoWeek;
  unit: Unit;
  members: number;
  attendance: RateValue;
  onTime: RateValue;
  /** 3 tuần, cũ trước, tuần đang báo cáo ở cuối, trên fact của Unit. */
  attendanceTrend: RatePeriod<IsoWeek>[];
  onTimeTrend: RatePeriod<IsoWeek>[];
  byDay: { date: LocalDate; mix: ShiftMix }[];
  grid: AttendanceGrid;
  perMember: { person: PersonRef; late: number; early: number }[];
  leaves: Record<LeaveType, number>;
  audit: AuditCounts;
  repeatViolators: RepeatViolator[];
  /** Số dòng logwork trong tuần của người đang thuộc Unit. */
  logworkLines: number;
  actionItems: string[];
}

export function headWeeklyData(input: WeeklyInput): HeadWeeklyData {
  const { audience, dataset, ctx, week } = input;
  const unit = headUnitOf(audience);
  const periods = weekPeriods(input, week);
  const facts = periods[periods.length - 1]!.facts;
  const dateList = reportDates(dataset, week, ctx.now);
  const dates = new Set(dateList);

  // Chỉ tính đơn của người đó vào đúng ngày họ thuộc Unit này.
  const inScope = new Set(facts.map((f) => `${f.personnelId}|${f.date}`));
  const requests = dataset.requests.filter(
    (r) => dates.has(r.workDate) && inScope.has(`${r.personnelId}|${r.workDate}`),
  );

  const people = new Map<string, PersonRef>();
  for (const f of facts) people.set(f.personnelId, personOf(f));
  const perMember = [...people.values()].map((person) => {
    const shifts = scheduledShifts(facts.filter((f) => f.personnelId === person.personnelId));
    return {
      person,
      late: shifts.filter((s) => s.lateMinutes > 0).length,
      early: shifts.filter((s) => s.earlyMinutes > 0).length,
    };
  });

  const linesByPerson = logworkLinesByPerson(dataset.logwork, week);
  let logworkLines = 0;
  for (const e of dataset.employees) {
    if (sameUnit(e.unit, unit)) logworkLines += linesByPerson.get(e.personnelId) ?? 0;
  }

  const repeat = repeatViolators(facts);
  const pending = pendingFor(audience, pendingApprovals(dataset));

  return {
    week,
    unit,
    members: people.size,
    attendance: attendanceRate(facts),
    onTime: onTimeRate(facts),
    attendanceTrend: ratePeriods(periods, attendanceRate),
    onTimeTrend: ratePeriods(periods, onTimeRate),
    byDay: dateList.map((date) => ({ date, mix: shiftMix(facts.filter((f) => f.date === date)) })),
    grid: attendanceGrid(facts, dateList, upcomingDates(dataset, week, ctx.now)),
    perMember,
    leaves: leaveDays(facts),
    audit: auditCounts(requests),
    repeatViolators: repeat,
    logworkLines,
    actionItems: [
      ...pending.map((p) => L.actionPending(p.requesterName, LABELS.common.requestType[p.request.type])),
      ...repeat.map((v) => L.actionRepeat(v.fullName)),
    ],
  };
}

const item = (text: string) => ({ text, approvalRequestId: null });
const metric = (label: string, value: number | string) => ({ label, value: String(value) });

export function renderHeadWeekly(data: HeadWeeklyData): ReportDocument {
  const H = L.headings;
  const M = L.metric;
  const T = LABELS.common.leaveType;
  return {
    title: L.title(data.unit.name, formatWeek(data.week)),
    sections: [
      {
        kind: 'metrics',
        heading: H.members,
        items: [metric(M.members, data.members)],
      },
      {
        kind: 'metrics',
        heading: H.attendance,
        items: [
          {
            label: M.attendance,
            value: LABELS.common.rateDetail(data.attendance, formatPercent(data.attendance.value)),
            figure: rateFigure(data.attendanceTrend, formatWeek, LABELS.charts.prevWeek),
          },
          {
            label: M.onTime,
            value: LABELS.common.rateDetail(data.onTime, formatPercent(data.onTime.value)),
            figure: rateFigure(data.onTimeTrend, formatWeek, LABELS.charts.prevWeek),
          },
        ],
      },
      {
        kind: 'metrics',
        heading: H.leaves,
        items: (['P', 'KL', 'Ô'] as const).map((t) => metric(T[t], formatNumber(data.leaves[t]))),
      },
      {
        kind: 'metrics',
        heading: H.logwork,
        items: [metric(M.logworkLines, data.logworkLines)],
      },
      shiftBreakdown(
        H.byDay,
        data.byDay.map((d) => ({ label: dayLabel(d.date), mix: d.mix })),
      ),
      memberRanking(H.compliance, data.perMember, L.emptyText.noMembers),
      gridSection(H.grid, data.grid, L.emptyText.noMembers),
      violatorRanking(H.repeat, data.repeatViolators, L.emptyText.repeat),
      {
        kind: 'list',
        heading: H.actions,
        emptyText: L.emptyText.actions,
        items: data.actionItems.map(item),
      },
      {
        kind: 'metrics',
        heading: H.audit,
        items: [metric(M.approved, data.audit.approved), metric(M.rejected, data.audit.rejected), metric(M.pending, data.audit.pending)],
      },
    ],
  };
}
