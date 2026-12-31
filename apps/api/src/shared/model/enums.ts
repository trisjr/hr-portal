// Các tập giá trị enum của model, dùng chung cho mọi lớp lưu trữ và báo cáo.
import type { NotificationKind } from './notification.js';

export const SHIFT_STATUSES = [
  'ON_TIME',
  'LATE',
  'P',
  'Ô',
  'KL',
  'L',
  'Ro',
] as const;
export const SOURCE_AUDITS = ['SELF', 'ADMIN_PROXY'] as const;
export const LOGWORK_STATUSES = ['LOGGED', 'MISSING', 'EXPLAINED', 'NOT_REQUIRED'] as const;
export const ATTENDANCE_FLAGS = ['AUTO_OUT_MORNING'] as const;
export const ROLES = ['Member', 'Head', 'Admin', 'CEO'] as const;
export const LEAVE_TYPES = ['P', 'Ô', 'KL'] as const;
export const SHIFTS = ['MORNING', 'AFTERNOON'] as const;
export const REQUEST_TYPES = ['LATE_GRACE', 'MISSING_PUNCH', 'NO_LOGWORK', 'ABSENT_SHIFT'] as const;
export const REQUEST_STATUSES = ['OPEN', 'PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'HAS_LOGWORK'] as const;
export const ADJUSTMENT_SOURCES = ['ADMIN_PROXY', 'ADMIN_DECISION', 'REOPENED', 'ABSENCE_CANCELLED', 'HAS_LOGWORK'] as const;
export const BOT_STATE_KINDS = ['CONVERSATION', 'CARD'] as const;
/** Nhãn hiển thị của từng loại thông báo, để báo cáo không lộ mã. */
export const CARD_KIND_LABELS: Record<NotificationKind, string> = {
  CHECK_IN: 'Check-in',
  CHECK_OUT: 'Check-out',
  PHONE_CHECK_IN: 'Phone check-in',
  APPROVAL: 'Approval',
  REPORT: 'Report',
  EXPORT_READY: 'Timesheet',
  ADMIN_ALERT: 'Alert',
  ABSENT_SHIFT: 'Absent shift',
  ABSENT_DIGEST: 'Absent shifts',
  WEEKLY_LATE_REMINDER: 'Weekly late reminder',
  AGENT_MESSAGE: 'Agent message',
};
export const CARD_STATUSES = ['SENDING', 'SENT', 'FAILED'] as const;
export const NOTIFICATION_STATUSES = ['QUEUED', 'SENT', 'FAILED'] as const;
