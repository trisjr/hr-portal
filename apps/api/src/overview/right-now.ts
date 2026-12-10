import type { OverviewAbsentShiftsDto, OverviewNotYetInDto, OverviewPersonDto, OverviewRightNowDto } from '@hr-portal/contract';
import { buildFacts, type DayFact } from '../reports/facts.js';
import { byName, periodsByDate, recentWorkdays } from '../reports/metrics/charts.js';
import {
  checkInStatus,
  checkOutStatus,
  dailyMissingEntries,
  leaveEntries,
  notCheckedIn,
  unexcusedAbsences,
} from '../reports/metrics/day-status.js';
import { attendanceRate } from '../reports/metrics/rates.js';
import { lateItems } from '../reports/metrics/violations.js';
import { scopeFacts } from '../reports/scope.js';
import { datasetCalendar } from '../reports/dataset-loader.js';
import { isOpenRequest } from '../shared/model/request.js';
import type { ShiftName } from '../shared/model/attendance.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { absentAt, checkInOpensAt } from '../shared/shift-times.js';
import type { LocalDate } from '../shared/time.js';
import type { OverviewContext } from './context.js';

/** Số tên tối đa của danh sách ngắn; xem hết ở Attendance detail. */
const NAMES_SHOWN = 8;

type Phase = { phase: 'beforeWindow'; opensAt: Date } | { phase: 'notCheckedIn'; shift: ShiftName; until: Date } | { phase: 'absent' };

/**
 * Pha của ô chưa vào ca lúc `now`: trước khi khung In ca sáng mở; từ khi khung In một ca mở tới giờ kiểm ca vắng của ca
 * đó (08:30, 14:00) là Chưa check-in; còn lại (kể cả giữa hai ca) là ca vắng chờ quyết.
 */
function phaseAt(now: Date, today: LocalDate, shifts: ShiftConfig): Phase {
  const morningOpens = checkInOpensAt(today, 'MORNING', shifts);
  const morningAbsent = absentAt(today, 'MORNING');
  const afternoonAbsent = absentAt(today, 'AFTERNOON');
  if (now < morningOpens) return { phase: 'beforeWindow', opensAt: morningOpens };
  if (now < morningAbsent) return { phase: 'notCheckedIn', shift: 'MORNING', until: morningAbsent };
  if (now >= checkInOpensAt(today, 'AFTERNOON', shifts) && now < afternoonAbsent) return { phase: 'notCheckedIn', shift: 'AFTERNOON', until: afternoonAbsent };
  return { phase: 'absent' };
}

/** Ca vắng hôm nay còn chờ quyết (kể cả Pending) của người trong phạm vi; ca sáng trước, rồi theo tên. Tối đa 8 tên. */
function openAbsences(facts: DayFact[]): OverviewAbsentShiftsDto {
  const absences = facts
    .flatMap((f) =>
      f.requests
        .filter((r) => r.type === 'ABSENT_SHIFT' && isOpenRequest(r.status) && r.shift !== null)
        .map((r) => ({ personnelId: f.personnelId, fullName: f.fullName, shift: r.shift! })),
    )
    .sort((a, b) => (a.shift === b.shift ? byName(a, b) : a.shift === 'MORNING' ? -1 : 1));
  return { total: absences.length, people: absences.slice(0, NAMES_SHOWN) };
}

function notYetIn(phase: Phase, facts: DayFact[], notYet: OverviewPersonDto[]): OverviewNotYetInDto {
  switch (phase.phase) {
    case 'beforeWindow':
      return { phase: 'beforeWindow', opensAt: phase.opensAt.toISOString() };
    case 'notCheckedIn':
      return {
        phase: 'notCheckedIn',
        until: phase.until.toISOString(),
        total: notYet.length,
        people: notYet.slice(0, NAMES_SHOWN).map((p) => ({ personnelId: p.personnelId, fullName: p.fullName })),
      };
    case 'absent':
      return { phase: 'absent', ...openAbsences(facts) };
  }
}

/**
 * Khối "Right now": bức tranh hôm nay trong phạm vi người xem, dựng bằng các hàm của báo cáo ngày trên fact đã lọc theo
 * phạm vi (như `adminDailyData`, `headDailyData`). Hai chỗ theo GLOSSARY thay vì báo cáo: Chưa check-in xét khung In của
 * từng ca (`notCheckedIn`), Ca thiếu mốc đếm theo ca trên danh sách của báo cáo.
 */
export function rightNowBlock(c: OverviewContext): OverviewRightNowDto {
  const { input, today } = c;
  const { audience, dataset, ctx, rules, shifts } = input;
  if (!c.workingDay) {
    const holiday = dataset.holidays.find((h) => h.date === today);
    return { kind: 'nonWorking', reason: holiday ? 'holiday' : 'weekend', holidayName: holiday?.name ?? null };
  }

  const dates = recentWorkdays(today, datasetCalendar(dataset));
  const periods = periodsByDate(
    scopeFacts(audience, buildFacts({ dataset, dates, ctx, rules, shifts })).filter((f) => f.eligible),
    dates,
  );
  const facts = periods[periods.length - 1]!.facts;
  const checkIn = checkInStatus(facts);
  const late = lateItems(facts);
  const leaves = leaveEntries(facts);
  const leaveCount = (type: 'P' | 'Ô' | 'KL') => leaves.filter((l) => l.type === type).length;
  const phase = phaseAt(ctx.now, today, shifts);

  return {
    kind: 'working',
    mustPunch: checkIn.done + checkIn.notYet.length,
    checkedIn: checkIn.done,
    notCheckedOut: checkOutStatus(facts).notYet.length,
    late: { total: late.length, graced: late.filter((l) => l.graced).length },
    absence: { P: leaveCount('P'), Ô: leaveCount('Ô'), KL: leaveCount('KL'), Ro: unexcusedAbsences(facts).length },
    // Ca thiếu mốc đếm theo ca trên đúng danh sách "Missing Data" của báo cáo ngày.
    missingEntries: dailyMissingEntries(periods, c.isWorkingDay).reduce((n, m) => n + m.shifts.length, 0),
    openShifts: attendanceRate(facts).openShifts,
    notYetIn: notYetIn(phase, facts, notCheckedIn(facts, ctx.now, shifts)),
    // Ô chưa vào ca đang là Chưa check-in chiều: ca vắng sáng chờ quyết vẫn hiện ở ô riêng. Trước 14:00 chưa có ca vắng
    // chiều nên mọi ca vắng còn chờ đều là ca sáng.
    ...(phase.phase === 'notCheckedIn' && phase.shift === 'AFTERNOON' ? { morningAbsences: openAbsences(facts) } : {}),
  };
}
