import { createHash } from 'node:crypto';
import type { NotificationStatus } from '../../shared/model/notification.js';
import {
  AGENT_MESSAGE_LIMITS,
  type AddAgentMessageResult,
  type AgentMessage,
  type AgentMessageInput,
  type AgentMessageStore,
  type NewAgentMessage,
} from '../../shared/ports/agent-messages.js';
import type { Clock } from '../../shared/ports/clock.js';
import { localDateOf } from '../../shared/time.js';
import { encodeJson } from './codec.js';
import type { Database, Queryable } from './db.js';

interface Row {
  key: string;
  status: string;
  agent_input: AgentMessageInput;
}

/**
 * Khóa thông báo của Tin agent, theo người gửi nên hai người dùng cùng `requestId` không đụng nhau. `requestId` do
 * agent đặt (dài bao nhiêu, chứa gì cũng được) nên chỉ lấy hash: khóa còn đi vào log và gửi cho flow.
 */
const agentMessageKey = (senderId: string, requestId: string) =>
  `AGENT-${senderId}-${createHash('sha256').update(requestId).digest('hex')}`;

const fromRow = (r: Row): AgentMessage => ({ key: r.key, status: r.status as NotificationStatus, input: r.agent_input });

async function findIn(db: Queryable, key: string): Promise<AgentMessage | null> {
  const { rows } = await db.query<Row>('SELECT key, status, agent_input FROM notifications WHERE key = $1', [key]);
  return rows[0] === undefined ? null : fromRow(rows[0]);
}

/** Khóa advisory khi thêm Tin agent, chung cho mọi người gửi vì hạn mức tính cả công ty. */
const ADD_LOCK = 4_801_003;

/** Tin agent trong bảng `notifications` (`kind = 'AGENT_MESSAGE'`). */
export class PgAgentMessageStore implements AgentMessageStore {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  find(senderId: string, requestId: string): Promise<AgentMessage | null> {
    return findIn(this.db, agentMessageKey(senderId, requestId));
  }

  add(m: NewAgentMessage): Promise<AddAgentMessageResult> {
    const key = agentMessageKey(m.senderId, m.requestId);
    return this.db.transaction(async (tx) => {
      // Mọi lượt thêm Tin agent lần lượt chạy tới khi commit, để đếm rồi ghi không xen nhau.
      await tx.query('SELECT pg_advisory_xact_lock($1)', [ADD_LOCK]);
      const existing = await findIn(tx, key);
      if (existing !== null) return { added: false, message: existing };
      const now = this.clock.now();
      const { rows: counts } = await tx.query<{ company: number; person: number }>(
        `SELECT count(*)::int AS company, (count(*) FILTER (WHERE sender_id = $1))::int AS person
         FROM notifications WHERE kind = 'AGENT_MESSAGE' AND created_at > $2`,
        [m.senderId, new Date(now.getTime() - AGENT_MESSAGE_LIMITS.windowMs)],
      );
      if (counts[0]!.person >= AGENT_MESSAGE_LIMITS.perPerson) return { limited: 'person' };
      if (counts[0]!.company >= AGENT_MESSAGE_LIMITS.company) return { limited: 'company' };
      const { rows } = await tx.query<Row>(
        `INSERT INTO notifications (key, recipient, target, kind, work_date, card, status, next_attempt_at, created_at,
           updated_at, sender_id, token_id, agent_input)
         VALUES ($1, $2, $3, 'AGENT_MESSAGE', $4, $5, 'QUEUED', $6, $6, $6, $7, $8, $9)
         RETURNING key, status, agent_input`,
        [key, m.recipient, m.target, localDateOf(now), encodeJson(m.card), now, m.senderId, m.tokenId, encodeJson(m.input)],
      );
      return { added: true, message: fromRow(rows[0]!) };
    });
  }
}
