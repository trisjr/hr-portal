import type { LocalDate } from '../time.js';
import type { Unit } from './unit.js';

export type Role = 'Member' | 'Head' | 'Admin' | 'CEO';

/** Một item của `HR_Employees`. */
export interface Employee {
  id: string;
  personnelId: string;
  fullName: string;
  /** UPN, dùng để nhận ra người đăng nhập site (so không phân biệt hoa thường). */
  email: string;
  /** Chỉ Head bắt buộc thuộc một Unit; Member, Admin và CEO có thể không thuộc Unit nào. */
  unit: Unit | null;
  role: Role;
  attendanceRequired: boolean;
  logworkRequired: boolean;
  active: boolean;
  startDate: LocalDate;
  endDate: LocalDate | null;
  unitHistory: string | null;
  /** Tên ngắn (`ShortName`), ví dụ `TrisJr`: duy nhất không phân biệt hoa thường, không có khoảng trắng. */
  shortName: string | null;
  /** Người đó tự bật Sync ClickUp (`ClickUpSync`, ADR 0005); mặc định tắt. */
  clickUpSyncEnabled: boolean;
}

/** Người phải logwork: chỉ theo `LogworkRequired` (ADR 0003). */
export function logworkApplies(employee: Employee): boolean {
  return employee.logworkRequired;
}
