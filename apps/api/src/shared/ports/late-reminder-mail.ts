// Cổng gửi Mail nhắc đi muộn qua flow Power Automate riêng (ADR 0019).

/** Đúng body gửi cho flow. */
export interface LateReminderMessage {
  to: string;
  /** Rỗng là không có CC. */
  cc: string[];
  subject: string;
  html: string;
}

/**
 * `UNKNOWN`: flow không trả lời kịp hoặc đứt kết nối, nên mail có thể đã đi. `error` không chứa URL hay secret của flow.
 */
export type LateReminderMailResult = { result: 'SENT' } | { result: 'FAILED' | 'UNKNOWN'; error: string };

/**
 * Thời gian tối đa chờ flow. Ngắn hơn 120 giây của Power Automate: để lâu hơn thì nhận 504 và bị tính là lỗi, trong khi
 * mail có thể đã đi.
 */
export const LATE_REMINDER_FLOW_TIMEOUT_MS = 60_000;

export interface LateReminderMailPort {
  /** Gửi đúng một lần, không tự thử lại, không ném lỗi. Trả lời trong `LATE_REMINDER_FLOW_TIMEOUT_MS`. */
  send(message: LateReminderMessage): Promise<LateReminderMailResult>;
}
