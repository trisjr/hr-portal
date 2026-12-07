import type { RepoCache } from '../jobs/index.js';
import { holidayWindow } from '../jobs/schedule.js';
import type { Clock } from '../shared/ports/clock.js';
import { localDateOf } from '../shared/time.js';
import { todayTopic, type EventHub } from './hub.js';

type Publisher = Pick<EventHub, 'publish' | 'broadcast'>;

/** Ngày lễ trong khung ảnh hưởng tới hôm nay và Nghỉ phép hôm nay, đọc qua cache. */
async function readToday(cache: RepoCache, now: Date) {
  const today = localDateOf(now);
  const window = holidayWindow(now);
  const [holidays, leaves] = await Promise.all([
    cache.holidays.listInRange(window.from, window.to),
    cache.leaves.listInRange(today, today),
  ]);
  return {
    holidays: new Set(holidays.map((h) => `${h.date}|${h.name}`)),
    leaves: new Map(leaves.map((l) => [`${l.personnelId}|${l.type}|${l.half}`, l.personnelId])),
  };
}

/**
 * Decorator quanh cache Ngày lễ, Nghỉ phép ở chỗ nối dây service (ADR 0006). Trang Today đọc hai thứ này qua cache, nên
 * báo sau khi cache làm mới xong, không báo lúc ghi: báo sớm hơn thì client tải lại vẫn thấy dữ liệu cũ. Ngày lễ trong
 * `holidayWindow` đổi (thêm, đổi tên, xóa) thì báo `today` cho mọi kết nối; Nghỉ phép hôm nay của ai đổi thì báo người
 * đó. Nghỉ phép ghi bằng `import:hr` (tiến trình khác) nên chỉ tới ở lần làm mới kế tiếp, chậm nhất vòng 5 phút.
 * Làm mới lỗi thì không báo.
 */
export function withCacheSignals(cache: RepoCache, hub: Publisher, clock: Clock): RepoCache {
  return {
    ...cache,
    async refresh() {
      const now = clock.now();
      const before = await readToday(cache, now);
      await cache.refresh();
      const after = await readToday(cache, now);
      const holidaysChanged =
        before.holidays.size !== after.holidays.size || [...before.holidays].some((h) => !after.holidays.has(h));
      if (holidaysChanged) hub.broadcast('today');
      const people = new Set<string>();
      for (const [key, personnelId] of before.leaves) if (!after.leaves.has(key)) people.add(personnelId);
      for (const [key, personnelId] of after.leaves) if (!before.leaves.has(key)) people.add(personnelId);
      for (const personnelId of people) hub.publish(todayTopic(personnelId));
    },
  };
}
