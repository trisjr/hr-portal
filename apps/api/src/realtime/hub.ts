import type { Connection, EventHub, Signal, Topic } from '../shared/ports/events.js';

/**
 * Hub realtime trong bộ nhớ tiến trình (ADR 0006): giữ các kết nối `/api/events` đang mở theo chủ đề và đẩy tín hiệu
 * không kèm dữ liệu. Chỉ đúng khi chạy một instance.
 */

const signalOf = (topic: Topic): Signal => topic.split(':')[0] as Signal;

/** Mỗi người tối đa chừng này kết nối; mở thêm thì đóng kết nối cũ nhất. */
export const MAX_CONNECTIONS_PER_PERSON = 10;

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
