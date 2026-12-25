import type { IsoWeek } from '../time.js';

/**
 * Bản lưu ClickUp (`ClickUpArchive`, ADR 0005): task ClickUp do HR Portal tạo cho một người, một tuần ISO, một dự án.
 * `project` là tên dự án như lưu trên dòng logwork. Chỉ sửa task qua `taskId` đã lưu, không bao giờ tìm theo tên.
 */
export interface ClickUpArchive {
  personnelId: string;
  week: IsoWeek;
  project: string;
  taskId: string;
  /** List chứa task lúc tạo; task ở lại List đó. */
  listId: string;
  url: string;
  /** Lúc HR Portal đóng task (job cuối ngày, sau khi tuần đã qua); `null` khi chưa đóng. Đóng một lần, không đóng lại. */
  closedAt: Date | null;
}

/**
 * Tài khoản ClickUp đã khớp của một người (ADR 0016), do Sync ClickUp giữ, không thuộc `Employee`. `email` là email
 * nhân viên lúc khớp: chỉ dùng `clickUpUserId` khi email đó vẫn trùng email hiện tại (không phân biệt hoa thường).
 */
export interface ClickUpUserLink {
  personnelId: string;
  email: string;
  clickUpUserId: string;
  matchedAt: Date;
}

/** Link các task của các bản lưu, theo tên dự án. */
export const archiveTaskLinks = (archives: ClickUpArchive[]): { project: string; url: string }[] =>
  archives
    .map((a) => ({ project: a.project, url: a.url }))
    .sort((a, b) => (a.project < b.project ? -1 : a.project > b.project ? 1 : 0));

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
