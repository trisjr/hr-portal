import { punchNoteOf, recordIdOf, type AttendanceRecord, type PunchDevice, type PunchNote } from '../../shared/model/attendance.js';
import type { Employee } from '../../shared/model/employee.js';
import { formatTime } from '../../shared/format.js';
import type { DailyLogwork } from '../../shared/ports/logwork.js';
import type { LocalDate } from '../../shared/time.js';
import type { ActionData, PunchSlot } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { applyPunch, slotOf, UNKNOWN_DEVICE } from '../punches.js';
import { viewResult, type ActionResult, type CheckOutView } from '../view.js';
import { logworkEditorOf } from '../views.js';
import { isOpen, punchWindow } from '../windows.js';
import { voidAbsentShift } from './absence.js';
import { assessLate, checkInDoneView, expiredCheckInView } from './late.js';
import { formatLogworkLines, logworkTurns } from './logwork.js';

type PunchAction = Extract<ActionData, { verb: 'punch' }>;

/**
 * Ghi một mốc do nhân viên tự bấm. Có `daily` (mốc Out chiều) thì đặt `LogworkStatus`
 * trong cùng lần ghi (B5); `null` thì không đụng tới logwork của bản ghi.
 */
async function writeSelfPunch(
  deps: BotDeps,
  i: {
    employee: Employee;
    workDate: LocalDate;
    slot: PunchSlot;
    at: Date;
    now: Date;
    daily: DailyLogwork | null;
    device: PunchDevice;
    note?: PunchNote | null;
  },
): Promise<AttendanceRecord> {
  const { record } = await writeDay(deps, {
    employee: i.employee,
    workDate: i.workDate,
    now: i.now,
    actor: i.employee.personnelId,
    reason: null,
    apply: (current, ctx) => {
      const r = applyPunch({
        current,
        employee: i.employee,
        workDate: i.workDate,
        slot: i.slot,
        at: i.at,
        trigger: 'self',
        device: i.device,
        overwrite: false,
        note: i.note ?? null,
      });
      if (i.daily === null || r.changes.length === 0) return r;
      const logworkStatus = deps.rules.logworkStatusOf({
        employee: i.employee,
        daily: i.daily,
        leaves: ctx.leaves,
        requests: ctx.requests,
      });
      const clickUpTasks = i.daily.lines.length > 0 ? formatLogworkLines(i.workDate, i.daily.lines) : r.record.clickUpTasks;
      return { ...r, record: { ...r.record, logworkStatus, clickUpTasks } };
    },
  });
  return record;
}

async function handleCheckIn(deps: BotDeps, actor: Employee, a: PunchAction, now: Date, device: PunchDevice): Promise<ActionResult> {
  const base = { personnelId: actor.personnelId, workDate: a.workDate, shift: a.shift };
  const window = punchWindow(a.workDate, 'CHECK_IN', a.shift, deps.config.shifts);
  if (now < window.start) return notice(`Check-in opens at ${formatTime(window.start)}.`);
  if (!isOpen(window, now)) {
    const record = await deps.attendance.get(recordIdOf(a.workDate, actor.personnelId));
    return viewResult(expiredCheckInView(deps, { ...base, record }));
  }
  const inSlot = slotOf('CHECK_IN', a.shift);
  const record = await writeSelfPunch(deps, { employee: actor, workDate: a.workDate, slot: inSlot, at: now, now, daily: null, device });
  const inAt = record[inSlot]!;
  await voidAbsentShift(deps, { person: actor, workDate: a.workDate, shift: a.shift, inAt, actor: actor.personnelId, now });
  const late = await assessLate(deps, { ...base, inAt });
  return viewResult(checkInDoneView(deps, { ...base, record, late }));
}

/**
 * Check-out. Đã có Out thì bấm lại không ghi đè, trả thẻ đã ghi (kể cả Out chấm hộ ở ca chưa có In). Từ giờ hết ca: như
 * thường, không cần ghi chú. Trước giờ hết ca (ADR 0009): ca chưa có In thì báo giờ mở; ca đã có In thì là Out sớm, ghi ở
 * giờ thật và bắt buộc kèm ghi chú mốc.
 */
async function handleCheckOut(deps: BotDeps, actor: Employee, a: PunchAction, now: Date, device: PunchDevice): Promise<ActionResult> {
  const base = { personnelId: actor.personnelId, workDate: a.workDate, shift: a.shift };
  const slot = slotOf('CHECK_OUT', a.shift);
  const id = recordIdOf(a.workDate, actor.personnelId);
  const window = punchWindow(a.workDate, 'CHECK_OUT', a.shift, deps.config.shifts);
  const early = now < window.start;
  const existing = await deps.attendance.get(id);
  const editor = await logworkEditorOf(deps, actor, a.workDate, a.shift);
  const checkOut = (state: CheckOutView['state']) => viewResult({ kind: 'checkOut', view: { ...base, logworkEditor: editor, state } });
  const existingOut = existing?.[slot] ?? null;
  if (!early && !isOpen(window, now)) {
    return checkOut({ kind: 'expired', outAt: existingOut });
  }

  // Bấm lại khi đã có Out (kể cả Out sớm, Out chấm hộ ở ca chưa có In): không ghi, không đọc lại logwork.
  if (existingOut !== null) return checkOut({ kind: 'done', outAt: existingOut, note: punchNoteOf(existing, slot) });

  if (early && (existing?.[slotOf('CHECK_IN', a.shift)] ?? null) === null) {
    return notice(`Check-out opens at ${formatTime(window.start)}.`);
  }

  // Ghi chú chỉ đi cùng Out sớm; Out từ giờ hết ca không lưu ghi chú.
  const note = early ? (a.note ?? null) : null;
  if (early && note === null) {
    return notice(`Enter a note to check out before ${formatTime(window.start)}.`);
  }

  // Out chiều (kể cả Out sớm) đọc dòng logwork để đặt `LogworkStatus`. Đọc và ghi trong lượt logwork của bản ghi: dòng thêm, sửa, xóa lúc đó được tính lại sau lần ghi này.
  const record = await logworkTurns.run(id, async () => {
    const daily = slot === 'outAfternoon' ? await deps.logwork.getDailyLogwork(actor, a.workDate) : null;
    return writeSelfPunch(deps, { employee: actor, workDate: a.workDate, slot, at: now, now, daily, device, note });
  });
  return checkOut({ kind: 'done', outAt: record[slot]!, note: punchNoteOf(record, slot) });
}

/** `device`: thiết bị bấm của request, lưu cùng mốc được ghi (ADR 0007). */
export async function handlePunch(
  deps: BotDeps,
  actor: Employee,
  a: PunchAction,
  device: PunchDevice = UNKNOWN_DEVICE,
): Promise<ActionResult> {
  const now = deps.clock.now();
  return a.card === 'CHECK_IN' ? handleCheckIn(deps, actor, a, now, device) : handleCheckOut(deps, actor, a, now, device);
}
