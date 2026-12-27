import { createHash } from 'node:crypto';
import type { NotificationStatus } from '../../shared/model/notification.js';
import type { AgentMessage, AgentMessageInput, AgentMessageStore, NewAgentMessage } from '../../shared/ports/agent-messages.js';
import type { Clock } from '../../shared/ports/clock.js';
import { localDateOf } from '../../shared/time.js';
import { encodeJson } from './codec.js';
import type { Database } from './db.js';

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

/** Tin agent trong bảng `notifications` (`kind = 'AGENT_MESSAGE'`). */
export class PgAgentMessageStore implements AgentMessageStore {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async find(senderId: string, requestId: string): Promise<AgentMessage | null> {
    const { rows } = await this.db.query<Row>('SELECT key, status, agent_input FROM notifications WHERE key = $1', [
      agentMessageKey(senderId, requestId),
    ]);
    return rows[0] === undefined ? null : fromRow(rows[0]);
  }

  async add(m: NewAgentMessage): Promise<{ added: boolean; message: AgentMessage }> {
    const now = this.clock.now();
    const { rows } = await this.db.query<Row>(
      `INSERT INTO notifications (key, recipient, target, kind, work_date, card, status, next_attempt_at, created_at,
         updated_at, sender_id, token_id, agent_input)
       VALUES ($1, $2, $3, 'AGENT_MESSAGE', $4, $5, 'QUEUED', $6, $6, $6, $7, $8, $9)
       ON CONFLICT (key) DO NOTHING RETURNING key, status, agent_input`,
      [
        agentMessageKey(m.senderId, m.requestId),
        m.recipient,
        m.target,
        localDateOf(now),
        encodeJson(m.card),
        now,
        m.senderId,
        m.tokenId,
        encodeJson(m.input),
      ],
    );
    if (rows[0] !== undefined) return { added: true, message: fromRow(rows[0]) };
    return { added: false, message: (await this.find(m.senderId, m.requestId))! };
  }
}
