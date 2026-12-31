import type { LateReminderMessage } from '../ports/late-reminder-mail.js';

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
