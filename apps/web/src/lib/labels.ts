import type { AbsenceDecisionDto, RequestStatus, RequestType, Role, ShiftName, ShiftStatusDto } from '@hr-portal/contract';

/** Display labels matching `apps/api/src/bot/labels.ts`. */

export const EXPIRED_TEXT = 'Not recorded. Ask Admin to add it, or this shift stays incomplete.';

/** Bước tiếp theo ở cuối panel ca có mốc hết hạn (trang Hôm nay), một lần cho cả ca. */
export const EXPIRED_NEXT_STEP = 'Ask Admin to add the missing punch, or this shift stays incomplete.';

export const REQUEST_TITLE: Record<RequestType, string> = {
  LATE_GRACE: 'Late grace request',
  MISSING_PUNCH: 'Missing punch explanation',
  NO_LOGWORK: 'Missing logwork explanation',
  ABSENT_SHIFT: 'Absent shift',
};

export const ROLE_LABELS: Record<Role, string> = {
  Member: 'Member',
  Head: 'Head of Unit',
  Admin: 'HR Admin',
  CEO: 'Executive',
};

export const SLOT_LABELS = {
  inMorning: 'Morning In',
  outMorning: 'Morning Out',
  inAfternoon: 'Afternoon In',
  outAfternoon: 'Afternoon Out',
} as const;

export const SHIFT_LABELS: Record<ShiftName, string> = {
  MORNING: 'Morning',
  AFTERNOON: 'Afternoon',
};

/**
 * Huy hiệu trạng thái ca: Đúng giờ, Muộn, rồi mã ca P, Ô, KL, L, Ro (mã giữ nguyên như bảng công, không dịch). Đúng giờ là
 * badge `quiet` (chữ thường, không nền) để Muộn và mã ca nổi lên giữa bảng.
 */
export const SHIFT_STATUS_BADGES: Record<
  ShiftStatusDto,
  { text: string; variant: 'quiet' | 'warning' | 'info' | 'secondary' | 'destructive' }
> = {
  ON_TIME: { text: 'On time', variant: 'quiet' },
  LATE: { text: 'Late', variant: 'warning' },
  P: { text: 'P', variant: 'info' },
  'Ô': { text: 'Ô', variant: 'info' },
  KL: { text: 'KL', variant: 'info' },
  L: { text: 'L', variant: 'secondary' },
  Ro: { text: 'Ro', variant: 'destructive' },
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  OPEN: 'Open',
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  CANCELLED: 'Checked in',
  HAS_LOGWORK: 'Has logwork',
};

/** Ca vắng đã quyết: "Leave (P), full day, time-rule breach", như `absenceLabel` của API. */
export function absenceLabel(a: AbsenceDecisionDto): string {
  const code = { P: 'Leave (P)', KL: 'Unpaid leave (KL)', Ro: 'Absent without leave (Ro)' }[a.code];
  return [code, a.fullDay ? 'full day' : null, a.ruleBreach ? 'time-rule breach' : null].filter(Boolean).join(', ');
}
