import type { TodayDto } from '@hr-portal/contract';
import { punchCardOf, type PunchCard } from '../bot/punch-card.js';
import type { View } from '../bot/view.js';
import { isScheduled, leaveFor, timeOffAround } from '../domain/schedule.js';
import { shiftStart } from '../domain/shift.js';
import { calendarWindow, endOfDay } from '../jobs/schedule.js';
import { loadAttendanceIssues } from '../my-month/issues.js';
import { recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Holiday, LeaveType } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import { isWorkingDay, workCalendar } from '../shared/calendar.js';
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

/** Lý do của một ngày trong đợt nghỉ; nghỉ hai nửa ngày khác loại thì có hai loại. */
export type TimeOffReason = { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; types: LeaveType[] };

/** Đợt nghỉ chứa hôm nay, các đoạn cùng lý do tính từ hôm nay, và ca đầu tiên sau đó. */
export interface TodayTimeOff {
  from: LocalDate;
  to: LocalDate;
  ahead: { from: LocalDate; to: LocalDate; reason: TimeOffReason }[];
  next: { startsAt: Date; checkInOpensAt: Date; shifts: ShiftName[] };
}

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

/** Ngày lễ sắp tới của ngày không có ca: nhìn trước một năm. */
const HOLIDAYS_AHEAD_DAYS = 365;

/**
 * Các thẻ chấm công hôm nay, lý do ngày hoặc ca không có thẻ, nguồn mốc hôm nay, đơn chờ `employee` duyệt tại `now`
 * (đơn nộp sớm nhất trước, kèm tên người nộp, rơi về mã nhân viên nếu không tìm thấy) và lần tới trang đổi theo giờ.
 * Đợt nghỉ và Ngày lễ sắp tới chỉ đọc khi hôm nay không có ca nào, để lượt mở trang của ngày có ca không đọc thêm. Riêng Điểm
 * cần xử lý phải đọc ở mọi lượt của người phải chấm công: đọc song song với phần còn lại, và chỉ bản ghi của người đó.
 */
export async function todayPage(
  deps: SiteDeps,
  employee: Employee,
  now: Date,
): Promise<{
  punches: View[];
  dayOff: DayOff;
  shiftsOnLeave: { shift: ShiftName; type: LeaveType }[];
  timeOff: TodayTimeOff | null;
  holidays: Holiday[];
  pending: { request: HrRequest; requesterName: string }[];
  sources: TodaySources;
  issues: TodayDto['issues'];
  nextChangeAt: Date | null;
}> {
  const today = localDateOf(now);
  const { goLiveDate } = deps.config;
  const [holidays, swapWorkdays, leaves, requests, own, pending, issueGroups] = await Promise.all([
    deps.holidays.listInRange(today, today),
    deps.swapWorkdays.listInRange(today, today),
    deps.leaves.listInRange(today, today),
    deps.requests.listInRange(today, today),
    deps.attendance.get(recordIdOf(today, employee.personnelId)),
    pendingForViewer(deps, employee, today),
    employee.attendanceRequired ? loadAttendanceIssues(deps, employee, now) : [],
  ]);
  const pid = employee.personnelId;
  const calendar = workCalendar(
    holidays.map((h) => h.date),
    swapWorkdays.map((s) => s.date),
  );

  // Ngày lễ thắng nghỉ phép; cuối tuần là ngày không làm việc mà không phải ngày lễ.
  const scheduled = isScheduled(employee, today, goLiveDate);
  const workingDay = deps.rules.isWorkingDay(today, calendar);
  const holiday = holidays.find((h) => h.date === today);
  // Vắng không phép không phải nghỉ, nên người đó vẫn có thẻ chấm công (mốc In luôn thắng).
  const leaveTypeOn = (shift: ShiftName) => leaveFor(leaves, requests, pid, today, shift)?.type;
  const morning = leaveFor(leaves, requests, pid, today, 'MORNING');
  const fullDayType = morning?.half === 'FULL_DAY' ? morning.type : undefined;
  const dayOff: DayOff = !scheduled
    ? null
    : holiday !== undefined
      ? { kind: 'holiday', name: holiday.name }
      : !workingDay
        ? { kind: 'weekend' }
        : fullDayType !== undefined
          ? { kind: 'leave', type: fullDayType }
          : null;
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
  const [timeOff, upcoming] = await Promise.all([
    dayOff === null ? null : timeOffOf(deps, employee, now),
    scheduled && dayOff === null ? [] : deps.holidays.listInRange(today, addDays(today, HOLIDAYS_AHEAD_DAYS)),
  ]);
  return {
    punches: cards.map((c) => c.view),
    dayOff,
    shiftsOnLeave,
    timeOff,
    // Repo trả theo thứ tự nhập, không theo ngày.
    holidays: upcoming.sort((a, b) => a.date.localeCompare(b.date)),
    pending,
    sources,
    // Nhóm đầu là tháng chốt sớm nhất.
    issues:
      issueGroups.length === 0
        ? null
        : { count: issueGroups.reduce((n, g) => n + g.items.length, 0), closesAt: issueGroups[0]!.closesAt },
    // Ngày nghỉ cả ngày: sang ngày mới là hôm nay thành ngày nghỉ kế tiếp, hoặc ngày đi làm lại.
    nextChangeAt: dayOff === null ? nextChangeOf(cards, now) : endOfDay(today),
  };
}

