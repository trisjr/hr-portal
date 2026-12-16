/**
 * `ADMIN_DECISION`, `REOPENED`: trạng thái một việc Admin xử lý đổi (`recordId` là mã việc, `field` là `Status`).
 * `ABSENCE_CANCELLED`: ca vắng bị hủy vì người đó có mốc In (tự bấm hoặc chấm hộ; `actor` là người ghi mốc).
 * `HAS_LOGWORK`: ngày thiếu logwork xong vì người đó thêm dòng logwork trước khi Admin quyết.
 */
export type AdjustmentSource = 'ADMIN_PROXY' | 'ADMIN_DECISION' | 'REOPENED' | 'ABSENCE_CANCELLED' | 'HAS_LOGWORK';

/** Một item của `HR_Adjustment_Logs`: mỗi trường bị đổi một dòng. */
export interface AdjustmentLog {
  id: string;
  at: Date;
  /** PersonnelID của người thực hiện. */
  actor: string;
  /** PersonnelID của người bị áp dụng. */
  subject: string;
  source: AdjustmentSource;
  recordId: string;
  /** Tên cột SharePoint bị đổi. */
  field: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
}

/** Dòng log của một mốc chấm hộ ghi vào; dòng Xóa mốc (cũng `ADMIN_PROXY`, giá trị mới `null`) không tính. */
export const isProxyPunchLog = (l: AdjustmentLog): boolean => l.source === 'ADMIN_PROXY' && l.newValue !== null;
