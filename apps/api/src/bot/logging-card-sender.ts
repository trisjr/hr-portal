import type { CardLogEntry } from '../shared/model/bot-state.js';
import { cardKey, type CardIntent, type CardSender, type CardTarget } from '../shared/ports/card-sender.js';
import type { BotStateRepo } from '../shared/ports/repos.js';

/**
 * Ghi nhật ký thẻ vào `HR_Portal_State` quanh mỗi lần gửi (B3): `SENDING`, rồi `SENT` hoặc `FAILED`.
 * Không chống gửi trùng; việc đó và gửi bù nằm ở `src/jobs/`.
 */
export class LoggingCardSender implements CardSender {
  constructor(
    private readonly inner: CardSender,
    private readonly botState: BotStateRepo,
  ) {}

  async send(target: CardTarget, intent: CardIntent): Promise<void> {
    const base: Omit<CardLogEntry, 'updatedAt' | 'status'> = {
      key: cardKey(target, intent),
      workDate: intent.workDate,
      cardKind: intent.kind,
      target,
      intent,
      conversationId: null,
      activityId: null,
      error: null,
    };
    // Không ghi được `SENDING` thì không gửi: thẻ không được đi mà nhật ký không biết.
    await this.botState.putCard({ ...base, status: 'SENDING' });

    try {
      await this.inner.send(target, intent);
    } catch (e) {
      try {
        await this.botState.putCard({ ...base, status: 'FAILED', error: String(e) });
      } catch {
        // Nhật ký vẫn ở `SENDING`; jobs sẽ gửi lại.
      }
      throw e;
    }

    try {
      await this.botState.putCard({ ...base, status: 'SENT' });
    } catch {
      // Thông báo đã vào hàng đợi; nhật ký còn `SENDING` thì jobs có thể gửi lại 1 lần (design mục 5), và
      // `Title` unique của `HR_Notifications` chặn item thứ hai.
    }
  }

  /** Cập nhật không ghi nhật ký: nhật ký chỉ dùng để chống gửi trùng và gửi bù thẻ mới. */
  update(target: CardTarget, intent: CardIntent): Promise<void> {
    return this.inner.update(target, intent);
  }
}