/** Đợt nghỉ chứa hôm nay, tìm trong khoảng lịch mà jobs cũng dùng (đầu tháng trước tới 32 ngày sau), nằm trọn trong cache. */
async function timeOffOf(deps: SiteDeps, employee: Employee, now: Date): Promise<TodayTimeOff | null> {
  const { from, to } = calendarWindow(now);
  const [holidays, swapWorkdays, leaves, requests] = await Promise.all([
    deps.holidays.listInRange(from, to),
    deps.swapWorkdays.listInRange(from, to),
    deps.leaves.listInRange(from, to),
    deps.requests.listInRange(from, to),
  ]);
  const calendar = workCalendar(
    holidays.map((h) => h.date),
    swapWorkdays.map((s) => s.date),
  );
  const { goLiveDate, shifts } = deps.config;
  const today = localDateOf(now);
  const found = timeOffAround(employee, today, { from, to, calendar, leaves, requests, goLiveDate });
  if (found === null) return null;

  // Cùng thứ tự ưu tiên với `dayOff`: Ngày lễ, cuối tuần, rồi nghỉ phép.
  const reasonOn = (date: LocalDate): TimeOffReason => {
    const holiday = holidays.find((h) => h.date === date);
    if (holiday !== undefined) return { kind: 'holiday', name: holiday.name };
    if (!isWorkingDay(date, calendar)) return { kind: 'weekend' };
    const types = SHIFTS.flatMap((shift) => leaveFor(leaves, requests, employee.personnelId, date, shift)?.type ?? []);
    return { kind: 'leave', types: [...new Set(types)] };
  };
  const ahead: TodayTimeOff['ahead'] = [];
  for (let date = today; date <= found.to; date = addDays(date, 1)) {
    const reason = reasonOn(date);
    const last = ahead.at(-1);
    if (last !== undefined && JSON.stringify(last.reason) === JSON.stringify(reason)) last.to = date;
    else ahead.push({ from: date, to: date, reason });
  }
  const { date, shifts: nextShifts } = found.next;
  return {
    from: found.from,
    to: found.to,
    ahead,
    next: {
      startsAt: shiftStart(date, nextShifts[0]!, shifts),
      checkInOpensAt: checkInOpensAt(date, nextShifts[0]!, shifts),
      shifts: nextShifts,
    },
  };
}

/**
 * Lần tới các thẻ đổi theo giờ: giờ đổi tiếp theo của từng thẻ, và lúc ca chưa Check-in thành ca vắng (giờ của job
 * ca vắng). `null` khi không còn gì đổi hôm nay, kể cả khi không có thẻ nào. Luôn sau `now` để web không tải lại liên tục.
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
