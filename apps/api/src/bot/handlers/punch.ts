import { recordIdOf, type AttendanceRecord, type PunchDevice } from '../../shared/model/attendance.js';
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
  i: { employee: Employee; workDate: LocalDate; slot: PunchSlot; at: Date; now: Date; daily: DailyLogwork | null; device: PunchDevice },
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
      });
      if (i.daily === null || r.changes.length === 0) return r;
      const logworkStatus = deps.rules.logworkStatusOf({
        employee: i.employee,
        daily: i.daily,
        leaves: ctx.leaves,
        requests: ctx.requests,
      });
      const clickUpTasks = logworkStatus === 'Có' ? formatLogworkLines(i.workDate, i.daily.lines) : r.record.clickUpTasks;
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

/** Check-out chỉ mở từ giờ kết thúc ca; về trước giờ thì Admin chấm hộ (ADR 0001). */
async function handleCheckOut(deps: BotDeps, actor: Employee, a: PunchAction, now: Date, device: PunchDevice): Promise<ActionResult> {
  const base = { personnelId: actor.personnelId, workDate: a.workDate, shift: a.shift };
  const slot = slotOf('CHECK_OUT', a.shift);
  const window = punchWindow(a.workDate, 'CHECK_OUT', a.shift, deps.config.shifts);
  if (now < window.start) return notice(`Check-out opens at ${formatTime(window.start)}.`);
  const editor = await logworkEditorOf(deps, actor, a.workDate, a.shift);
  const checkOut = (state: CheckOutView['state']) => viewResult({ kind: 'checkOut', view: { ...base, logworkEditor: editor, state } });
  const existing = await deps.attendance.get(recordIdOf(a.workDate, actor.personnelId));
  const existingOut = existing?.[slot] ?? null;
  if (!isOpen(window, now)) {
    return checkOut({ kind: 'expired', outAt: existingOut });
  }

  // Bấm lại khi đã có Out: không ghi, không đọc lại logwork.
  if (existingOut !== null) return checkOut({ kind: 'done', outAt: existingOut });

  // Out chiều đọc dòng logwork để đặt `LogworkStatus`. Đọc và ghi trong lượt logwork của bản ghi: dòng thêm, sửa, xóa lúc đó được tính lại sau lần ghi này.
  const record = await logworkTurns.run(recordIdOf(a.workDate, actor.personnelId), async () => {
    const daily = slot === 'outAfternoon' ? await deps.logwork.getDailyLogwork(actor, a.workDate) : null;
    return writeSelfPunch(deps, { employee: actor, workDate: a.workDate, slot, at: now, now, daily, device });
  });
  return checkOut({ kind: 'done', outAt: record[slot]! });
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
