import { logworkStamp } from '../bot/handlers/logwork.js';
import { isoWeekLabel } from '../shared/model/clickup-archive.js';
import type { LogworkEntry } from '../shared/model/logwork.js';
import type { ClickUpTaskContent } from '../shared/ports/clickup.js';
import { dayOfWeek, type IsoWeek, type LocalDate } from '../shared/time.js';

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Tên và mô tả markdown (tiếng Anh) của bản lưu ClickUp cho một người, một tuần, một hạng mục (#103). `days`: ngày làm
 * việc của người đó trong tuần; ngày có dòng mà không nằm trong `days` vẫn có mục. `entries`: các dòng của hạng mục này.
 */
export function formatClickUpArchive(a: {
  displayName: string;
  category: string;
  week: IsoWeek;
  days: LocalDate[];
  entries: LogworkEntry[];
}): ClickUpTaskContent {
  const week = isoWeekLabel(a.week);
  const dates = [...new Set([...a.days, ...a.entries.map((e) => e.workDate)])].sort();
  const parts = [`# Logwork ${week} — ${a.displayName} — ${a.category}`];
  for (const date of dates) {
    parts.push(`### ${WEEKDAY_NAMES[dayOfWeek(date) - 1]} (${date})`);
    const lines = a.entries
      .filter((e) => e.workDate === date)
      .sort((x, y) => x.addedAt.getTime() - y.addedAt.getTime())
      .flatMap((e) => [`- [${logworkStamp(date, e.addedAt)}] ${e.content}`, ...e.links.map((u) => `  - ${u}`)]);
    if (lines.length > 0) parts.push(lines.join('\n'));
  }
  return {
    name: `${a.category} - ${a.displayName} - ${week} - Logwork`,
    markdownDescription: `${parts.join('\n\n')}\n`,
  };
}
