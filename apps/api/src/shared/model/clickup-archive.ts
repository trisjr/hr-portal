import type { IsoWeek } from '../time.js';

/**
 * Bản lưu ClickUp (`ClickUpArchive`, ADR 0005): task ClickUp do HR Portal tạo cho một người, một tuần ISO, một hạng mục.
 * `category` là tên hạng mục như lưu trên dòng logwork. Chỉ sửa task qua `taskId` đã lưu, không bao giờ tìm theo tên.
 */
export interface ClickUpArchive {
  personnelId: string;
  week: IsoWeek;
  category: string;
  taskId: string;
  /** List chứa task lúc tạo; task ở lại List đó. */
  listId: string;
  url: string;
}

/** Link các task của các bản lưu, theo tên hạng mục. */
export const archiveTaskLinks = (archives: ClickUpArchive[]): { category: string; url: string }[] =>
  archives
    .map((a) => ({ category: a.category, url: a.url }))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));

/** `noFolder`: người đó không có Unit hoặc Unit chưa có Folder ClickUp, không ghi gì. */
export type ClickUpSyncOutcome = 'synced' | 'failed' | 'noFolder';

/** Lần sync gần nhất của một người, một tuần. */
export interface ClickUpSyncStatus {
  personnelId: string;
  week: IsoWeek;
  at: Date;
  outcome: ClickUpSyncOutcome;
  error: string | null;
}

/** Tuần ISO dạng `YYYY-Www`, ví dụ `2026-W05`. */
export const isoWeekLabel = (w: IsoWeek): string => `${w.year}-W${String(w.week).padStart(2, '0')}`;

/** Ngược của `isoWeekLabel`; sai định dạng thì `null`. */
export function parseIsoWeek(s: string): IsoWeek | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(s);
  if (m === null) return null;
  const week = Number(m[2]);
  return week >= 1 && week <= 53 ? { year: Number(m[1]), week } : null;
}
