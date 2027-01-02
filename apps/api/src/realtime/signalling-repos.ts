import type { HrRequest } from '../shared/model/request.js';
import type { AppRepos } from '../shared/ports/app-repos.js';
import type { AttendanceRepo, LogworkDraftRepo, LogworkEntryRepo, RequestRepo } from '../shared/ports/repos.js';
import { APPROVALS_TOPIC, ATTENDANCE_TOPIC, todayTopic, type EventPublisher } from '../shared/ports/events.js';

/** Các cổng ghi được bọc. Thêm cổng ở đây thì mọi nơi nối dây (`service.ts`, server giả dữ liệu của `pnpm dev`) phải đưa cổng đó vào. */
export type SignalledPorts = Pick<AppRepos, 'attendance' | 'requests' | 'logworkEntries' | 'logworkDrafts'>;

/** Ghi bản ghi chấm công thành công thì báo `today` cho chủ bản ghi và `attendance` cho người xem Attendance detail. */
function signallingAttendance(repo: AttendanceRepo, hub: EventPublisher): AttendanceRepo {
  return {
    get: (recordId) => repo.get(recordId),
    listInRange: (from, to, personnelId) => repo.listInRange(from, to, personnelId),
    mutate: async (recordId, fn) => {
      const record = await repo.mutate(recordId, fn);
      hub.publish(todayTopic(record.personnelId));
      hub.publish(ATTENDANCE_TOPIC);
      return record;
    },
  };
}

/**
 * Tạo đơn thành công (như gửi lý do đi muộn) thì báo `today` cho người nộp và `approvals` cho Admin. Đơn đổi trạng
 * thái thì báo `approvals`. Ghi đơn thành công (như Admin quyết) thì báo `today` cho người nộp.
 */
function signallingRequests(repo: RequestRepo, hub: EventPublisher): RequestRepo {
  return {
    create: async (req) => {
      const created = await repo.create(req);
      hub.publish(todayTopic(created.personnelId));
      hub.publish(APPROVALS_TOPIC);
      return created;
    },
    get: (requestId) => repo.get(requestId),
    listInRange: (from, to) => repo.listInRange(from, to),
    mutate: async (requestId, fn) => {
      // `fn` có thể chạy lại khi ghi đụng nhau: trạng thái trước lấy từ lần chạy cuối.
      let before: HrRequest['status'] | undefined;
      const updated = await repo.mutate(requestId, (current) => {
        before = current.status;
        return fn(current);
      });
      hub.publish(todayTopic(updated.personnelId));
      if (updated.status !== before) hub.publish(APPROVALS_TOPIC);
      return updated;
    },
  };
}

/**
 * Decorator quanh các repo ghi, đặt ở chỗ nối dây service (ADR 0006): sau mỗi lần ghi thành công, tính ai bị ảnh
 * hưởng và phát tín hiệu lên `hub`. Handler, job và domain không biết tới hub. Ghi lỗi thì không phát.
 */
export function withSignals<R extends SignalledPorts>(repos: R, hub: EventPublisher): R {
  return {
    ...repos,
    attendance: signallingAttendance(repos.attendance, hub),
    requests: signallingRequests(repos.requests, hub),
    logworkEntries: signallingLogworkEntries(repos.logworkEntries, hub),
    logworkDrafts: signallingLogworkDrafts(repos.logworkDrafts, hub),
  };
}

/** Thêm, sửa, xóa dòng Logwork thành công thì báo `today` cho chủ dòng, để màn Check-out chiều ở mọi thiết bị cùng dòng. */
function signallingLogworkEntries(repo: LogworkEntryRepo, hub: EventPublisher): LogworkEntryRepo {
  return {
    listDay: (personnelId, workDate) => repo.listDay(personnelId, workDate),
    listRange: (personnelId, from, to) => repo.listRange(personnelId, from, to),
    listInRange: (from, to) => repo.listInRange(from, to),
    findByRequestId: (personnelId, requestId) => repo.findByRequestId(personnelId, requestId),
    originOf: (key) => repo.originOf(key),
    add: async (entry, origin) => {
      const added = await repo.add(entry, origin);
      hub.publish(todayTopic(added.personnelId));
      return added;
    },
    update: async (key, fields) => {
      const updated = await repo.update(key, fields);
      if (updated !== null) hub.publish(todayTopic(key.personnelId));
      return updated;
    },
    remove: async (key) => {
      const removed = await repo.remove(key);
      if (removed) hub.publish(todayTopic(key.personnelId));
      return removed;
    },
  };
}

/** Thêm, sửa, gỡ bản nháp logwork thành công thì báo `today` cho chủ bản nháp, để trang Logwork đang mở của chủ tải lại. */
function signallingLogworkDrafts(repo: LogworkDraftRepo, hub: EventPublisher): LogworkDraftRepo {
  return {
    list: (personnelId) => repo.list(personnelId),
    findByRequestId: (personnelId, requestId) => repo.findByRequestId(personnelId, requestId),
    add: async (draft) => {
      const added = await repo.add(draft);
      hub.publish(todayTopic(added.personnelId));
      return added;
    },
    update: async (key, fields) => {
      const updated = await repo.update(key, fields);
      if (updated !== null) hub.publish(todayTopic(key.personnelId));
      return updated;
    },
    remove: async (key) => {
      const removed = await repo.remove(key);
      if (removed !== null) hub.publish(todayTopic(key.personnelId));
      return removed;
    },
  };
}
