import type { CardIntent, CardTarget } from '../ports/card-sender.js';
import type { LocalDate } from '../time.js';

export type CardStatus = 'SENDING' | 'SENT' | 'FAILED';

/** Item `Kind = CARD` của `HR_Portal_State`, `Title = key`. */
export interface CardLogEntry {
  /** Xem `cardKey`. */
  key: string;
  workDate: LocalDate;
  cardKind: CardIntent['kind'];
  status: CardStatus;
  target: CardTarget;
  intent: CardIntent;
  conversationId: string | null;
  activityId: string | null;
  error: string | null;
  updatedAt: Date;
}
