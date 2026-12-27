import type { NewNotification, NotificationEntry, NotificationTarget } from '../../shared/model/notification.js';
import type { AgentMessageInput } from '../../shared/ports/agent-messages.js';
import type { Clock } from '../../shared/ports/clock.js';
import type { NotificationOutbox, PendingNotification } from '../../shared/ports/outbox.js';
import type { NotificationRepo } from '../../shared/ports/repos.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';
import { decodeJson, encodeJson } from './codec.js';
import type { Database, Queryable } from './db.js';

const LOGIN_LINK = 'LOGIN_LINK';

interface Row {
  key: string;
  recipient: string;
  kind: string;
  target: string;
  message_id: string | null;
  revision: number;
  work_date: string;
  card: unknown;
  status: string;
  error: string | null;
  attempts: number;
  next_attempt_at: Date;
  created_at: Date;
  updated_at: Date;
}

const cardOf = (r: Row): unknown => (r.card === null ? null : decodeJson<unknown>(r.card));

/** Thêm một dòng `QUEUED` gửi được ngay; `key` đã có thì không làm gì. `agent` chỉ Tin agent có (ADR 0018). */
export async function insertNotification(
  db: Queryable,
  n: Omit<NewNotification, 'kind'> & { kind: string; agent?: { senderId: string; tokenId: string; input: AgentMessageInput } },
  now: Date,
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (key, recipient, target, kind, work_date, card, status, error, attempts,
       next_attempt_at, created_at, updated_at, sender_id, token_id, agent_input)
     VALUES ($1, $2, $3, $4, $5, $6, 'QUEUED', NULL, 0, $7, $7, $7, $8, $9, $10)
     ON CONFLICT (key) DO NOTHING`,
    [
      n.key,
      n.recipient,
      n.target,
      n.kind,
      n.workDate,
      encodeJson(n.card),
      now,
      n.agent?.senderId ?? null,
      n.agent?.tokenId ?? null,
      n.agent === undefined ? null : encodeJson(n.agent.input),
    ],
  );
}

/**
 * Bảng `notifications`: hàng đợi gửi qua flow. Link đăng nhập (`LOGIN_LINK`) bị xóa `card`
 * khi gửi xong hoặc thành `FAILED`, và không xuất hiện trong `listInRange` (báo cáo).
 */
export class PgNotificationRepo implements NotificationRepo, NotificationOutbox {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  enqueue(n: NewNotification): Promise<void> {
    return insertNotification(this.db, n, this.clock.now());
  }

  async replaceCard(key: string, card: unknown): Promise<boolean> {
    const now = this.clock.now();
    const { rows } = await this.db.query<{ key: string }>(
      `UPDATE notifications SET card = $1, status = 'QUEUED', error = NULL, attempts = 0, next_attempt_at = $2,
         updated_at = $2, revision = revision + 1
       WHERE key = $3 RETURNING key`,
      [encodeJson(card), now, key],
    );
    return rows.length > 0;
  }

  enqueueLoginLink(n: { key: string; recipient: string; card: unknown }): Promise<void> {
    const now = this.clock.now();
    return insertNotification(this.db, { ...n, target: 'user', kind: LOGIN_LINK, workDate: localDateOf(now) }, now);
  }

  async listInRange(from: LocalDate, to: LocalDate): Promise<NotificationEntry[]> {
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM notifications WHERE work_date BETWEEN $1 AND $2 AND kind <> $3 ORDER BY created_at, key COLLATE "C"',
      [from, to, LOGIN_LINK],
    );
    return rows.map((r) => ({
      key: r.key,
      recipient: r.recipient,
      target: r.target as NotificationTarget,
      kind: r.kind as NotificationEntry['kind'],
      workDate: r.work_date as LocalDate,
      card: cardOf(r),
      status: r.status as NotificationEntry['status'],
      error: r.error,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async listPending(limit: number, now: Date): Promise<PendingNotification[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM notifications WHERE status = 'QUEUED' AND next_attempt_at <= $1
       ORDER BY CASE kind WHEN $2 THEN 0 WHEN 'AGENT_MESSAGE' THEN 2 ELSE 1 END, created_at, key COLLATE "C" LIMIT $3`,
      [now, LOGIN_LINK, limit],
    );
    return rows.map((r) => ({
      key: r.key,
      recipient: r.recipient,
      kind: r.kind,
      target: r.target as NotificationTarget,
      card: cardOf(r),
      attempts: r.attempts,
      createdAt: r.created_at,
      messageId: r.message_id,
      revision: r.revision,
    }));
  }

  async markSent(key: string, revision: number, messageId: string | null): Promise<void> {
    await this.db.query(
      `UPDATE notifications SET message_id = COALESCE($1, message_id), updated_at = $2,
         status = CASE WHEN revision = $3 THEN 'SENT' ELSE status END,
         error = CASE WHEN revision = $3 THEN NULL ELSE error END,
         card = CASE WHEN revision = $3 AND kind = $4 THEN NULL ELSE card END
       WHERE key = $5`,
      [messageId, this.clock.now(), revision, LOGIN_LINK, key],
    );
  }

  async markAttemptFailed(key: string, revision: number, error: string, retryAt: Date | null): Promise<void> {
    const now = this.clock.now();
    if (retryAt === null) {
      await this.db.query(
        `UPDATE notifications SET status = 'FAILED', attempts = attempts + 1, error = $1, updated_at = $2,
           card = CASE WHEN kind = $3 THEN NULL ELSE card END
         WHERE key = $4 AND revision = $5`,
        [error, now, LOGIN_LINK, key, revision],
      );
    } else {
      await this.db.query(
        `UPDATE notifications SET attempts = attempts + 1, error = $1, next_attempt_at = $2, updated_at = $3
         WHERE key = $4 AND revision = $5`,
        [error, retryAt, now, key, revision],
      );
    }
  }

  async cancelPendingLoginLinks(recipient: string, reason: string): Promise<void> {
    await this.db.query(
      `UPDATE notifications SET status = 'FAILED', error = $1, card = NULL, updated_at = $2
       WHERE kind = $3 AND status = 'QUEUED' AND lower(recipient) = lower($4)`,
      [reason, this.clock.now(), LOGIN_LINK, recipient],
    );
  }
}
