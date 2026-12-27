import type { NotificationTarget } from '../model/notification.js';

/** Một dòng `QUEUED` đã tới hạn gửi. */
export interface PendingNotification {
  key: string;
  recipient: string;
  kind: string;
  target: NotificationTarget;
  card: unknown;
  attempts: number;
  createdAt: Date;
  /** ID tin Teams đã gửi: có thì flow cập nhật tin đó thay vì gửi tin mới. */
  messageId: string | null;
  /** Tăng mỗi lần `replaceCard`; kết quả của lượt gửi mang `revision` cũ không ghi đè thẻ mới. */
  revision: number;
}

/** Hàng đợi gửi thông báo qua flow (spec mục 6). Chỉ bản Postgres cài. */
export interface NotificationOutbox {
  /** `kind = 'LOGIN_LINK'`, `workDate` là ngày VN hiện tại. `key` đã có thì không làm gì. */
  enqueueLoginLink(n: { key: string; recipient: string; card: unknown }): Promise<void>;
  /** Dòng `QUEUED` có `next_attempt_at <= now`: `LOGIN_LINK` trước, Tin agent sau cùng (ADR 0018), mỗi nhóm theo `created_at` tăng. */
  listPending(limit: number, now: Date): Promise<PendingNotification[]>;
  /**
   * `SENT`; `LOGIN_LINK` bị xóa `card`. `messageId` khác `null` thì lưu lại. Thẻ đã bị thay sau lượt gửi này
   * (`revision` khác) thì vẫn `QUEUED` để gửi thẻ mới.
   */
  markSent(key: string, revision: number, messageId: string | null): Promise<void>;
  /**
   * `attempts += 1`, ghi `error`. `retryAt = null` thì `FAILED` (`LOGIN_LINK` bị xóa `card`),
   * ngược lại thử lại từ `retryAt`. Thẻ đã bị thay (`revision` khác) thì bỏ qua.
   */
  markAttemptFailed(key: string, revision: number, error: string, retryAt: Date | null): Promise<void>;
  /** Mọi `LOGIN_LINK` `QUEUED` của `recipient` (không phân biệt hoa thường) thành `FAILED` với `error = reason`. */
  cancelPendingLoginLinks(recipient: string, reason: string): Promise<void>;
}
