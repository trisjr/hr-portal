import { mustLogWork } from '../../shared/model/employee.js';
import type { Unit } from '../../shared/model/unit.js';
import type { ReportAudience, ReportDocument } from '../../shared/ports/reports.js';
import type { LocalDate } from '../../shared/time.js';
import { buildFacts, type PersonRef } from '../facts.js';
import { formatDate } from '../../shared/format.js';
import { formatPercent } from '../format.js';
import type { ReportInput } from '../input.js';
import { LABELS } from '../labels.js';
import {
  lateRanking,
  memberBreakdown,
  memberMix,
  periodsByDate,
  rateFigure,
  ratePeriods,
  recentWorkdays,
  type MemberMix,
  type RatePeriod,
} from '../metrics/charts.js';
import { checkInStatus, checkOutStatus, leaveEntries, personOf, requiredShifts } from '../metrics/day-status.js';
import { pendingApprovals, pendingFor, type PendingItem } from '../metrics/pending.js';
import { onTimeRate, type RateValue } from '../metrics/rates.js';
import { lateItems, type LateItem } from '../metrics/violations.js';
import { scopeFacts } from '../scope.js';

const L = LABELS.headDaily;

export interface HeadDailyData {
  date: LocalDate;
  unit: Unit;
  members: number;
  present: number;
  checkIn: { done: number; notYet: PersonRef[] };
  checkOut: { done: number; notYet: PersonRef[] };
  /** Người phải logwork, có ca phải làm trong ngày (không nghỉ cả ngày, không lễ), mà chưa có dòng logwork nào. */
  noLogwork: PersonRef[];
  onTime: RateValue;
  /** 5 ngày làm việc kết thúc ở `date`, cũ trước, trên fact của Unit. */
  onTimeTrend: RatePeriod<LocalDate>[];
  memberMix: MemberMix;
  late: LateItem[];
  absent: { person: PersonRef; reason: string }[];
  pending: PendingItem[];
  exceptions: string[];
}

export function headUnitOf(audience: ReportAudience): Unit {
  if (audience.role !== 'Head') throw new Error(`Báo cáo Head cần audience.role = Head, nhận ${audience.role}`);
  return audience.unit;
}

export function headDailyData(input: ReportInput, date: LocalDate): HeadDailyData {
  const { audience, dataset, ctx, rules, shifts } = input;
  const unit = headUnitOf(audience);
  const dates = recentWorkdays(date);
  const periods = periodsByDate(
    scopeFacts(audience, buildFacts({ dataset, dates, ctx, rules, shifts })).filter((f) => f.eligible),
    dates,
  );
  const facts = periods[periods.length - 1]!.facts;

  const checkIn = checkInStatus(facts);
  const leaves = leaveEntries(facts);
  const absent: HeadDailyData['absent'] = leaves.map((l) => ({
    person: l.person,
    reason: `${LABELS.common.leaveType[l.type]}, ${LABELS.common.leaveHalf[l.half]}`,
  }));
  for (const p of checkIn.notYet) {
    if (!absent.some((a) => a.person.personnelId === p.personnelId)) {
      absent.push({ person: p, reason: L.noPunchData });
    }
  }

  const employees = new Map(dataset.employees.map((e) => [e.personnelId, e]));
  const logged = new Set(dataset.logwork.filter((l) => l.workDate === date).map((l) => l.personnelId));
  const noLogwork = facts
    .filter((f) => {
      const e = employees.get(f.personnelId);
      return e !== undefined && mustLogWork(e) && requiredShifts(f).length > 0 && !logged.has(f.personnelId);
    })
    .map(personOf);

  const exceptions: string[] = [];
  for (const f of facts) {
    if (f.isCompensated) exceptions.push(L.compensated(f.fullName));
    for (const s of f.shifts) {
      if (s.cell === 'Chờ') {
        exceptions.push(L.waiting(f.fullName, s.shift === 'Sáng' ? LABELS.common.morning : LABELS.common.afternoon));
      }
    }
  }

  return {
    date,
    unit,
    members: new Set(facts.map((f) => f.personnelId)).size,
    present: facts.filter((f) => f.shifts.some((s) => s.status === 'Đúng giờ' || s.status === 'Muộn')).length,
    checkIn,
    checkOut: checkOutStatus(facts),
    noLogwork,
    onTime: onTimeRate(facts),
    onTimeTrend: ratePeriods(periods, onTimeRate),
    memberMix: memberMix(facts),
    late: lateItems(facts),
    absent,
    pending: pendingFor(audience, pendingApprovals(dataset)),
    exceptions,
  };
}

const item = (text: string) => ({ text, approvalRequestId: null });

export function renderHeadDaily(data: HeadDailyData): ReportDocument {
  const H = L.headings;
  const noMembers = data.members === 0;
  return {
    title: L.title(data.unit.name, formatDate(data.date)),
    sections: [
      {
        kind: 'metrics',
        heading: H.members,
        items: [
          { label: L.metric.members, value: String(data.members) },
          { label: L.metric.present, value: String(data.present) },
        ],
      },
      {
        kind: 'metrics',
        heading: H.onTime,
        items: [
          {
            label: L.metric.onTime,
            value: LABELS.common.rateDetail(data.onTime, formatPercent(data.onTime.value)),
            figure: rateFigure(data.onTimeTrend, formatDate, LABELS.charts.prevDay),
          },
        ],
      },
      memberBreakdown(
        H.status,
        formatDate(data.date),
        data.memberMix,
        noMembers ? L.emptyText.noMembers : LABELS.charts.noShifts,
      ),
      lateRanking(H.late, data.late, L.emptyText.late),
      {
        kind: 'list',
        heading: H.pending,
        emptyText: L.emptyText.pending,
        items: data.pending.map((p) => ({
          text: LABELS.adminDaily.pendingLine(
            p.requesterName,
            LABELS.common.requestType[p.request.type],
            formatDate(p.request.workDate),
            p.request.reason,
          ),
          approvalRequestId: p.request.requestId,
        })),
      },
      {
        kind: 'list',
        heading: H.absent,
        emptyText: L.emptyText.absent,
        items: data.absent.map((a) => item(L.absentLine(a.person.fullName, a.reason))),
      },
      {
        kind: 'list',
        heading: H.notCheckedOut,
        emptyText: noMembers ? L.emptyText.noMembers : L.emptyText.notCheckedOut,
        items: data.checkOut.notYet.map((p) => item(p.fullName)),
      },
      {
        kind: 'list',
        heading: H.noLogwork,
        emptyText: noMembers ? L.emptyText.noMembers : L.emptyText.noLogwork,
        items: data.noLogwork.map((p) => item(p.fullName)),
      },
      {
        kind: 'list',
        heading: H.exceptions,
        emptyText: L.emptyText.exceptions,
        items: data.exceptions.map(item),
      },
    ],
  };
}
