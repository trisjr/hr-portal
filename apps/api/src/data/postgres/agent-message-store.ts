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
import type { Database, Queryable } from './db.js';
import { insertNotification } from './notification-repo.js';

interface Row {
  status: string;
  agent_input: AgentMessageInput;
}

/**
 * Khóa thông báo của Tin agent, theo người gửi nên hai người dùng cùng `requestId` không đụng nhau. `requestId` do
 * agent đặt (dài bao nhiêu, chứa gì cũng được) nên chỉ lấy hash: khóa còn đi vào log và gửi cho flow.
 */
const agentMessageKey = (senderId: string, requestId: string) =>
  `AGENT-${senderId}-${createHash('sha256').update(requestId).digest('hex')}`;

async function findIn(db: Queryable, key: string): Promise<AgentMessage | null> {
  const { rows } = await db.query<Row>('SELECT status, agent_input FROM notifications WHERE key = $1', [key]);
  const row = rows[0];
  return row === undefined ? null : { status: row.status as NotificationStatus, input: row.agent_input };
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
      if (existing !== null) return { existing };
      const now = this.clock.now();
      const { rows: counts } = await tx.query<{ company: number; person: number }>(
        `SELECT count(*)::int AS company, (count(*) FILTER (WHERE sender_id = $1))::int AS person
         FROM notifications WHERE kind = 'AGENT_MESSAGE' AND created_at > $2`,
        [m.senderId, new Date(now.getTime() - AGENT_MESSAGE_LIMITS.windowMs)],
      );
      if (counts[0]!.person >= AGENT_MESSAGE_LIMITS.perPerson) return { limited: 'person' };
      if (counts[0]!.company >= AGENT_MESSAGE_LIMITS.company) return { limited: 'company' };
      const { recipient, target, card, senderId, tokenId, input } = m;
      await insertNotification(
        tx,
        { key, recipient, target, kind: 'AGENT_MESSAGE', workDate: localDateOf(now), card, agent: { senderId, tokenId, input } },
        now,
      );
      return { added: key };
    });
  }
}
