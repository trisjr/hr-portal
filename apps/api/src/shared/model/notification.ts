import type { CardIntent } from '../ports/card-sender.js';
import type { LocalDate } from '../time.js';

/** Service ghi `QUEUED`; flow Power Automate ghi `SENT` hoặc `FAILED`. */
export type NotificationStatus = 'QUEUED' | 'SENT' | 'FAILED';

/** `user`: chat 1-1 với `recipient` (UPN). `group`: group chat có ID `recipient` (Nhóm Admin). */
export type NotificationTarget = 'user' | 'group';

/** Item của `HR_Notifications`, `Title = key` (design Power Automate mục 5.2). */
export interface NotificationEntry {
  /** Xem `cardKey`. */
  key: string;
  /** UPN người nhận, hoặc ID group chat khi `target = 'group'`. */
  recipient: string;
  target: NotificationTarget;
  kind: CardIntent['kind'];
  workDate: LocalDate;
  /** Adaptive Card do service dựng, lưu dạng JSON. */
  card: unknown;
  status: NotificationStatus;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewNotification = Pick<NotificationEntry, 'key' | 'recipient' | 'target' | 'kind' | 'workDate' | 'card'>;
