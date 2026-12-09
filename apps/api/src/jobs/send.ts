// Gửi thẻ theo nhật ký (Q4, Q5, Q8, design mục 5).
import { createHash } from 'node:crypto';
import type { CardLogEntry } from '../shared/model/bot-state.js';
import { cardKey, targetLabel, type CardIntent, type CardTarget } from '../shared/ports/card-sender.js';
import type { LocalDate } from '../shared/time.js';
import { adminTargets } from './recipients.js';
import type { JobDeps, RunMode } from './types.js';

/** `Đang gửi` mới hơn mốc này có thể là lượt gửi khác đang chạy: không gửi lại (Q5). */
export const SENDING_STALE_MS = 2 * 60_000;

export interface SendItem {
  target: CardTarget;
  /** Dùng để tính `cardKey` và để gửi khi không có `prepare`. */
  intent: CardIntent;
  /**
   * Dựng intent đầy đủ ngay trước khi gửi (dựng báo cáo); chỉ gọi khi thẻ thật sự được gửi.
   * Phải cho cùng `cardKey` với `intent`. Ném lỗi thì cả lượt chạy lỗi (lỗi hạ tầng, Q6).
   */
  prepare?: () => Promise<CardIntent>;
}

export interface SendRun {
  /** Tên lượt chạy, ghi vào cảnh báo (ví dụ `CHECK_IN_AM:2026-12-07`). */
  label: string;
  workDate: LocalDate;
  mode: RunMode;
  now: Date;
}

export interface SendFailure {
  key: string;
  target: CardTarget;
  kind: CardIntent['kind'];
  error: string;
}

export interface SendResult {
  sent: string[];
  failures: SendFailure[];
  /** Thẻ còn `Đang gửi` mới (lượt gửi khác có thể đang chạy): chưa gửi, lượt chạy sau xét lại (Q5). */
  deferred: string[];
}

/** Băm ngắn, ổn định theo nội dung, để khóa cảnh báo đổi khi danh sách đổi (Q8). */
export function shortHash(parts: string[]): string {
  return createHash('sha256').update([...parts].sort().join('\n')).digest('hex').slice(0, 10);
}

/**
 * Có gửi thẻ này không, theo nhật ký (Q5):
 * - vắng: gửi; `Đã gửi`: bỏ qua;
 * - `Đang gửi`: chỉ gửi lại ở `bootstrap` hoặc khi đã cũ hơn 2 phút;
 * - `Lỗi`: không gửi lại (lỗi gửi đã báo Admin; flow Power Automate tự ghi lỗi vào `HR_Notifications`).
 */
export function shouldSend(entry: CardLogEntry | undefined, run: Pick<SendRun, 'mode' | 'now'>): boolean {
  if (entry === undefined) return true;
  switch (entry.status) {
    case 'Đã gửi':
    case 'Lỗi':
      return false;
    case 'Đang gửi':
      return run.mode === 'bootstrap' || run.now.getTime() - entry.updatedAt.getTime() >= SENDING_STALE_MS;
  }
}

/** Nhật ký thẻ của các ngày có trong `intents`, đọc một lần mỗi ngày (Q4). */
export async function loadCardLog(deps: Pick<JobDeps, 'botState'>, dates: LocalDate[]): Promise<Map<string, CardLogEntry>> {
  const lists = await Promise.all([...new Set(dates)].map((d) => deps.botState.listCards(d)));
  return new Map(lists.flat().map((e) => [e.key, e]));
}

/**
 * Gửi các thẻ của một lượt chạy, mỗi thẻ đúng một lần theo nhật ký. Lỗi gửi từng thẻ không ném ra: gom lại
 * và báo Admin một `ADMIN_ALERT` gộp (Q8). Đọc nhật ký hoặc `prepare` lỗi thì ném (lỗi hạ tầng).
 * Chỉ chống trùng đúng khi `deps.cards` là `LoggingCardSender`.
 */
export async function sendOnce(deps: JobDeps, run: SendRun, items: SendItem[]): Promise<SendResult> {
  const result: SendResult = { sent: [], failures: [], deferred: [] };
  if (items.length === 0) return result;
  const log = await loadCardLog(deps, items.map((i) => i.intent.workDate));

  for (const item of items) {
    const key = cardKey(item.target, item.intent);
    const entry = log.get(key);
    if (!shouldSend(entry, run)) {
      if (entry?.status === 'Đang gửi') result.deferred.push(key);
      continue;
    }
    const intent = item.prepare ? await item.prepare() : item.intent;
    try {
      await deps.cards.send(item.target, intent);
      result.sent.push(key);
    } catch (e) {
      deps.logger.error('Không gửi được thẻ', { key, error: String(e) });
      result.failures.push({ key, target: item.target, kind: intent.kind, error: String(e) });
    }
  }
  if (result.failures.length > 0) await alertSendFailures(deps, run, result.failures);
  return result;
}

/** Số thẻ lỗi liệt kê tối đa trong một cảnh báo, và độ dài tối đa của mỗi lỗi: cảnh báo phải nằm gọn trong
 * giới hạn `Payload` của nhật ký thẻ (60.000 ký tự) dù cả công ty lỗi cùng lúc. */
export const ALERT_MAX_LINES = 30;
export const ALERT_MAX_ERROR_CHARS = 200;

export const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max)}…`);

/** Nội dung cảnh báo gộp lỗi gửi của một lượt chạy. */
export function sendFailureMessage(label: string, failures: SendFailure[]): string {
  const lines = failures
    .slice(0, ALERT_MAX_LINES)
    .map((f) => `- ${targetLabel(f.target)}: ${f.kind} (${clip(f.error, ALERT_MAX_ERROR_CHARS)})`);
  const rest = failures.length - ALERT_MAX_LINES;
  return [`Failed to send ${failures.length} cards for ${label}:`, ...lines, ...(rest > 0 ? [`… and ${rest} more cards`] : [])].join('\n');
}

/** Gộp mọi lỗi gửi của một lượt chạy thành một cảnh báo; `alertId` có băm danh sách thẻ lỗi (Q8). */
async function alertSendFailures(deps: JobDeps, run: SendRun, failures: SendFailure[]): Promise<void> {
  await sendAdminAlert(
    deps,
    run,
    `SEND-FAILED-${shortHash(failures.map((f) => f.key))}`,
    sendFailureMessage(run.label, failures),
  );
}

/**
 * Gửi một `ADMIN_ALERT` tới từng Admin và CEO `Active` và owner, mỗi người một lần theo nhật ký riêng. Best-effort:
 * gửi lỗi thì chỉ ghi log, không báo tiếp và không chặn người nhận còn lại (D4).
 */
export async function sendAdminAlert(deps: JobDeps, run: Pick<SendRun, 'workDate' | 'mode' | 'now'>, alertId: string, message: string): Promise<void> {
  const intent: CardIntent = { kind: 'ADMIN_ALERT', workDate: run.workDate, alertId, message };
  let targets: CardTarget[];
  try {
    targets = adminTargets(await deps.employees.list(), deps.config.ownerEmail);
  } catch (e) {
    deps.logger.error('Không gửi được ADMIN_ALERT', { alertId, error: String(e) });
    return;
  }
  for (const target of targets) {
    try {
      const existing = await deps.botState.getCard(cardKey(target, intent));
      if (existing?.status === 'Đã gửi') continue;
      await deps.cards.send(target, intent);
    } catch (e) {
      deps.logger.error('Không gửi được ADMIN_ALERT', { alertId, to: targetLabel(target), error: String(e) });
    }
  }
}
