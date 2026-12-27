// Vòng gửi bảng `notifications` qua các bản flow (spec mục 6, plan T6).
import type { BotLogger } from '../bot/deps.js';
import type { Clock } from '../shared/ports/clock.js';
import type { NotificationOutbox, PendingNotification } from '../shared/ports/outbox.js';
import type { FlowClient, FlowResult } from './flow-client.js';

export const MAX_ATTEMPTS = 5;
export const CONCURRENCY = 5;
export const LOGIN_LINK_TTL_MS = 600_000;
export const DEFAULT_PAUSE_MS = 60_000;
/** Chặn dưới cho thời gian nghỉ sau 429, để `Retry-After: 0` không làm lượt gọi lại flow liên tục. */
const MIN_PAUSE_MS = 1_000;

/** `attempts` là số lần đã thử, tính cả lần vừa lỗi: 1 → 2 phút, 2 → 4, 3 → 8, 4 → 16. */
export function retryDelayMs(attempts: number): number {
  return 2 ** attempts * 60_000;
}

export interface DrainResult {
  sent: number;
  failed: number;
  deferred: boolean;
}

export interface Dispatcher {
  drain(): Promise<DrainResult>;
  kick(): void;
  start(intervalMs?: number): void;
  stop(): Promise<void>;
}

interface Slot {
  client: FlowClient;
  /** epoch ms; bản này bị 429 thì không gọi trước mốc này. */
  pausedUntil: number;
}

type Outcome = 'sent' | 'failed' | 'paused';

export function createDispatcher(d: {
  outbox: NotificationOutbox;
  flows: FlowClient[];
  clock: Clock;
  logger: BotLogger;
}): Dispatcher {
  if (d.flows.length === 0) throw new Error('Dispatcher cần ít nhất một bản flow');
  const slots: Slot[] = d.flows.map((client) => ({ client, pausedUntil: 0 }));
  let turn = 0;
  let running: Promise<DrainResult> | null = null;
  let again = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const activeSlots = (now: Date) => slots.filter((s) => now.getTime() >= s.pausedUntil);

  async function sendOne(n: PendingNotification, slot: Slot, now: Date): Promise<Outcome> {
    if (n.kind === 'LOGIN_LINK' && now.getTime() - n.createdAt.getTime() > LOGIN_LINK_TTL_MS) {
      await d.outbox.markAttemptFailed(n.key, n.revision, 'Hết hạn', null);
      return 'failed';
    }
    // Đã có tin Teams thì cập nhật tin đó (thẻ Nhóm Admin sau khi quyết), chưa có thì gửi tin mới.
    let result: FlowResult;
    let messageId: string | null = null;
    if (n.messageId === null) {
      const posted = await slot.client.post({ key: n.key, recipient: n.recipient, kind: n.kind, target: n.target, card: n.card });
      if (posted.ok) messageId = posted.messageId;
      // Tin agent vào Nhóm dự án không bao giờ được cập nhật.
      if (posted.ok && n.target === 'group' && n.kind !== 'AGENT_MESSAGE' && messageId === null) {
        d.logger.error('Flow không trả messageId cho thẻ Nhóm Admin: thẻ này không cập nhật được sau khi quyết', { key: n.key });
      }
      result = posted;
    } else {
      result = await slot.client.update({ key: n.key, recipient: n.recipient, kind: n.kind, messageId: n.messageId, card: n.card });
    }
    if (result.ok) {
      await d.outbox.markSent(n.key, n.revision, messageId);
      return 'sent';
    }
    if (result.throttled) {
      const pauseMs = Math.max(MIN_PAUSE_MS, result.retryAfterMs ?? DEFAULT_PAUSE_MS);
      slot.pausedUntil = Math.max(slot.pausedUntil, now.getTime() + pauseMs);
      return 'paused';
    }
    const attempts = n.attempts + 1;
    const retryAt =
      result.retryable && attempts < MAX_ATTEMPTS ? new Date(now.getTime() + retryDelayMs(attempts)) : null;
    await d.outbox.markAttemptFailed(n.key, n.revision, result.error, retryAt);
    return 'failed';
  }

  async function once(): Promise<DrainResult> {
    const total: DrainResult = { sent: 0, failed: 0, deferred: false };
    for (;;) {
      const now = d.clock.now();
      const active = activeSlots(now);
      if (active.length === 0) return { ...total, deferred: true };
      const batch = await d.outbox.listPending(CONCURRENCY, now);
      if (batch.length === 0) return total;
      const outcomes = await Promise.all(batch.map((n) => sendOne(n, active[turn++ % active.length]!, now)));
      for (const o of outcomes) if (o !== 'paused') total[o]++;
    }
  }

  function drain(): Promise<DrainResult> {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      const total: DrainResult = { sent: 0, failed: 0, deferred: false };
      do {
        again = false;
        const r = await once();
        total.sent += r.sent;
        total.failed += r.failed;
        total.deferred = r.deferred;
      } while (again);
      return total;
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function kick(): void {
    drain().catch((err: unknown) => {
      d.logger.error('Gửi thông báo qua flow lỗi', { error: err instanceof Error ? err.message : String(err) });
    });
  }

  return {
    drain,
    kick,
    start(intervalMs = 60_000) {
      if (timer !== null) return;
      timer = setInterval(kick, intervalMs);
    },
    async stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      await running?.catch(() => undefined);
    },
  };
}
