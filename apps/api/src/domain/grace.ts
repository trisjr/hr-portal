import { isOpenRequest, type HrRequest } from '../shared/model/request.js';
import type { GraceCheckInput } from '../shared/ports/attendance-rules.js';
import { weekRangeOf } from './calendar.js';

/** Muộn từ ngưỡng này trở lên thì không được ân hạn (design mục 7). */
export const GRACE_LIMIT_MINUTES = 30;

/** `a` được tạo trước `b`: so `createdAt`, bằng nhau thì so `requestId`. */
function createdBefore(a: HrRequest, b: HrRequest): boolean {
  const diff = a.createdAt.getTime() - b.createdAt.getTime();
  return diff !== 0 ? diff < 0 : a.requestId < b.requestId;
}

export function isGraceEligible(input: GraceCheckInput): boolean {
  const { workDate, lateMinutes, hasReason, weekRequests, excludeRequestId } = input;
  if (!(lateMinutes > 0 && lateMinutes < GRACE_LIMIT_MINUTES) || !hasReason) return false;

  const { from, to } = weekRangeOf(workDate);
  const excluded = weekRequests.find((r) => r.requestId === excludeRequestId) ?? null;
  const others = weekRequests.filter(
    (r) =>
      r.type === 'LATE_GRACE' && r.workDate >= from && r.workDate <= to && r.requestId !== excludeRequestId,
  );

  return !others.some(
    (r) =>
      r.status === 'ACCEPTED' || (isOpenRequest(r.status) && (excluded === null || createdBefore(r, excluded))),
  );
}
