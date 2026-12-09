import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import type { HrRequest } from '../shared/model/request.js';
import { canDecideItem } from './admin-item.js';

/**
 * Người ghi vào trường `approver` của đơn: Admin đang hoạt động có PersonnelID nhỏ nhất, trừ người nộp; không còn Admin
 * nào thì CEO đang hoạt động có PersonnelID nhỏ nhất; `null` khi không còn ai quyết được đơn. Thẻ luôn vào Nhóm Admin, và
 * Admin hay CEO nào khác (trừ người nộp) cũng quyết được (`canDecide`).
 */
export function resolveApprover(requester: Employee, employees: Employee[]): Employee | null {
  const deciders = employees
    .filter((e) => e.active && hasAdminRights(e.role) && e.personnelId !== requester.personnelId)
    .sort((a, b) => (a.role === b.role ? a.personnelId.localeCompare(b.personnelId) : a.role === 'Admin' ? -1 : 1));
  return deciders[0] ?? null;
}

/** Mọi đơn do Admin hoặc CEO quyết; Head không quyết đơn nào, và không ai quyết đơn của chính mình. */
export function canDecide(actor: Employee, request: HrRequest): boolean {
  return canDecideItem(actor, request.personnelId);
}
