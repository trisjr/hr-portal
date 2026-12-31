import type { LateReminderMessage } from '../ports/late-reminder-mail.js';
import type { LocalDate } from '../time.js';
import type { ShiftName } from './attendance.js';

/** Một lần In sau giờ bắt đầu ca, để nhắc (Mail nhắc đi muộn, Tin nhắc đi muộn); không dùng để tính công. */
export interface LateCheckIn {
  date: LocalDate;
  shift: ShiftName;
  checkIn: Date;
  /** Phút trọn từ giờ bắt đầu ca, từ 1; không về 0 trong khung đúng giờ như `shiftLateMinutes`. */
  lateMinutes: number;
  /** Đơn ân hạn của ca; bị từ chối thì `NONE`. */
  grace: 'NONE' | 'PENDING' | 'APPROVED';
}

/** `SENDING`: đang chờ flow. `UNKNOWN`: không có câu trả lời, hoặc service dừng giữa chừng, nên mail có thể đã đi. */
export type LateReminderSendResult = 'SENDING' | 'SENT' | 'FAILED' | 'UNKNOWN';

export interface NewLateReminderSend {
  personnelId: string;
  /** Tháng của số liệu trong mail, `YYYY-MM`. */
  month: string;
  /** Lưu nguyên văn như gửi cho flow. */
  message: LateReminderMessage;
  /** PersonnelID người bấm Send. */
  sentBy: string;
}

/** Một lượt gửi Mail nhắc đi muộn, không kèm nội dung mail. */
export interface LateReminderSend {
  id: string;
  personnelId: string;
  /** Lúc bấm Send. */
  at: Date;
  result: LateReminderSendResult;
}

/** Lượt `SENDING` quá lâu thế này là bị ngắt giữa chừng, thành `UNKNOWN`. Phải dài hơn `LATE_REMINDER_FLOW_TIMEOUT_MS`. */
export const LATE_REMINDER_INTERRUPTED_MS = 2 * 60_000;
