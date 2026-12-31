import { punchCardOf, type PunchCard } from '../bot/punch-card.js';
import type { View } from '../bot/view.js';
import { isScheduled, leaveFor } from '../domain/schedule.js';
import { recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LeaveType } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import { workCalendar } from '../shared/calendar.js';
import { absentAt, checkInOpensAt } from '../shared/shift-times.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { pendingForViewer } from '../site/pending.js';

/** Nguồn mốc của bản ghi hôm nay; chấm hộ chỉ biết theo ngày vì `sourceAudit` là tập theo bản ghi. */
export interface TodaySources {
  hasProxyPunch: boolean;
}

/** Lý do cả ngày không có thẻ chấm công; `null` là ngày làm việc bình thường hoặc người đó không phải chấm công hôm nay. */
export type DayOff = { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; type: LeaveType } | null;

/** Ca kế tiếp sau đợt nghỉ đang diễn ra, kèm các ngày nghỉ từ hôm nay tới trước ngày đó. */
export interface NextShift {
  date: LocalDate;
  shifts: ShiftName[];
  opensAt: Date;
  daysOff: { date: LocalDate; reason: NonNullable<DayOff> }[];
}

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

/** Tìm ca kế tiếp trong chừng này ngày tới; nằm trong khoảng cache của jobs phủ (hôm nay + 62). */
const NEXT_SHIFT_WITHIN_DAYS = 60;

/**
 * Các thẻ chấm công hôm nay, lý do ngày hoặc ca không có thẻ, ca kế tiếp khi đang nghỉ, nguồn mốc hôm nay, đơn chờ
 * `employee` duyệt tại `now` (đơn nộp sớm nhất trước, kèm tên người nộp, rơi về mã nhân viên nếu không tìm thấy) và lần
 * tới trang đổi theo giờ.
 */
export async function todayPage(
  deps: SiteDeps,
  employee: Employee,
  now: Date,
): Promise<{
  punches: View[];
  dayOff: DayOff;
  nextShift: NextShift | null;
  shiftsOnLeave: { shift: ShiftName; type: LeaveType }[];
  pending: { request: HrRequest; requesterName: string }[];
  sources: TodaySources;
  nextChangeAt: Date | null;
}> {
  const today = localDateOf(now);
  const horizon = addDays(today, NEXT_SHIFT_WITHIN_DAYS);
  const { goLiveDate } = deps.config;
  const [holidays, swapWorkdays, leaves, requests, own, pending] = await Promise.all([
    deps.holidays.listInRange(today, horizon),
    deps.swapWorkdays.listInRange(today, horizon),
    deps.leaves.listInRange(today, horizon),
    deps.requests.listInRange(today, today),
    deps.attendance.get(recordIdOf(today, employee.personnelId)),
    pendingForViewer(deps, employee, today),
  ]);
  const pid = employee.personnelId;
  const calendar = workCalendar(
    holidays.map((h) => h.date),
    swapWorkdays.map((s) => s.date),
  );

  const scheduled = isScheduled(employee, today, goLiveDate);
  const workingDay = deps.rules.isWorkingDay(today, calendar);
  // Vắng không phép không phải nghỉ, nên người đó vẫn có thẻ chấm công (mốc In luôn thắng).
  const leaveOn = (date: LocalDate, shift: ShiftName) => leaveFor(leaves, requests, pid, date, shift);
  const leaveTypeOn = (shift: ShiftName) => leaveOn(today, shift)?.type;
  // Ngày lễ thắng nghỉ phép; cuối tuần là ngày không làm việc mà không phải ngày lễ.
  const dayOffOn = (date: LocalDate): DayOff => {
    const holiday = holidays.find((h) => h.date === date);
    if (holiday !== undefined) return { kind: 'holiday', name: holiday.name };
    if (!deps.rules.isWorkingDay(date, calendar)) return { kind: 'weekend' };
    const morning = leaveOn(date, 'MORNING');
    return morning?.half === 'FULL_DAY' ? { kind: 'leave', type: morning.type } : null;
  };
  const dayOff = scheduled ? dayOffOn(today) : null;

  const nextShiftAfter = (reason: NonNullable<DayOff>): NextShift | null => {
    const daysOff = [{ date: today, reason }];
    for (let date = addDays(today, 1); date <= horizon && isScheduled(employee, date, goLiveDate); date = addDays(date, 1)) {
      const off = dayOffOn(date);
      const shifts = off === null ? SHIFTS.filter((shift) => leaveOn(date, shift) === undefined) : [];
      if (shifts[0] !== undefined) return { date, shifts, opensAt: checkInOpensAt(date, shifts[0], deps.config.shifts), daysOff };
      // Nghỉ hai nửa ngày khác loại cũng là nghỉ cả ngày; ghi theo loại của ca sáng.
      daysOff.push({ date, reason: off ?? { kind: 'leave', type: leaveOn(date, 'MORNING')!.type } });
    }
    return null;
  };
  const nextShift = dayOff === null ? null : nextShiftAfter(dayOff);

  // Không còn nghỉ cả ngày nên đơn nghỉ phủ ca nào cũng là đơn nửa ngày của đúng ca đó.
  const shiftsOnLeave =
    scheduled && dayOff === null
      ? SHIFTS.flatMap((shift) => {
          const type = leaveTypeOn(shift);
          return type === undefined ? [] : [{ shift, type }];
        })
      : [];

  const cards: PunchCard[] = [];
  if (scheduled && workingDay) {
    for (const shift of SHIFTS) {
      if (leaveTypeOn(shift) !== undefined) continue;
      cards.push(await punchCardOf(deps, { personnelId: pid, card: 'CHECK_IN', workDate: today, shift, now }));
      cards.push(await punchCardOf(deps, { personnelId: pid, card: 'CHECK_OUT', workDate: today, shift, now }));
    }
  }

  pending.sort(
    (a, b) => a.request.createdAt.getTime() - b.request.createdAt.getTime() || a.request.requestId.localeCompare(b.request.requestId),
  );
  const sources: TodaySources = { hasProxyPunch: own?.sourceAudit.includes('ADMIN_PROXY') ?? false };
  return { punches: cards.map((c) => c.view), dayOff, nextShift, shiftsOnLeave, pending, sources, nextChangeAt: nextChangeOf(cards, now) };
}

/**
 * Lần tới trang Today đổi theo giờ: giờ đổi tiếp theo của từng thẻ, và lúc ca chưa Check-in thành ca vắng (giờ của job
 * ca vắng). `null` khi không còn gì đổi hôm nay, kể cả ngày không có thẻ nào. Luôn sau `now` để web không tải lại liên tục.
 */
function nextChangeOf(cards: PunchCard[], now: Date): Date | null {
  const times: Date[] = [];
  for (const { view: v, nextChangeAt } of cards) {
    if (nextChangeAt !== null) times.push(nextChangeAt);
    if (v.kind === 'checkIn' && v.view.state.kind !== 'done') times.push(absentAt(v.view.workDate, v.view.shift));
  }
  const future = times.filter((t) => t > now).sort((a, b) => a.getTime() - b.getTime());
  return future[0] ?? null;
}
