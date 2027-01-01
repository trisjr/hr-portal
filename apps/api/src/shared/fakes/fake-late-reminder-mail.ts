import type { LateReminderMailPort, LateReminderMailResult, LateReminderMessage } from '../ports/late-reminder-mail.js';

/** Flow Mail nhắc đi muộn giả cho test và `pnpm dev`: không gửi gì, chỉ giữ lại từng mail đã nhận. */
export class FakeLateReminderMail implements LateReminderMailPort {
  readonly mails: LateReminderMessage[] = [];
  /** Câu trả lời cho các mail sau. */
  answer: LateReminderMailResult = { result: 'SENT' };
  /** Chạy sau khi nhận mail, trước khi trả lời: giả lập flow chậm. */
  beforeAnswer: (() => Promise<void>) | null = null;

  async send(message: LateReminderMessage): Promise<LateReminderMailResult> {
    this.mails.push(structuredClone(message));
    await this.beforeAnswer?.();
    return this.answer;
  }
}
