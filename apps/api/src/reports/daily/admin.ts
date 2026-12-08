import type { LeaveHalf, LeaveType } from '../../shared/model/leave.js';
import { isOpenRequest, type RequestType } from '../../shared/model/request.js';
import type { ReportDocument } from '../../shared/ports/reports.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';
import { isEligible } from '../../shared/model/employee.js';
import { buildFacts, type PersonRef } from '../facts.js';
import { formatDate } from '../../shared/format.js';
import { formatPercent } from '../format.js';
import type { ReportInput } from '../input.js';
import { LABELS } from '../labels.js';
import { dataErrors, notificationFailures, type DataError, type NotificationFailure } from '../metrics/data-errors.js';
import {
  checkInStatus,
  checkOutStatus,
  leaveEntries,
  missingEntries,
  type MissingEntry,
} from '../metrics/day-status.js';
import {
  createdOnDate,
  EXPLANATION_TYPES,
  pendingApprovals,
  pendingFor,
  waitsForAdmin,
  type PendingItem,
} from '../metrics/pending.js';
import {
  alertFigure,
  countFigure,
  lateRanking,
  periodsByDate,
  rateFigure,
  ratePeriods,
  recentWorkdays,
  shiftBreakdown,
  shiftMix,
  type RatePeriod,
  type ShiftMix,
} from '../metrics/charts.js';
import { attendanceRate, onTimeRate, type RateValue } from '../metrics/rates.js';
import { lateItems, type LateItem } from '../metrics/violations.js';
import { shiftWord } from '../weekly/common.js';

const L = LABELS.adminDaily;

/** Việc trong Nhóm Admin có mục riêng trong báo cáo, không nằm ở Pending Approvals. */
const OWN_SECTION: RequestType[] = ['ABSENT_SHIFT', 'NO_LOGWORK'];

export interface AdminDailyData {
  date: LocalDate;
  activeCount: number;
  checkIn: { done: number; notYet: PersonRef[] };
  checkOut: { done: number; notYet: PersonRef[] };
  openShifts: number;
  attendance: RateValue & { openShifts: number };
  onTime: RateValue;
  /** 5 ngày làm việc kết thúc ở `date`, cũ trước. */
  attendanceTrend: RatePeriod<LocalDate>[];
  onTimeTrend: RatePeriod<LocalDate>[];
  shiftMix: ShiftMix;
  late: LateItem[];
  leaves: { person: PersonRef; type: LeaveType; half: LeaveHalf }[];
  missing: MissingEntry[];
  audit: { sent: number; pending: number; approved: number; rejected: number };
  exceptions: { proxyCases: number; dataErrors: number };
  /** Đơn còn mở, trừ ca vắng và ngày thiếu logwork (hai mục riêng bên dưới). */
  pending: PendingItem[];
  /** Ca vắng chưa quyết hoặc Pending, mọi ngày trong dataset. */
  absentShifts: PendingItem[];
  /** Ngày thiếu logwork chưa quyết hoặc Pending, mọi ngày trong dataset. */
  missingLogwork: PendingItem[];
  actionItems: string[];
  dataErrors: DataError[];
  notificationFailures: NotificationFailure[];
}

const countDistinct = (ids: string[]) => new Set(ids).size;

