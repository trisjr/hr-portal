import type { AbsenceDecisionDto, LeaveType, RequestStatus, RequestType, Role, ShiftName, ShiftStatusDto } from '@hr-portal/contract';

/** Display labels matching `apps/api/src/bot/labels.ts`. */

export const EXPIRED_TEXT = 'Expired — ask Admin for a proxy punch if needed';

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
  Sáng: 'Morning',
  Chiều: 'Afternoon',
};

/**
 * Huy hiệu trạng thái ca: Đúng giờ, Muộn, rồi mã ca P, Ô, KL, L, Ro (mã giữ nguyên như bảng công, không dịch). Đúng giờ là
 * badge `quiet` (chữ thường, không nền) để Muộn và mã ca nổi lên giữa bảng.
 */
export const SHIFT_STATUS_BADGES: Record<
  ShiftStatusDto,
  { text: string; variant: 'quiet' | 'warning' | 'info' | 'secondary' | 'destructive' }
> = {
  'Đúng giờ': { text: 'On time', variant: 'quiet' },
  Muộn: { text: 'Late', variant: 'warning' },
  'Nghỉ phép (P)': { text: 'P', variant: 'info' },
  'Nghỉ ốm (Ô)': { text: 'Ô', variant: 'info' },
  'Nghỉ không lương (KL)': { text: 'KL', variant: 'info' },
  'Nghỉ lễ (L)': { text: 'L', variant: 'secondary' },
  'Vắng (Ro)': { text: 'Ro', variant: 'destructive' },
};

/** Mã nghỉ và vắng như trên bảng công, giữ nguyên không dịch (Ro: Vắng không phép). */
export const ABSENCE_CODES: Record<LeaveType | 'Ro', string> = { P: 'P', Ô: 'Ô', KL: 'KL', Ro: 'Ro' };

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  'Chờ duyệt': 'Open',
  'Tạm hoãn': 'Pending',
  'Đã duyệt': 'Accepted',
  'Từ chối': 'Rejected',
  'Quá hạn': 'Expired',
  'Đã hủy': 'Checked in',
  'Đã có logwork': 'Has logwork',
};

/** Ca vắng đã quyết: "Leave (P), full day, time-rule breach", như `absenceLabel` của API. */
export function absenceLabel(a: AbsenceDecisionDto): string {
  const code = { P: 'Leave (P)', KL: 'Unpaid leave (KL)', Ro: 'Absent without leave (Ro)' }[a.code];
  return [code, a.fullDay ? 'full day' : null, a.ruleBreach ? 'time-rule breach' : null].filter(Boolean).join(', ');
}
