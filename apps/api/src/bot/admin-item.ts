import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';

/**
 * Vòng đời chung của một việc Admin xử lý (đơn ân hạn; sau này ca vắng, ngày thiếu logwork):
 * Open → Accepted / Rejected / Pending, trong đó Pending vẫn mở. Ai ghi trước thắng nhờ so phiên bản;
 * việc đã quyết chỉ đổi được bằng cách mở lại, bắt buộc có lý do. Hàm ở đây thuần: nơi gọi chạy chúng
 * trong `mutate` của repo để kiểm tra và ghi là một bước.
 */
export interface AdminItem {
  /** PersonnelID người mà việc nói tới. */
  subject: string;
  /** Chưa có kết quả cuối (Open hoặc Pending). */
  open: boolean;
  version: number;
}

/**
 * `FORBIDDEN`: không phải Admin hoặc CEO đang hoạt động, hoặc việc của chính mình. `STALE`: việc đã đổi từ lúc người đó mở
 * (người khác vừa xử lý hoặc mở lại). `NOT_DECIDED`: mở lại việc còn mở. `NO_REASON`: mở lại mà không có lý do.
 */
export type Refusal = 'FORBIDDEN' | 'STALE' | 'NOT_DECIDED' | 'NO_REASON';

/** Chỉ Admin hoặc CEO đang hoạt động xử lý được, và không bao giờ xử lý việc của chính mình. */
export function canDecideItem(actor: Employee, subject: string): boolean {
  return actor.active && hasAdminRights(actor.role) && actor.personnelId !== subject;
}

/** Lý do không cho `actor` xử lý việc đang ở phiên bản `version` (phiên bản người đó đã thấy); `null` là được. */
export function refuseDecision(item: AdminItem, actor: Employee, version: number): Refusal | null {
  if (!canDecideItem(actor, item.subject)) return 'FORBIDDEN';
  if (item.version !== version || !item.open) return 'STALE';
  return null;
}

/** Như `refuseDecision`, cho lượt mở lại một việc đã quyết. */
export function refuseReopen(item: AdminItem, actor: Employee, version: number, reason: string): Refusal | null {
  if (!canDecideItem(actor, item.subject)) return 'FORBIDDEN';
  if (item.version !== version) return 'STALE';
  if (item.open) return 'NOT_DECIDED';
  if (reason.trim() === '') return 'NO_REASON';
  return null;
}

/** Dòng log điều chỉnh cho một lần đổi trạng thái (xử lý hoặc mở lại), hiện trong sheet log của file xuất công. */
export function statusLogEntry(i: {
  at: Date;
  actor: string;
  subject: string;
  itemId: string;
  source: 'ADMIN_DECISION' | 'REOPENED';
  from: string;
  to: string;
  reason: string | null;
}): Omit<AdjustmentLog, 'id'> {
  return {
    at: i.at,
    actor: i.actor,
    subject: i.subject,
    source: i.source,
    recordId: i.itemId,
    field: 'Status',
    oldValue: i.from,
    newValue: i.to,
    reason: i.reason,
  };
}
