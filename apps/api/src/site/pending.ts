import { canDecide } from '../bot/approver.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import { isOpenRequest, type HrRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';
import type { SiteDeps } from './deps.js';

/**
 * Đơn còn mở (`Chờ duyệt`, `Tạm hoãn`) người này quyết được (`canDecide`): chỉ Admin và CEO, mọi đơn trừ đơn của chính
 * mình. Head và Member luôn nhận danh sách rỗng. Kèm tên người nộp, rơi về mã nhân viên nếu không tìm thấy.
 */
export async function pendingForViewer(
  deps: SiteDeps,
  employee: Employee,
  today: LocalDate,
): Promise<{ request: HrRequest; requesterName: string }[]> {
  if (!hasAdminRights(employee.role)) return [];
  const [requests, employees] = await Promise.all([
    deps.requests.listInRange(deps.config.goLiveDate, today),
    deps.employees.list(),
  ]);
  const nameOf = (id: string) => employees.find((e) => e.personnelId === id)?.fullName ?? id;
  return requests
    .filter((r) => isOpenRequest(r.status) && canDecide(employee, r))
    .map((request) => ({ request, requesterName: nameOf(request.personnelId) }));
}
