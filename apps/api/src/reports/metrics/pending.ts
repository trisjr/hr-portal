import type { Role } from '../../shared/model/employee.js';
import { isOpenRequest, type HrRequest, type RequestType } from '../../shared/model/request.js';
import { sameUnit, type Unit } from '../../shared/model/unit.js';
import type { ReportAudience, ReportDataset } from '../../shared/ports/reports.js';
import { localDateOf, type LocalDate } from '../../shared/time.js';

/** Các loại đơn tính là "giải trình" trong báo cáo. */
export const EXPLANATION_TYPES: RequestType[] = ['LATE_GRACE', 'MISSING_PUNCH', 'NO_LOGWORK'];

export interface PendingItem {
  request: HrRequest;
  requesterName: string;
  requesterUnit: Unit | null;
  /** Vai của `request.approver` theo `Employee.role`; `null` khi không tìm thấy. */
  approverRole: Role | null;
  /** Unit của người được giao duyệt. */
  approverUnit: Unit | null;
}

/**
 * Đơn Admin phải xử lý: `Approver` là Admin hoặc CEO (ADR 0012), hoặc không có người duyệt (để trống hoặc không tìm thấy
 * trong `HR_Employees`). Design 9: "Không có ai phù hợp thì báo Admin".
 */
export const waitsForAdmin = (i: PendingItem): boolean =>
  i.approverRole === 'Admin' || i.approverRole === 'CEO' || i.approverRole === null;

/** Ngày VN của `createdAt` (không theo UTC). */
export function createdOnDate(request: HrRequest): LocalDate {
  return localDateOf(request.createdAt);
}

/** Đơn còn mở (`Chờ duyệt` hoặc `Tạm hoãn`), cũ trước. Đơn có `workDate` ngày trước vẫn có mặt. */
export function pendingApprovals(dataset: ReportDataset): PendingItem[] {
  const byId = new Map(dataset.employees.map((e) => [e.personnelId, e]));
  return dataset.requests
    .filter((r) => isOpenRequest(r.status))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((request) => {
      const requester = byId.get(request.personnelId);
      const approver = request.approver === null ? undefined : byId.get(request.approver);
      return {
        request,
        requesterName: requester?.fullName ?? request.personnelId,
        requesterUnit: requester?.unit ?? null,
        approverRole: approver?.role ?? null,
        approverUnit: approver?.unit ?? null,
      };
    });
}

/**
 * Admin: đơn chờ Admin (kể cả đơn chờ CEO và đơn không có người duyệt) và đơn chờ Head (Admin duyệt thay, design 9).
 * Head: chỉ đơn có `Approver` là Head của đúng Unit đó. CEO: tất cả (chỉ để đếm).
 */
export function pendingFor(audience: ReportAudience, items: PendingItem[]): PendingItem[] {
  switch (audience.role) {
    case 'Admin':
      return items.filter((i) => waitsForAdmin(i) || i.approverRole === 'Head');
    case 'Head':
      return items.filter((i) => i.approverRole === 'Head' && sameUnit(i.approverUnit, audience.unit));
    case 'CEO':
      return items;
  }
}
