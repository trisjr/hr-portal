import type { LogworkStatus } from '../shared/model/attendance.js';
import { mustLogwork } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import type { DayInput, LogworkStatusInput } from '../shared/ports/attendance-rules.js';

function isFullDayLeave(leaves: Leave[]): boolean {
  const halves = new Set(leaves.map((l) => l.half));
  return halves.has('FULL_DAY') || (halves.has('MORNING') && halves.has('AFTERNOON'));
}

function noLogworkRequest(requests: HrRequest[]): HrRequest | undefined {
  return requests.find((r) => r.type === 'NO_LOGWORK');
}

/**
 * Quy dòng logwork của ngày, nghỉ phép và đơn từ thành `LogworkStatus` (design mục 10, ADR 0003).
 * Ngày thiếu logwork đã quyết thì trạng thái giữ như lúc quyết. Không bao giờ trả `READ_ERROR`: giá trị đó chỉ còn ở
 * ngày cũ đã lưu.
 */
export function logworkStatusOf(input: LogworkStatusInput): LogworkStatus {
  const { employee, daily, leaves, requests } = input;
  if (isFullDayLeave(leaves)) return 'NOT_REQUIRED';
  // Ngày thiếu logwork đã quyết giữ như lúc quyết, kể cả khi người đó đã thôi phải logwork (ADR 0013).
  const decided = noLogworkRequest(requests)?.status;
  if (decided === 'ACCEPTED') return 'EXPLAINED';
  // Đã Reject thì giữ như lúc quyết: dòng thêm sau không xóa vi phạm (#61).
  if (decided === 'REJECTED') return 'MISSING';
  if (!mustLogwork(employee)) return 'NOT_REQUIRED';
  return daily.status;
}

/**
 * Ngày thiếu logwork là vi phạm khi `LogworkStatus = MISSING` và đơn `NO_LOGWORK` bị từ chối (ADR 0001: không còn hạn
 * giải trình), dù sau đó người đó thôi phải logwork (ADR 0013). `READ_ERROR` không bao giờ là vi phạm.
 * Nơi gọi chỉ gọi cho ngày trong phạm vi.
 */
export function isLogworkViolation(input: DayInput): boolean {
  if (input.record?.logworkStatus !== 'MISSING') return false;
  return noLogworkRequest(input.requests)?.status === 'REJECTED';
}
