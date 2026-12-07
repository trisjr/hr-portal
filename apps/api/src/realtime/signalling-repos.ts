import type { AppRepos } from '../shared/ports/app-repos.js';
import type { AttendanceRepo, RequestRepo } from '../shared/ports/repos.js';
import { todayTopic, type EventHub } from './hub.js';

/** Các cổng ghi được bọc. Thêm cổng ở đây thì mọi nơi nối dây (`service.ts`, server giả dữ liệu của `pnpm dev`) phải đưa cổng đó vào. */
export type SignalledPorts = Pick<AppRepos, 'attendance' | 'requests'>;

type Publisher = Pick<EventHub, 'publish'>;

/** Ghi bản ghi chấm công thành công thì báo `today` cho chủ bản ghi. */
function signallingAttendance(repo: AttendanceRepo, hub: Publisher): AttendanceRepo {
  return {
    get: (recordId) => repo.get(recordId),
    listInRange: (from, to) => repo.listInRange(from, to),
    mutate: async (recordId, fn) => {
      const record = await repo.mutate(recordId, fn);
      hub.publish(todayTopic(record.personnelId));
      return record;
    },
  };
}

/** Tạo đơn thành công (như gửi lý do đi muộn) thì báo `today` cho người nộp. */
function signallingRequests(repo: RequestRepo, hub: Publisher): RequestRepo {
  return {
    create: async (req) => {
      const created = await repo.create(req);
      hub.publish(todayTopic(created.personnelId));
      return created;
    },
    get: (requestId) => repo.get(requestId),
    listInRange: (from, to) => repo.listInRange(from, to),
    mutate: async (requestId, fn) => {
      const updated = await repo.mutate(requestId, fn);
      hub.publish(todayTopic(updated.personnelId));
      return updated;
    },
  };
}

/**
 * Decorator quanh các repo ghi, đặt ở chỗ nối dây service (ADR 0006): sau mỗi lần ghi thành công, tính ai bị ảnh
 * hưởng và phát tín hiệu lên `hub`. Handler, job và domain không biết tới hub. Ghi lỗi thì không phát.
 */
export function withSignals<R extends SignalledPorts>(repos: R, hub: Publisher): R {
  return {
    ...repos,
    attendance: signallingAttendance(repos.attendance, hub),
    requests: signallingRequests(repos.requests, hub),
  };
}
