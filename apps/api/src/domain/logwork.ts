import type { LogworkStatus } from '../shared/model/attendance.js';
import { mustLogWork } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import type { DayInput, LogworkStatusInput } from '../shared/ports/attendance-rules.js';

function isFullDayLeave(leaves: Leave[]): boolean {
  const halves = new Set(leaves.map((l) => l.half));
  return halves.has('Cả ngày') || (halves.has('Sáng') && halves.has('Chiều'));
}

function noLogworkRequest(requests: HrRequest[]): HrRequest | undefined {
  return requests.find((r) => r.type === 'NO_LOGWORK');
}

/**
 * Quy dòng logwork của ngày, nghỉ phép và đơn từ thành `LogworkStatus` (design mục 10, ADR 0003).
 * Ngày thiếu logwork đã quyết thì trạng thái giữ như lúc quyết. Không bao giờ trả `Lỗi đọc`: giá trị đó chỉ còn ở
 * ngày cũ đã lưu.
 */
export function logworkStatusOf(input: LogworkStatusInput): LogworkStatus {
  const { employee, daily, leaves, requests } = input;
  if (!mustLogWork(employee) || isFullDayLeave(leaves)) {
    return 'Không áp dụng';
  }
  const decided = noLogworkRequest(requests)?.status;
  if (decided === 'Đã duyệt') return 'Đã giải trình';
  // Đã Reject thì giữ như lúc quyết: dòng thêm sau không xóa vi phạm (#61).
  if (decided === 'Từ chối') return 'Không';
  return daily.status;
}

/**
 * Ngày thiếu logwork là vi phạm khi `LogworkRequired`, `LogworkStatus = Không`, và đơn `NO_LOGWORK`
 * bị từ chối (ADR 0001: không còn hạn giải trình). `Lỗi đọc` không bao giờ là vi phạm.
 * Nơi gọi chỉ gọi cho ngày trong phạm vi.
 */
export function isLogworkViolation(input: DayInput): boolean {
  if (!mustLogWork(input.employee) || input.record?.logworkStatus !== 'Không') return false;
  return noLogworkRequest(input.requests)?.status === 'Từ chối';
}
