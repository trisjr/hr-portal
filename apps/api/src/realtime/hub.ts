/**
 * Hub realtime trong bộ nhớ tiến trình (ADR 0006): giữ các kết nối `/api/events` đang mở theo chủ đề và đẩy tín hiệu
 * không kèm dữ liệu. Chỉ đúng khi chạy một instance.
 */

/** Tên sự kiện gửi xuống client. Client nhận thì gọi lại API như khi tải trang. */
export type Signal = 'today' | 'approvals';

/** Chủ đề do server gán theo người xem; client không tự chọn. Tín hiệu là phần trước dấu `:`. */
export type Topic = `today:${string}` | 'approvals';

export const todayTopic = (personnelId: string): Topic => `today:${personnelId}`;

/** Đơn được tạo hoặc đổi trạng thái; chỉ Admin nghe. */
export const APPROVALS_TOPIC: Topic = 'approvals';

const signalOf = (topic: Topic): Signal => topic.split(':')[0] as Signal;

/** Mỗi người tối đa chừng này kết nối; mở thêm thì đóng kết nối cũ nhất. */
export const MAX_CONNECTIONS_PER_PERSON = 10;

/**
 * Một kết nối SSE: `send` đẩy một tín hiệu, `close` đóng kết nối. Hub đóng khi người đó mở quá số kết nối (`evicted`)
 * hoặc khi service dừng (`shutdown`).
 */
export interface Connection {
  send(signal: Signal): void;
  close(reason: 'evicted' | 'shutdown'): void;
}

export interface EventHub {
  /** Đăng ký kết nối của `personnelId` nghe `topics`. Trả hàm gỡ đăng ký, gọi khi kết nối đóng. */
  connect(personnelId: string, topics: Topic[], connection: Connection): () => void;
  /** Đẩy tín hiệu của `topic` tới mọi kết nối đang nghe; không ai nghe thì không làm gì. */
  publish(topic: Topic): void;
  /** Đóng mọi kết nối, gọi lúc tắt service để `server.close()` không phải chờ các stream không bao giờ tự kết thúc. */
  closeAll(): void;
  /** Đẩy `signal` tới mọi kết nối đang mở, mỗi kết nối một lần (như Ngày lễ đổi: ai cũng bị ảnh hưởng). */
  broadcast(signal: Signal): void;
}

interface Entry {
  personnelId: string;
  topics: Topic[];
  connection: Connection;
}

export function createEventHub(): EventHub {
  const byTopic = new Map<Topic, Set<Entry>>();
  // Theo thứ tự mở, cũ nhất trước.
  const byPerson = new Map<string, Entry[]>();

  const detach = (entry: Entry) => {
    const own = byPerson.get(entry.personnelId);
    if (own === undefined || !own.includes(entry)) return;
    own.splice(own.indexOf(entry), 1);
    if (own.length === 0) byPerson.delete(entry.personnelId);
    for (const topic of entry.topics) {
      const set = byTopic.get(topic);
      set?.delete(entry);
      if (set?.size === 0) byTopic.delete(topic);
    }
  };

  return {
    connect(personnelId, topics, connection) {
      const entry: Entry = { personnelId, topics, connection };
      const own = byPerson.get(personnelId) ?? [];
      byPerson.set(personnelId, own);
      own.push(entry);
      for (const topic of topics) {
        const set = byTopic.get(topic) ?? new Set();
        byTopic.set(topic, set);
        set.add(entry);
      }
      while (own.length > MAX_CONNECTIONS_PER_PERSON) {
        const oldest = own[0]!;
        detach(oldest);
        oldest.connection.close('evicted');
      }
      return () => detach(entry);
    },
    publish(topic) {
      for (const entry of byTopic.get(topic) ?? []) entry.connection.send(signalOf(topic));
    },
    closeAll() {
      for (const entry of [...byPerson.values()].flat()) {
        detach(entry);
        entry.connection.close('shutdown');
      }
    },
    broadcast(signal) {
      for (const entry of [...byPerson.values()].flat()) entry.connection.send(signal);
    },
  };
}
