// Gọi flow Power Automate `HR Portal - Late reminder` để gửi một Mail nhắc đi muộn bằng Outlook (ADR 0019).
import type { BotLogger } from '../bot/deps.js';
import { masker } from '../shared/masker.js';
import {
  LATE_REMINDER_FLOW_TIMEOUT_MS,
  type LateReminderMailPort,
  type LateReminderMailResult,
} from '../shared/ports/late-reminder-mail.js';

const ERROR_BODY_CHARS = 200;

/** Dùng ở development: chỉ ghi log mail đáng lẽ gửi rồi coi như đã gửi. */
export function createLogOnlyLateReminderClient(logger: BotLogger): LateReminderMailPort {
  return {
    send({ to, cc, subject }) {
      logger.info('dev: không gửi Mail nhắc đi muộn', { to, cc, subject });
      return Promise.resolve({ result: 'SENT' });
    },
  };
}

/** Chỉ 200 là đã gửi; mã khác là lỗi; không có câu trả lời (quá hạn, lỗi mạng) là không rõ. `error` đã che URL và secret. */
export function createLateReminderFlowClient(o: {
  url: string;
  secret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): LateReminderMailPort {
  const doFetch = o.fetch ?? fetch;
  const timeoutMs = o.timeoutMs ?? LATE_REMINDER_FLOW_TIMEOUT_MS;
  const mask = masker([o.url, o.secret]);

  return {
    async send({ to, cc, subject, html }): Promise<LateReminderMailResult> {
      let res: Response;
      try {
        res = await doFetch(o.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-HR-Secret': o.secret },
          body: JSON.stringify({ to, cc, subject, html }),
          // Theo chuyển hướng thì 200 của trang khác (như trang đăng nhập) bị tính là đã gửi.
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'TimeoutError') return { result: 'UNKNOWN', error: `Flow không trả lời sau ${timeoutMs} ms` };
        return { result: 'UNKNOWN', error: mask(`Lỗi gọi flow: ${err instanceof Error ? err.message : String(err)}`) };
      }
      if (res.status === 200) return { result: 'SENT' };
      const body = await res.text().catch(() => '');
      return { result: 'FAILED', error: `Flow trả ${res.status} ${mask(body).slice(0, ERROR_BODY_CHARS)}`.trim() };
    },
  };
}
