// Các tập giá trị enum của model, dùng chung cho mọi lớp lưu trữ và báo cáo.

export const SHIFT_STATUSES = [
  'Đúng giờ',
  'Muộn',
  'Nghỉ phép (P)',
  'Nghỉ ốm (Ô)',
  'Nghỉ không lương (KL)',
  'Nghỉ lễ (L)',
  'Vắng (Ro)',
] as const;
export const SOURCE_AUDITS = ['SELF', 'ADMIN_PROXY'] as const;
export const LOGWORK_STATUSES = ['Có', 'Không', 'Đã giải trình', 'Lỗi đọc', 'Không áp dụng'] as const;
export const ATTENDANCE_FLAGS = ['AUTO_OUT_MORNING'] as const;
export const ROLES = ['Member', 'Head', 'Admin', 'CEO'] as const;
export const LEAVE_TYPES = ['P', 'Ô', 'KL'] as const;
export const LEAVE_HALVES = ['FULL_DAY', 'MORNING', 'AFTERNOON'] as const;
export const SHIFTS = ['MORNING', 'AFTERNOON'] as const;
export const REQUEST_TYPES = ['LATE_GRACE', 'MISSING_PUNCH', 'NO_LOGWORK', 'ABSENT_SHIFT'] as const;
export const REQUEST_STATUSES = ['Chờ duyệt', 'Tạm hoãn', 'Đã duyệt', 'Từ chối', 'Quá hạn', 'Đã hủy', 'Đã có logwork'] as const;
export const ADJUSTMENT_SOURCES = ['ADMIN_PROXY', 'ADMIN_DECISION', 'REOPENED', 'ABSENCE_CANCELLED', 'HAS_LOGWORK'] as const;
export const BOT_STATE_KINDS = ['CONVERSATION', 'CARD'] as const;
export const CARD_KINDS = [
  'CHECK_IN',
  'CHECK_OUT',
  'APPROVAL',
  'REPORT',
  'EXPORT_READY',
  'ADMIN_ALERT',
  'ABSENT_SHIFT',
  'ABSENT_DIGEST',
] as const;
/** Nhãn hiển thị của từng `CARD_KINDS`, để báo cáo không lộ mã. */
export const CARD_KIND_LABELS: Record<(typeof CARD_KINDS)[number], string> = {
  CHECK_IN: 'Check-in',
  CHECK_OUT: 'Check-out',
  APPROVAL: 'Approval',
  REPORT: 'Report',
  EXPORT_READY: 'Timesheet',
  ADMIN_ALERT: 'Alert',
  ABSENT_SHIFT: 'Absent shift',
  ABSENT_DIGEST: 'Absent shifts',
};
export const CARD_STATUSES = ['SENDING', 'SENT', 'FAILED'] as const;
export const NOTIFICATION_STATUSES = ['QUEUED', 'SENT', 'FAILED'] as const;
