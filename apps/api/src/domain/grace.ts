import { isOpenRequest, type HrRequest } from '../shared/model/request.js';
import type { GraceCheckInput } from '../shared/ports/attendance-rules.js';
import type { LocalDate } from '../shared/time.js';
import { weekRangeOf } from './calendar.js';

/** Muộn từ ngưỡng này trở lên thì không được ân hạn (design mục 7). */
export const GRACE_LIMIT_MINUTES = 30;

/** `a` được tạo trước `b`: so `createdAt`, bằng nhau thì so `requestId`. */
function createdBefore(a: HrRequest, b: HrRequest): boolean {
  const diff = a.createdAt.getTime() - b.createdAt.getTime();
  return diff !== 0 ? diff < 0 : a.requestId < b.requestId;
}

/** Đơn Ân hạn của tuần Thứ 2 đến CN chứa `date`. */
function graceRequestsOfWeek(requests: HrRequest[], date: LocalDate): HrRequest[] {
  const { from, to } = weekRangeOf(date);
  return requests.filter((r) => r.type === 'LATE_GRACE' && r.workDate >= from && r.workDate <= to);
}

/** Ân hạn của tuần chứa `date` theo các đơn của một người; đơn bị từ chối không tính. */
export function weeklyGraceOf(requests: HrRequest[], date: LocalDate): 'AVAILABLE' | 'WAITING' | 'USED' {
  const ofWeek = graceRequestsOfWeek(requests, date);
  if (ofWeek.some((r) => r.status === 'ACCEPTED')) return 'USED';
  return ofWeek.some((r) => isOpenRequest(r.status)) ? 'WAITING' : 'AVAILABLE';
}

export function isGraceEligible(input: GraceCheckInput): boolean {
  const { workDate, lateMinutes, hasReason, weekRequests, excludeRequestId } = input;
  if (!(lateMinutes > 0 && lateMinutes < GRACE_LIMIT_MINUTES) || !hasReason) return false;

  const excluded = weekRequests.find((r) => r.requestId === excludeRequestId) ?? null;
  const others = graceRequestsOfWeek(weekRequests, workDate).filter((r) => r.requestId !== excludeRequestId);

  return !others.some(
    (r) =>
      r.status === 'ACCEPTED' || (isOpenRequest(r.status) && (excluded === null || createdBefore(r, excluded))),
  );
}
