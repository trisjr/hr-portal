import { recordIdOf, type AttendanceRecord, type PunchNote } from '../../shared/model/attendance.js';
import type { Employee } from '../../shared/model/employee.js';
import type { ActionData } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { assessLate } from '../assess-late.js';
import { punchCardOf } from '../punch-card.js';
import { slotOf } from '../punches.js';
import { submitRequest } from '../requests.js';
import { viewResult, type ActionResult } from '../view.js';
import { isOpen, punchWindow } from '../windows.js';

/** Ghi chú mốc của In ghi một lần: In đã có ghi chú thì giữ nguyên. Không đổi mốc nên không ra log điều chỉnh. */
async function writeInNote(
  deps: BotDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'lateReason' }>,
  note: PunchNote,
): Promise<AttendanceRecord> {
  const slot = slotOf('CHECK_IN', a.shift);
  const { record } = await writeDay(deps, {
    employee: actor,
    workDate: a.workDate,
    now: deps.clock.now(),
    actor: actor.personnelId,
    reason: null,
    apply: (current) => {
      if (current === null) throw new Error('writeInNote cần bản ghi đã có In');
      if (current.punchNotes[slot] !== undefined) return { record: current, changes: [] };
      return { record: { ...current, punchNotes: { ...current.punchNotes, [slot]: note } }, changes: [] };
    },
  });
  return record;
}

/**
 * Lý do In muộn hoặc ghi chú In muộn, chỉ nhận trong khung In. Ngoài khung không tạo đơn, không ghi ghi chú, trả thẻ
 * hiện tại. Ghi xong thì đọc lại thẻ qua `punchCardOf`.
 */
export async function handleLateReason(
  deps: BotDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'lateReason' }>,
): Promise<ActionResult> {
  const now = deps.clock.now();
  const base = { personnelId: actor.personnelId, workDate: a.workDate, shift: a.shift };
  const readCard = async () => (await punchCardOf(deps, { ...base, card: 'CHECK_IN', now })).view;
  if (!isOpen(punchWindow(a.workDate, 'CHECK_IN', a.shift, deps.config.shifts), now)) {
    return viewResult(await readCard());
  }
  const record = await deps.attendance.get(recordIdOf(a.workDate, actor.personnelId));
  const inAt = record?.[slotOf('CHECK_IN', a.shift)] ?? null;
  if (record === null || inAt === null) {
    return notice('No check-in time recorded for this shift yet. Please check in first.');
  }

  const late = await assessLate(deps, { ...base, inAt });
  if (late.kind === 'ineligible') {
    // Không được ân hạn: chữ gửi lên là ghi chú mốc của In, chỉ để Admin đọc, không tạo đơn (ADR 0009).
    const note = a.reason.trim();
    if (note !== '') await writeInNote(deps, actor, a, note);
    return viewResult(await readCard());
  }
  const reason = a.reason.trim();
  if (late.kind === 'askReason' && reason === '') {
    // Bỏ qua lý do không để lại dữ liệu nào, nên ghi đè riêng `late` trên thẻ vừa đọc; tải lại trang trong khung vẫn hỏi lý do.
    const view = await readCard();
    if (view.kind !== 'checkIn' || view.view.state.kind !== 'done') return viewResult(view);
    const state = { ...view.view.state, late: { kind: 'reasonSkipped' as const, lateMinutes: late.lateMinutes } };
    return viewResult({ kind: 'checkIn', view: { ...view.view, state } });
  }
  if (late.kind === 'askReason') {
    await submitRequest(deps, {
      requester: actor,
      draft: {
        type: 'LATE_GRACE',
        workDate: a.workDate,
        shift: a.shift,
        reason,
        note: null,
        submitDeadline: null,
      },
      now,
    });
  }
  return viewResult(await readCard());
}
