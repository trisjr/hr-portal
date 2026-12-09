import type { LocalDate } from '../time.js';
import type { Unit } from './unit.js';

export type Role = 'Member' | 'Head' | 'Admin' | 'CEO';

/** Admin và CEO có cùng quyền thao tác: duyệt, xử lý việc Admin, chấm hộ, xuất công, quản lý dữ liệu (ADR 0012). */
export const hasAdminRights = (role: Role): boolean => role === 'Admin' || role === 'CEO';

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

/** Người phải chấm công, đang trong hạn tại `date`. */
export function isEligible(e: Employee, date: LocalDate): boolean {
  return (
    isCounted(e) && date >= e.startDate && (e.endDate === null || date <= e.endDate)
  );
}

/**
 * Người vào mọi số đếm: `AttendanceRequired = Có`, và không phải `Active = Không` mà không có
 * `EndDate` (không biết nghỉ từ ngày nào; hiện ở "Lỗi dữ liệu").
 */
export function isCounted(e: Employee): boolean {
  return e.attendanceRequired && !(!e.active && e.endDate === null);
}

/** Người được nhập logwork: mọi người `Active` (ADR 0013). */
export function mayLogwork(employee: Employee): boolean {
  return employee.active;
}

/** Người phải logwork: có `LogworkRequired` và có chấm công (ADR 0003, ADR 0013). */
export function mustLogwork(employee: Employee): boolean {
  return employee.logworkRequired && employee.attendanceRequired;
}
