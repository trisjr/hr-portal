import type { ShiftName } from '../shared/model/attendance.js';
import type { RequestStatus, RequestType } from '../shared/model/request.js';
import type { PunchSlot } from './action-data.js';

export const SLOT_LABELS: Record<PunchSlot, string> = {
  inMorning: 'Morning In',
  outMorning: 'Morning Out',
  inAfternoon: 'Afternoon In',
  outAfternoon: 'Afternoon Out',
};

export const REQUEST_TITLE: Record<RequestType, string> = {
  LATE_GRACE: 'Late grace request',
  MISSING_PUNCH: 'Missing punch explanation',
  NO_LOGWORK: 'Missing logwork explanation',
  ABSENT_SHIFT: 'Absent shift',
};

export const SHIFT_LABELS: Record<ShiftName, string> = {
  MORNING: 'Morning',
  AFTERNOON: 'Afternoon',
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  'Chờ duyệt': 'Open',
  'Tạm hoãn': 'Pending',
  'Đã duyệt': 'Accepted',
  'Từ chối': 'Rejected',
  'Quá hạn': 'Expired',
  'Đã hủy': 'Checked in',
  'Đã có logwork': 'Has logwork',
};
