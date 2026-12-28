import { deviceSummary } from '../../shared/device-label.js';
import { recordIdOf, type AttendanceRecord, type PunchDevice, type PunchNote } from '../../shared/model/attendance.js';
import type { Employee } from '../../shared/model/employee.js';
import { formatTime } from '../../shared/format.js';
import type { DailyLogwork } from '../../shared/ports/logwork.js';
import type { LocalDate } from '../../shared/time.js';
import type { ActionData, PunchSlot } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { punchCardOf } from '../punch-card.js';
import { applyPunch, slotOf, UNKNOWN_DEVICE, type PunchChange } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';
import { isOpen, punchWindow } from '../windows.js';
import { voidAbsentShift } from './absence.js';
import { formatLogworkLines, logworkTurns, writeLogwork } from './logwork.js';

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
): Promise<{ record: AttendanceRecord; changes: PunchChange[] }> {
  return writeDay(deps, {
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
}

/** Thẻ chấm công `card` của người bấm lúc `now`, đọc lại qua `punchCardOf` (sau lượt ghi nếu có). */
async function cardResult(deps: BotDeps, actor: Employee, a: PunchAction, now: Date): Promise<ActionResult> {
  const punchCard = await punchCardOf(deps, { personnelId: actor.personnelId, card: a.card, workDate: a.workDate, shift: a.shift, now });
  return viewResult(punchCard.view);
}

/**
 * Check-in. Ngoài khung In không ghi: đã có In thì trả thẻ đã ghi, khung chưa mở thì thẻ `notOpen`, khung đã đóng mà
 * chưa có In thì thẻ hết hạn.
 */
async function handleCheckIn(deps: BotDeps, actor: Employee, a: PunchAction, now: Date, device: PunchDevice): Promise<ActionResult> {
  const inSlot = slotOf('CHECK_IN', a.shift);
  const window = punchWindow(a.workDate, 'CHECK_IN', a.shift, deps.config.shifts);
  if (!isOpen(window, now)) return cardResult(deps, actor, a, now);
  const { record, changes } = await writeSelfPunch(deps, { employee: actor, workDate: a.workDate, slot: inSlot, at: now, now, daily: null, device });
  const inAt = record[inSlot]!;
  await voidAbsentShift(deps, { person: actor, workDate: a.workDate, shift: a.shift, inAt, actor: actor.personnelId, now });
  // Bấm lại không ghi mốc (`changes` trống) thì không báo.
  if (changes.length > 0 && deviceSummary(device.userAgent)?.kind === 'phone') await notifyPhoneCheckIn(deps, actor, a);
  return cardResult(deps, actor, a, now);
}

/** Best-effort: mốc In đã ghi, lỗi gửi chỉ ghi log của service. */
async function notifyPhoneCheckIn(deps: BotDeps, actor: Employee, a: PunchAction): Promise<void> {
  try {
    await deps.cards.send(
      { kind: 'person', personnelId: actor.personnelId },
      { kind: 'PHONE_CHECK_IN', workDate: a.workDate, shift: a.shift },
    );
  } catch (e) {
    deps.logger.error('Không gửi được thông báo Check-in bằng điện thoại', {
      recordId: recordIdOf(a.workDate, actor.personnelId),
      error: String(e),
    });
  }
}

/**
 * Check-out. Đã có Out thì bấm lại không ghi đè, trả thẻ đã ghi (kể cả Out chấm hộ ở ca chưa có In, kể cả sau giờ đóng
 * khung). Từ giờ hết ca: như thường, không cần ghi chú. Trước giờ hết ca (ADR 0009): ca chưa có In thì trả thẻ `notOpen`; ca đã
 * có In thì là Out sớm, ghi ở giờ thật và bắt buộc kèm ghi chú mốc.
 */
async function handleCheckOut(deps: BotDeps, actor: Employee, a: PunchAction, now: Date, device: PunchDevice): Promise<ActionResult> {
  const slot = slotOf('CHECK_OUT', a.shift);
  const id = recordIdOf(a.workDate, actor.personnelId);
  const window = punchWindow(a.workDate, 'CHECK_OUT', a.shift, deps.config.shifts);
  const early = now < window.start;
  const existing = await deps.attendance.get(id);

  const hasOut = (existing?.[slot] ?? null) !== null;
  const hasIn = (existing?.[slotOf('CHECK_IN', a.shift)] ?? null) !== null;
  // Không ghi, không đọc lại logwork: đã có Out (kể cả Out sớm, Out chấm hộ ở ca chưa có In), khung đã đóng, hoặc trước
  // giờ hết ca mà ca chưa có In (thẻ `notOpen`).
  if (hasOut || now >= window.end || (early && !hasIn)) return cardResult(deps, actor, a, now);

  // Ghi chú chỉ đi cùng Out sớm; Out từ giờ hết ca không lưu ghi chú.
  const note = early ? (a.note ?? null) : null;
  if (early && note === null) {
    return notice(`Enter a note to check out before ${formatTime(window.start)}.`);
  }

  // Dòng logwork còn gõ dở ở form Check-out (chỉ chọn dự án thì không tính): lưu trước, bị từ chối thì không ghi Out.
  const content = a.content ?? '';
  const links = a.links ?? [];
  if (content.trim() !== '' || links.length > 0 || (a.detail ?? '').trim() !== '') {
    const written = await writeLogwork(deps, actor, {
      verb: 'addLogwork',
      workDate: a.workDate,
      project: a.project ?? '',
      content,
      links,
      detail: a.detail,
    });
    if (!written.ok) return notice(`Not checked out. Your logwork line was not saved: ${written.message}`);
  }

  // Out chiều (kể cả Out sớm) đọc dòng logwork để đặt `LogworkStatus`. Đọc và ghi trong lượt logwork của bản ghi: dòng thêm, sửa, xóa lúc đó được tính lại sau lần ghi này.
  await logworkTurns.run(id, async () => {
    const daily = slot === 'outAfternoon' ? await deps.logwork.getDailyLogwork(actor, a.workDate) : null;
    return writeSelfPunch(deps, { employee: actor, workDate: a.workDate, slot, at: now, now, daily, device, note });
  });
  return cardResult(deps, actor, a, now);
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
