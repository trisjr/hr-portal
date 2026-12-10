import type { RepoCache } from '../jobs/index.js';
import { calendarWindow } from '../jobs/schedule.js';
import type { Clock } from '../shared/ports/clock.js';
import { localDateOf } from '../shared/time.js';
import { todayTopic, type EventPublisher } from '../shared/ports/events.js';

/** Ngày lễ, Ngày làm thay trong khung ảnh hưởng tới hôm nay và Nghỉ phép hôm nay, đọc qua cache. */
async function readToday(cache: RepoCache, now: Date) {
  const today = localDateOf(now);
  const window = calendarWindow(now);
  const [holidays, swapWorkdays, leaves] = await Promise.all([
    cache.holidays.listInRange(window.from, window.to),
    cache.swapWorkdays.listInRange(window.from, window.to),
    cache.leaves.listInRange(today, today),
  ]);
  return {
    calendar: new Set([
      ...holidays.map((h) => `holiday|${h.date}|${h.name}`),
      ...swapWorkdays.map((s) => `swapWorkday|${s.date}|${s.name}`),
    ]),
    leaves: new Map(leaves.map((l) => [`${l.personnelId}|${l.type}|${l.half}`, l.personnelId])),
  };
}

/**
 * Decorator quanh cache Ngày lễ, Ngày làm thay, Nghỉ phép ở chỗ nối dây service (ADR 0006). Trang Today đọc các thứ
 * này qua cache, nên báo sau khi cache làm mới xong, không báo lúc ghi: báo sớm hơn thì client tải lại vẫn thấy dữ liệu
 * cũ. Ngày lễ hoặc Ngày làm thay trong `calendarWindow` đổi (thêm, đổi tên, xóa) thì báo `today` cho mọi kết nối; Nghỉ
 * phép hôm nay của ai đổi thì báo người đó. Nghỉ phép ghi bằng `import:hr` (tiến trình khác) nên chỉ tới ở lần làm mới kế tiếp, chậm nhất vòng 5 phút.
 * Làm mới lỗi thì không báo.
 */
export function withCacheSignals(cache: RepoCache, hub: EventPublisher, clock: Clock): RepoCache {
  return {
    ...cache,
    async refresh() {
      const now = clock.now();
      const before = await readToday(cache, now);
      await cache.refresh();
      const after = await readToday(cache, now);
      const calendarChanged =
        before.calendar.size !== after.calendar.size || [...before.calendar].some((c) => !after.calendar.has(c));
      if (calendarChanged) hub.broadcast('today');
      const people = new Set<string>();
      for (const [key, personnelId] of before.leaves) if (!after.leaves.has(key)) people.add(personnelId);
      for (const [key, personnelId] of after.leaves) if (!before.leaves.has(key)) people.add(personnelId);
      for (const personnelId of people) hub.publish(todayTopic(personnelId));
    },
  };
}