export function adminDailyData(input: ReportInput, date: LocalDate): AdminDailyData {
  const { dataset, ctx, rules, shifts } = input;
  const dates = recentWorkdays(date);
  const periods = periodsByDate(buildFacts({ dataset, dates, ctx, rules, shifts }).filter((f) => f.eligible), dates);
  const eligible = periods[periods.length - 1]!.facts;
  const attendance = attendanceRate(eligible);

  const explanations = dataset.requests.filter(
    (r) => EXPLANATION_TYPES.includes(r.type) && createdOnDate(r) === date,
  );
  const logsOfDay = dataset.logs.filter((l) => localDateOf(l.at) === date);
  const errors = dataErrors(dataset, date, rules);
  const open = pendingFor({ role: 'Admin' }, pendingApprovals(dataset));
  const ofType = (type: RequestType) =>
    open
      .filter((p) => p.request.type === type)
      .sort((a, b) => a.request.workDate.localeCompare(b.request.workDate) || a.requesterName.localeCompare(b.requesterName));
  const pending = open.filter((p) => !OWN_SECTION.includes(p.request.type));
  // Ca chiều thành Ro lúc 23:59, sau báo cáo 18:00 của ngày đó: báo ở báo cáo của ngày làm việc kế tiếp.
  // Ngày làm việc trước gần nhất: bỏ ngày lễ (`recentWorkdays` chỉ bỏ cuối tuần).
  const holidays = dataset.holidays.map((h) => h.date);
  const previous = periods.slice(0, -1).findLast((p) => rules.isWorkingDay(p.at, holidays))?.facts ?? [];
  const missing = [
    ...missingEntries(previous, (s) => s.shift === 'Chiều' && s.hasIn),
    ...missingEntries(eligible),
  ];

  const actionItems = [
    ...missing.map((m) => L.actionMissing(m.person.fullName, m.missingPunches)),
    ...open
      .filter(waitsForAdmin)
      .map((p) => L.actionPending(p.requesterName, LABELS.common.requestType[p.request.type])),
    ...errors.map((e) => e.text),
  ];

  return {
    date,
    activeCount: dataset.employees.filter((e) => isEligible(e, date)).length,
    checkIn: checkInStatus(eligible),
    checkOut: checkOutStatus(eligible),
    openShifts: attendance.openShifts,
    attendance,
    onTime: onTimeRate(eligible),
    attendanceTrend: ratePeriods(periods, attendanceRate),
    onTimeTrend: ratePeriods(periods, onTimeRate),
    shiftMix: shiftMix(eligible),
    late: lateItems(eligible),
    leaves: leaveEntries(eligible),
    missing,
    audit: {
      sent: explanations.length,
      pending: explanations.filter((r) => isOpenRequest(r.status)).length,
      approved: explanations.filter((r) => r.status === 'Đã duyệt').length,
      rejected: explanations.filter((r) => r.status === 'Từ chối').length,
    },
    exceptions: {
      proxyCases: countDistinct(logsOfDay.filter((l) => l.source === 'ADMIN_PROXY').map((l) => l.recordId)),
      dataErrors: errors.length,
    },
    pending,
    absentShifts: ofType('ABSENT_SHIFT'),
    missingLogwork: ofType('NO_LOGWORK'),
    actionItems,
    dataErrors: errors,
    notificationFailures: notificationFailures(dataset, date, ctx.now),
  };
}

const item = (text: string) => ({ text, approvalRequestId: null });

const statusOf = (p: PendingItem) => (p.request.status === 'Tạm hoãn' ? L.openStatus['Tạm hoãn'] : L.openStatus['Chờ duyệt']);

