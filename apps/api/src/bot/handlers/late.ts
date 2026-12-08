import { punchNoteOf, recordIdOf, type AttendanceRecord, type PunchNote, type ShiftName } from '../../shared/model/attendance.js';
import type { Employee } from '../../shared/model/employee.js';
import type { HrRequest } from '../../shared/model/request.js';
import { addDays, type LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { notice, type BotDeps } from '../deps.js';
import { slotOf } from '../punches.js';
import { submitRequest } from '../requests.js';
import { viewResult, type ActionResult, type LatePrompt, type View } from '../view.js';
import { isOpen, punchWindow } from '../windows.js';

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
 * Out sớm thẻ Check-in giữ lại: chỉ Out trước khi khung Check-in đóng (Admin chấm hộ về sớm).
 * Out từ lúc khung đóng trở đi là Check-out thường, thuộc thẻ Check-out nên không hiện ở thẻ Check-in.
 */
function earlyOutOf(
  deps: Pick<BotDeps, 'config'>,
  v: { workDate: LocalDate; shift: ShiftName; record: AttendanceRecord | null },
): Date | null {
  const closesAt = punchWindow(v.workDate, 'CHECK_IN', v.shift, deps.config.shifts).end;
  const out = v.record?.[slotOf('CHECK_OUT', v.shift)] ?? null;
  return out !== null && out < closesAt ? out : null;
}

/** Thẻ Check-in bấm ngoài khung: chỉ đọc, không còn nút, giữ mốc In và Out sớm đã ghi. */
export function expiredCheckInView(
  deps: Pick<BotDeps, 'config'>,
  v: { personnelId: string; workDate: LocalDate; shift: ShiftName; record: AttendanceRecord | null },
): View {
  const inAt = v.record?.[slotOf('CHECK_IN', v.shift)] ?? null;
  return {
    kind: 'checkIn',
    view: {
      personnelId: v.personnelId,
      workDate: v.workDate,
      shift: v.shift,
      state: { kind: 'expired', inAt, outAt: earlyOutOf(deps, v) },
    },
  };
}

/** Thẻ Check-in sau khi đã có In. */
export function checkInDoneView(
  deps: Pick<BotDeps, 'config'>,
  v: { personnelId: string; workDate: LocalDate; shift: ShiftName; record: AttendanceRecord; late: LatePrompt },
): View {
  const inSlot = slotOf('CHECK_IN', v.shift);
  const inAt = v.record[inSlot];
  if (inAt === null) throw new Error('checkInDoneView cần mốc In');
  return {
    kind: 'checkIn',
    view: {
      personnelId: v.personnelId,
      workDate: v.workDate,
      shift: v.shift,
      state: { kind: 'done', inAt, late: v.late, outAt: earlyOutOf(deps, v), note: punchNoteOf(v.record, inSlot) },
    },
  };
}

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

export async function handleLateReason(
  deps: BotDeps,
  actor: Employee,
  a: Extract<ActionData, { verb: 'lateReason' }>,
): Promise<ActionResult> {
  const now = deps.clock.now();
  const base = { personnelId: actor.personnelId, workDate: a.workDate, shift: a.shift };
  const record = await deps.attendance.get(recordIdOf(a.workDate, actor.personnelId));
  if (!isOpen(punchWindow(a.workDate, 'CHECK_IN', a.shift, deps.config.shifts), now)) {
    return viewResult(expiredCheckInView(deps, { ...base, record }));
  }
  const inAt = record?.[slotOf('CHECK_IN', a.shift)] ?? null;
  if (record === null || inAt === null) {
    return notice('No check-in time recorded for this shift yet. Please check in first.');
  }

  let late = await assessLate(deps, { ...base, inAt });
  if (late.kind === 'ineligible') {
    // Không được ân hạn: chữ gửi lên là ghi chú mốc của In, chỉ để Admin đọc, không tạo đơn (ADR 0009).
    const note = a.reason.trim();
    const updated = note === '' ? record : await writeInNote(deps, actor, a, note);
    return viewResult(checkInDoneView(deps, { ...base, record: updated, late }));
  }
  const reason = a.reason.trim();
  if (late.kind === 'askReason') {
    if (reason === '') {
      late = { kind: 'reasonSkipped', lateMinutes: late.lateMinutes };
    } else {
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
      late = { kind: 'graceRequested', lateMinutes: late.lateMinutes };
    }
  }
  return viewResult(checkInDoneView(deps, { ...base, record, late }));
}
