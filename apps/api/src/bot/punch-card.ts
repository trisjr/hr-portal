import { punchNoteOf, recordIdOf, type AttendanceRecord, type ShiftName } from '../shared/model/attendance.js';
import { mayLogwork, mustLogwork, type Employee } from '../shared/model/employee.js';
import { activeCategoryOptions } from '../shared/model/logwork.js';
import type { HrRequest } from '../shared/model/request.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { addDays, type LocalDate } from '../shared/time.js';
import type { BotDeps } from './deps.js';
import { slotOf } from './punches.js';
import type { CheckInView, CheckOutView, LatePrompt, LogworkEditor, View } from './view.js';
import { punchWindow } from './windows.js';

/**
 * Pha của thẻ chấm công. `notOpen`: ô chưa có mốc, trước giờ mở khung; `opensAt`: giờ mở khung.
 * `done.at`: mốc của ô (In của thẻ Check-in, Out của thẻ Check-out).
 * `done.inputClosesAt`: thẻ Check-in trước giờ đóng khung In: giờ đóng khung In, lúc thẻ hết ô nhập (lý do muộn, ghi chú In
 * muộn); còn lại `null`. Thẻ có ô nhập hay không còn tuỳ đánh giá In muộn và ghi chú, do `punchCardOf` xét.
 * `early`: thẻ Check-out trước giờ hết ca, ca đã có In: Out sớm kèm ghi chú mốc (ADR 0009). `endsAt`: giờ hết ca.
 */
export type PunchCardPhase =
  | { kind: 'notOpen'; opensAt: Date }
  | { kind: 'open' }
  | { kind: 'early'; endsAt: Date }
  | { kind: 'done'; at: Date; inputClosesAt: Date | null }
  | { kind: 'expired' };

export interface PunchCardState {
  phase: PunchCardPhase;
  /** Thẻ Check-in: Out trước giờ đóng khung In (Admin chấm hộ về sớm), `null` khi không có. Thẻ Check-out luôn `null`. */
  earlyOutAt: Date | null;
  /**
   * Giờ sớm nhất sau `now` mà thẻ đổi theo Khung bấm; `null` khi không còn. Giờ hết ô nhập của thẻ Check-in nằm ở
   * `done.inputClosesAt`, `punchCardOf` mới biết thẻ có ô nhập hay không.
   */
  nextChangeAt: Date | null;
}

/**
 * Trạng thái thẻ chấm công, không I/O. Có mốc thì `done` ở mọi thời điểm (kể cả mốc chấm hộ ngoài khung). Chưa có mốc:
 * từ giờ đóng khung là `expired`; trước giờ mở khung của thẻ Check-out mà ca đã có In là `early`, còn lại trước giờ mở
 * khung là `notOpen`; trong khung là `open`.
 */
export function punchCardStateOf(i: {
  card: 'CHECK_IN' | 'CHECK_OUT';
  shift: ShiftName;
  workDate: LocalDate;
  record: AttendanceRecord | null;
  now: Date;
  shifts: ShiftConfig;
}): PunchCardState {
  const w = punchWindow(i.workDate, i.card, i.shift, i.shifts);
  const punchAt = i.record?.[slotOf(i.card, i.shift)] ?? null;
  const earlyOutAt = i.card === 'CHECK_IN' ? earlyOutOf(i) : null;
  if (punchAt !== null) {
    const inputClosesAt = i.card === 'CHECK_IN' && i.now < w.end ? w.end : null;
    return { phase: { kind: 'done', at: punchAt, inputClosesAt }, earlyOutAt, nextChangeAt: null };
  }
  if (i.now >= w.end) return { phase: { kind: 'expired' }, earlyOutAt, nextChangeAt: null };
  const inAt = i.record?.[slotOf('CHECK_IN', i.shift)] ?? null;
  if (i.card === 'CHECK_OUT' && i.now < w.start && inAt !== null) {
    return { phase: { kind: 'early', endsAt: w.start }, earlyOutAt, nextChangeAt: w.start };
  }
  if (i.now < w.start) return { phase: { kind: 'notOpen', opensAt: w.start }, earlyOutAt, nextChangeAt: w.start };
  return { phase: { kind: 'open' }, earlyOutAt, nextChangeAt: w.end };
}