export function renderAdminDaily(data: AdminDailyData): ReportDocument {
  const H = L.headings;
  const M = L.metric;
  const checkInTotal = data.checkIn.done + data.checkIn.notYet.length;
  const checkOutTotal = data.checkOut.done + data.checkOut.notYet.length;
  return {
    title: L.title(formatDate(data.date)),
    sections: [
      {
        kind: 'metrics',
        heading: H.activeCount,
        items: [
          { label: M.active, value: String(data.activeCount) },
          { label: M.openShifts, value: String(data.openShifts) },
        ],
      },
      {
        kind: 'metrics',
        heading: H.checkInOut,
        items: [
          {
            label: M.checkedIn,
            value: L.checkCount(data.checkIn.done, checkInTotal),
            figure: countFigure(data.checkIn.done, checkInTotal),
          },
          {
            label: M.checkedOut,
            value: L.checkCount(data.checkOut.done, checkOutTotal),
            figure: countFigure(data.checkOut.done, checkOutTotal),
          },
        ],
      },
      {
        kind: 'metrics',
        heading: H.rates,
        items: [
          {
            label: M.onTime,
            value: LABELS.common.rateDetail(data.onTime, formatPercent(data.onTime.value)),
            figure: rateFigure(data.onTimeTrend, formatDate, LABELS.charts.prevDay),
          },
          {
            label: M.attendance,
            value: LABELS.common.attendanceDetail(
              formatPercent(data.attendance.value),
              data.attendance,
              data.attendance.openShifts,
            ),
            figure: rateFigure(data.attendanceTrend, formatDate, LABELS.charts.prevDay),
          },
        ],
      },
      shiftBreakdown(H.shiftStatus, [{ label: formatDate(data.date), mix: data.shiftMix }]),
      lateRanking(H.late, data.late, L.emptyText.late),
      {
        kind: 'list',
        heading: H.actions,
        emptyText: L.emptyText.actions,
        items: data.actionItems.map(item),
      },
      {
        kind: 'list',
        heading: H.pending,
        emptyText: L.emptyText.pending,
        items: data.pending.map((p) => ({
          text: L.pendingLine(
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
        heading: H.absentShifts,
        emptyText: L.emptyText.absentShifts,
        items: data.absentShifts.map((p) => ({
          text: L.absentLine(
            p.requesterName,
            shiftWord(p.request.shift ?? 'Sáng'),
            formatDate(p.request.workDate),
            statusOf(p),
          ),
          approvalRequestId: p.request.requestId,
        })),
      },
      {
        kind: 'list',
        heading: H.missingLogwork,
        emptyText: L.emptyText.missingLogwork,
        items: data.missingLogwork.map((p) => ({
          text: L.missingLogworkLine(p.requesterName, formatDate(p.request.workDate), statusOf(p)),
          approvalRequestId: p.request.requestId,
        })),
      },
      {
        kind: 'list',
        heading: H.notCheckedIn,
        emptyText: L.emptyText.notCheckedIn,
        items: data.checkIn.notYet.map((p) => item(p.fullName)),
      },
      {
        kind: 'list',
        heading: H.notCheckedOut,
        emptyText: L.emptyText.notCheckedOut,
        items: data.checkOut.notYet.map((p) => item(p.fullName)),
      },
      {
        kind: 'list',
        heading: H.leaves,
        emptyText: L.emptyText.leaves,
        items: data.leaves.map((l) =>
          item(L.leaveLine(l.person.fullName, LABELS.common.leaveType[l.type], LABELS.common.leaveHalf[l.half])),
        ),
      },
      {
        kind: 'list',
        heading: H.missing,
        emptyText: L.emptyText.missing,
        items: data.missing.map((m) => item(L.missingLine(m.person.fullName, m.missingPunches, formatDate(m.date)))),
      },
      {
        kind: 'metrics',
        heading: H.audit,
        items: [
          { label: M.sent, value: String(data.audit.sent) },
          { label: M.pending, value: String(data.audit.pending) },
          { label: M.approved, value: String(data.audit.approved) },
          { label: M.rejected, value: String(data.audit.rejected) },
        ],
      },
      {
        kind: 'metrics',
        heading: H.exceptions,
        items: [
          { label: M.proxy, value: String(data.exceptions.proxyCases) },
          { label: M.dataErrors, value: String(data.exceptions.dataErrors), ...alertFigure(data.exceptions.dataErrors) },
        ],
      },
      {
        kind: 'list',
        heading: H.dataErrors,
        emptyText: L.emptyText.dataErrors,
        items: data.dataErrors.map((e) => item(e.text)),
      },
      {
        kind: 'list',
        heading: H.notifications,
        emptyText: L.emptyText.notifications,
        items: data.notificationFailures.map((n) => item(L.notificationLine(n.recipient, n.kind, n.error))),
      },
    ],
  };
}
