import {
  LATE_REMINDER_INTERRUPTED_MS,
  type LateReminderSend,
  type LateReminderSendResult,
  type NewLateReminderSend,
} from '../../shared/model/late-reminder.js';
import type { Clock } from '../../shared/ports/clock.js';
import type { LateReminderSendRepo } from '../../shared/ports/repos.js';
import type { Database, Queryable } from './db.js';

interface Row {
  id: number;
  personnel_id: string;
  started_at: Date;
  result: LateReminderSendResult;
}

const COLUMNS = 'id, personnel_id, started_at, result';

const toSend = (r: Row): LateReminderSend => ({ id: String(r.id), personnelId: r.personnel_id, at: r.started_at, result: r.result });

/** Khóa advisory khi ghi lượt gửi mới: các lượt lần lượt chạy tới khi commit, kể cả từ hai tiến trình lúc deploy. */
const START_LOCK = 4_801_004;

/** Bảng `late_reminder_sends` (ADR 0019). */
export class PgLateReminderSendRepo implements LateReminderSendRepo {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async latest(month: string): Promise<Map<string, LateReminderSend>> {
    await this.closeInterrupted(this.db);
    const { rows } = await this.db.query<Row>(
      `SELECT DISTINCT ON (personnel_id) ${COLUMNS} FROM late_reminder_sends WHERE month = $1 ORDER BY personnel_id, id DESC`,
      [month],
    );
    return new Map(rows.map((r) => [r.personnel_id, toSend(r)]));
  }

  start(send: NewLateReminderSend, lastSeenId: string | null): Promise<{ started: LateReminderSend } | { refused: 'sending' | 'newer' }> {
    const { personnelId, month, message, sentBy } = send;
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [START_LOCK]);
      await this.closeInterrupted(tx);
      const { rows } = await tx.query<Row>(
        `SELECT ${COLUMNS} FROM late_reminder_sends WHERE month = $1 AND personnel_id = $2 ORDER BY id DESC LIMIT 1`,
        [month, personnelId],
      );
      const last = rows[0] === undefined ? null : toSend(rows[0]);
      if (last?.result === 'SENDING') return { refused: 'sending' };
      if ((last?.id ?? null) !== lastSeenId) return { refused: 'newer' };
      const added = await tx.query<Row>(
        `INSERT INTO late_reminder_sends (personnel_id, month, recipient, cc, subject, html, sent_by, started_at, result)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SENDING') RETURNING ${COLUMNS}`,
        [personnelId, month, message.to, JSON.stringify(message.cc), message.subject, message.html, sentBy, this.clock.now()],
      );
      return { started: toSend(added.rows[0]!) };
    });
  }

  async finish(id: string, result: Exclude<LateReminderSendResult, 'SENDING'>): Promise<void> {
    await this.db.query('UPDATE late_reminder_sends SET result = $2 WHERE id = $1', [Number(id), result]);
  }

  private async closeInterrupted(db: Queryable): Promise<void> {
    await db.query("UPDATE late_reminder_sends SET result = 'UNKNOWN' WHERE result = 'SENDING' AND started_at <= $1", [
      new Date(this.clock.now().getTime() - LATE_REMINDER_INTERRUPTED_MS),
    ]);
  }
}
