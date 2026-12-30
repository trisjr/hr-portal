import { employeeByUpn } from '../bot/identity.js';
import type { Employee } from '../shared/model/employee.js';
import type { SiteDeps } from './deps.js';

export interface Viewer {
  upn: string;
  /** Người `Active` trong `HR_Employees` khớp UPN; `null` khi không nhận ra (kể cả owner). */
  employee: Employee | null;
  isOwner: boolean;
}

/** `email` là email owner trong cấu hình (không phân biệt hoa thường). */
export const isOwnerEmail = (deps: Pick<SiteDeps, 'config'>, email: string) =>
  email.trim().toLowerCase() === deps.config.ownerEmail.trim().toLowerCase();

export async function resolveViewer(deps: SiteDeps, upn: string): Promise<Viewer> {
  const employee = await employeeByUpn(deps, upn);
  const isOwner = isOwnerEmail(deps, upn);
  if (employee === null && !isOwner) deps.logger.info('UPN không khớp nhân viên', { upn });
  return { upn, employee, isOwner };
}
