import type { LocalDate } from '../time.js';
import type { ShiftName } from './attendance.js';
import type { REQUEST_STATUSES } from './enums.js';

export type RequestType = 'LATE_GRACE' | 'MISSING_PUNCH' | 'NO_LOGWORK' | 'ABSENT_SHIFT';

/**
 * `Chờ duyệt`: đang mở, chưa ai xử lý. `Tạm hoãn`: Admin chọn Pending, đơn vẫn mở.
 * `Đã hủy`: ca vắng mà người đó đã bấm In sau khi thẻ được gửi (mốc In luôn thắng).
 * `Đã có logwork`: ngày thiếu logwork mà người đó thêm dòng logwork trước khi Admin quyết.
 */
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Đơn còn mở: chưa có kết quả cuối, Admin còn quyết được. */
export const isOpenRequest = (status: RequestStatus): boolean => status === 'Chờ duyệt' || status === 'Tạm hoãn';

/** Một item của `HR_Requests`, khóa là `requestId`. */
export interface HrRequest {
  /** Cột `Title`, xem `requestIdOf`. */
  requestId: string;
  type: RequestType;
  personnelId: string;
  workDate: LocalDate;
  shift: ShiftName | null;
  reason: string;
  note: string | null;
  status: RequestStatus;
  /** PersonnelID người được giao duyệt; `null` khi không tìm được người duyệt. */
  approver: string | null;
  /** PersonnelID người xử lý gần nhất (Accept, Pending hoặc Reject); `null` khi đơn mới hoặc vừa mở lại. */
  decidedBy: string | null;
  decidedAt: Date | null;
  submitDeadline: Date | null;
  /** Cột `CreatedAt` (D10), không dùng cột có sẵn `Created`. */
  createdAt: Date;
  /** Tăng sau mỗi lần xử lý hoặc mở lại; lượt xử lý mang phiên bản cũ thì bị từ chối (ai ghi trước thắng). */
  version: number;
  /** Quyết định của Admin cho ca vắng (`ABSENT_SHIFT` ở `Đã duyệt`); `null` với mọi trường hợp khác. */
  absence: AbsenceDecision | null;
}

/**
 * Quyết định một ca vắng: `P`, `KL`, hoặc `Ro` (vắng không phép, một vi phạm). `fullDay`: chỉ thẻ ca sáng, phủ cả ca
 * chiều. `ruleBreach`: ô "Vi phạm nội quy về thời gian", thêm một vi phạm.
 */
export interface AbsenceDecision {
  code: 'P' | 'KL' | 'Ro';
  fullDay: boolean;
  ruleBreach: boolean;
}

/** Ca vắng ca sáng đã quyết "Full day" của người đó: ca chiều không còn là ca vắng, không cần thẻ chấm công. */
export const isFullDayAbsence = (r: HrRequest): boolean =>
  r.type === 'ABSENT_SHIFT' && r.shift === 'MORNING' && r.status === 'Đã duyệt' && r.absence?.fullDay === true;

/** `absence` bỏ trống là `null`: chỉ ca vắng đã quyết mới có. */
export type NewHrRequest = Omit<HrRequest, 'requestId' | 'createdAt' | 'version' | 'absence'> & { absence?: AbsenceDecision | null };

export function requestIdOf(
  type: RequestType,
  date: LocalDate,
  personnelId: string,
  shift: ShiftName | null,
): string {
  const base = `REQ-${date.replaceAll('-', '')}-${personnelId}-${type}`;
  return shift === null ? base : `${base}-${shift}`;
}