/**
 * Out thẻ Check-in giữ lại: chỉ Out trước khi khung Check-in đóng (Admin chấm hộ về sớm).
 * Out từ lúc khung đóng trở đi là Check-out thường, thuộc thẻ Check-out nên không hiện ở thẻ Check-in.
 */
function earlyOutOf(i: { shift: ShiftName; workDate: LocalDate; record: AttendanceRecord | null; shifts: ShiftConfig }): Date | null {
  const closesAt = punchWindow(i.workDate, 'CHECK_IN', i.shift, i.shifts).end;
  const out = i.record?.[slotOf('CHECK_OUT', i.shift)] ?? null;
  return out !== null && out < closesAt ? out : null;
}

/** Đơn của người đó trong [`workDate − 6`, `workDate + 6`]; domain tự lọc theo tuần. */
export async function weekRequestsOf(deps: Pick<BotDeps, 'requests'>, personnelId: string, workDate: LocalDate): Promise<HrRequest[]> {
  const all = await deps.requests.listInRange(addDays(workDate, -6), addDays(workDate, 6));
  return all.filter((r) => r.personnelId === personnelId);
}

const sameShift = (r: HrRequest, type: HrRequest['type'], workDate: LocalDate, shift: ShiftName) =>
  r.type === type && r.workDate === workDate && r.shift === shift;

type LateDeps = Pick<BotDeps, 'rules' | 'requests' | 'config'>;

/** Đánh giá một lượt In muộn, chỉ đọc. Mọi ngưỡng đều hỏi domain. */
export async function assessLate(
  deps: LateDeps,
  i: { personnelId: string; workDate: LocalDate; shift: ShiftName; inAt: Date },
): Promise<LatePrompt> {
  const lateMinutes = deps.rules.shiftLateMinutes(i.workDate, i.shift, i.inAt, deps.config.shifts);
  if (lateMinutes === 0) return { kind: 'none' };

  const weekRequests = await weekRequestsOf(deps, i.personnelId, i.workDate);
  const grace = weekRequests.find((r) => sameShift(r, 'LATE_GRACE', i.workDate, i.shift));
  if (grace) return { kind: 'graceRequested', lateMinutes };

  const check = (minutes: number) =>
    deps.rules.isGraceEligible({
      workDate: i.workDate,
      lateMinutes: minutes,
      hasReason: true,
      weekRequests,
      excludeRequestId: null,
    });
  if (!check(lateMinutes)) {
    // Hỏi lại với 1 phút để biết lý do mà không tự giữ ngưỡng 30 phút.
    return { kind: 'ineligible', lateMinutes, why: check(1) ? 'TOO_LATE' : 'WEEK_USED' };
  }
  return { kind: 'askReason', lateMinutes };
}

/**
 * Khối nhập logwork của thẻ Check-out (ADR 0003, ADR 0013): ca chiều, người được nhập logwork; còn lại `null`.
 * Thẻ Check-out lấy khối này từ đây, ở mọi trạng thái của thẻ và mọi giờ trong ngày.
 */
async function logworkEditorOf(
  deps: Pick<BotDeps, 'logworkEntries' | 'logworkCategories'>,
  employee: Employee,
  workDate: LocalDate,
  shift: ShiftName,
): Promise<LogworkEditor | null> {
  if (shift !== 'AFTERNOON' || !mayLogwork(employee)) return null;
  const [categories, entries] = await Promise.all([
    deps.logworkCategories.list(),
    deps.logworkEntries.listDay(employee.personnelId, workDate),
  ]);
  return { required: mustLogwork(employee), categories: activeCategoryOptions(categories), entries };
}

export type PunchCardDeps = Pick<
  BotDeps,
  'config' | 'attendance' | 'employees' | 'rules' | 'requests' | 'logworkEntries' | 'logworkCategories'
>;

