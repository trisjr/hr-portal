import type { ShiftName } from '../shared/model/attendance.js';
import type { HrRequest } from '../shared/model/request.js';
import { addDays, type LocalDate } from '../shared/time.js';
import type { BotDeps } from './deps.js';
import type { LatePrompt } from './view.js';

/** Đơn của người đó trong [`workDate − 6`, `workDate + 6`]; domain tự lọc theo tuần. */
export async function weekRequestsOf(deps: Pick<BotDeps, 'requests'>, personnelId: string, workDate: LocalDate): Promise<HrRequest[]> {
  const all = await deps.requests.listInRange(addDays(workDate, -6), addDays(workDate, 6));
  return all.filter((r) => r.personnelId === personnelId);
}

const sameShift = (r: HrRequest, type: HrRequest['type'], workDate: LocalDate, shift: ShiftName) =>
  r.type === type && r.workDate === workDate && r.shift === shift;

export type LateDeps = Pick<BotDeps, 'rules' | 'requests' | 'config'>;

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
