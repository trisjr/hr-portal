import type { Employee } from '../shared/model/employee.js';
import type { SiteDeps } from '../site/deps.js';

export const ADMIN_ONLY = 'Only Admin and CEO can access this page.';

export const proxyLabel = (e: Pick<Employee, 'personnelId' | 'fullName' | 'unit'>) => `${e.personnelId} - ${e.fullName}${e.unit ? ` (${e.unit.name})` : ''}`;

/** Người chọn được trong form chấm hộ: đang `Active`, có chấm công, sắp theo mã nhân viên. */
export async function proxyOptions(deps: SiteDeps): Promise<{ personnelId: string; label: string }[]> {
  return (await deps.employees.list())
    .filter((e) => e.active && e.attendanceRequired)
    .sort((a, b) => (a.personnelId < b.personnelId ? -1 : a.personnelId > b.personnelId ? 1 : 0))
    .map((e) => ({ personnelId: e.personnelId, label: proxyLabel(e) }));
}