/**
 * Thẻ chấm công dựng xong: view để hiện và giờ thẻ đổi theo giờ tiếp theo: `PunchCardState.nextChangeAt`, hoặc giờ đóng
 * khung In khi thẻ Check-in còn ô nhập (đang hỏi lý do muộn, hoặc còn nhận ghi chú In muộn).
 */
export interface PunchCard {
  view: Extract<View, { kind: 'checkIn' | 'checkOut' }>;
  nextChangeAt: Date | null;
}

/**
 * Thẻ chấm công của một người lúc `now`, dựng từ bản ghi hiện tại; chỉ đọc. Trang Hôm nay, handler bấm mốc và handler
 * lý do muộn đều đọc thẻ qua đây; handler ghi xong thì gọi lại để trả đúng thẻ trang Hôm nay đọc được.
 */
export async function punchCardOf(
  deps: PunchCardDeps,
  i: { personnelId: string; card: 'CHECK_IN' | 'CHECK_OUT'; workDate: LocalDate; shift: ShiftName; now: Date },
): Promise<PunchCard> {
  const record = await deps.attendance.get(recordIdOf(i.workDate, i.personnelId));
  const s = punchCardStateOf({ ...i, record, shifts: deps.config.shifts });
  const base = { personnelId: i.personnelId, workDate: i.workDate, shift: i.shift };
  if (i.card === 'CHECK_IN') {
    const state = await checkInStateOf(deps, base, record, s);
    // Thẻ Check-in còn ô nhập thì đổi lúc khung In đóng: form lý do hoặc ghi chú biến mất.
    const hasInput = state.kind === 'done' && (state.late.kind === 'askReason' || state.acceptsNote);
    const nextChangeAt = hasInput && s.phase.kind === 'done' ? s.phase.inputClosesAt : s.nextChangeAt;
    return { view: { kind: 'checkIn', view: { ...base, state } }, nextChangeAt };
  }
  const employee = (await deps.employees.list()).find((e) => e.personnelId === i.personnelId);
  const logworkEditor = employee === undefined ? null : await logworkEditorOf(deps, employee, i.workDate, i.shift);
  const state = checkOutStateOf(record, i.shift, s);
  return { view: { kind: 'checkOut', view: { ...base, logworkEditor, state } }, nextChangeAt: s.nextChangeAt };
}

async function checkInStateOf(
  deps: LateDeps,
  v: { personnelId: string; workDate: LocalDate; shift: ShiftName },
  record: AttendanceRecord | null,
  s: PunchCardState,
): Promise<CheckInView['state']> {
  switch (s.phase.kind) {
    case 'done': {
      const assessed = await assessLate(deps, { ...v, inAt: s.phase.at });
      const note = punchNoteOf(record, slotOf('CHECK_IN', v.shift));
      const inputOpen = s.phase.inputClosesAt !== null;
      // Khung In đóng thì không gửi lý do được nữa: thẻ đọc như đã bỏ qua lý do.
      const late = assessed.kind === 'askReason' && !inputOpen ? { kind: 'reasonSkipped' as const, lateMinutes: assessed.lateMinutes } : assessed;
      const acceptsNote = inputOpen && late.kind === 'ineligible' && note === null;
      return { kind: 'done', inAt: s.phase.at, late, outAt: s.earlyOutAt, note, acceptsNote };
    }
    case 'expired':
      return { kind: 'expired', inAt: null, outAt: s.earlyOutAt };
    case 'notOpen':
      return { kind: 'notOpen', opensAt: s.phase.opensAt };
    case 'open':
    case 'early':
      return { kind: 'open' };
  }
}

function checkOutStateOf(record: AttendanceRecord | null, shift: ShiftName, s: PunchCardState): CheckOutView['state'] {
  switch (s.phase.kind) {
    case 'done':
      return { kind: 'done', outAt: s.phase.at, note: punchNoteOf(record, slotOf('CHECK_OUT', shift)) };
    case 'expired':
      return { kind: 'expired', outAt: null };
    case 'early':
      return { kind: 'early', endsAt: s.phase.endsAt };
    case 'notOpen':
      return { kind: 'notOpen', opensAt: s.phase.opensAt };
    case 'open':
      return { kind: 'open' };
  }
}
