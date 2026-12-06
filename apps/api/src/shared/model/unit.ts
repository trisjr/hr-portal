import type { Employee } from './employee.js';

/** Unit mà nhân viên và bản ghi chấm công tham chiếu (ADR 0004): so sánh theo `id`, hiển thị `name`. */
export interface Unit {
  id: string;
  name: string;
}

/**
 * Một Unit trong danh mục do Admin và owner quản lý. `active = false`: Unit ngừng dùng. `clickUpFolderId`: id Folder
 * ClickUp chứa bản lưu ClickUp của người thuộc Unit (ADR 0005); `null` khi Unit chưa có.
 */
export interface CatalogUnit extends Unit {
  active: boolean;
  clickUpFolderId: string | null;
}

/** Unit `id` trong danh mục `units`; không có thì `undefined`. */
export async function findUnit(units: { list(): Promise<CatalogUnit[]> }, id: string): Promise<CatalogUnit | undefined> {
  return (await units.list()).find((u) => u.id === id);
}

/** Cùng một Unit (theo id); `null` chỉ bằng `null`. */
export const sameUnit = (a: Unit | null, b: Unit | null): boolean =>
  a === null || b === null ? a === b : a.id === b.id;

/** Unit cần đúng 1 Head khi có ít nhất một Member hoặc Head `Active`; Unit chỉ có Admin, CEO thì không. */
export const unitNeedsHead = (
  unit: Unit,
  employees: readonly Pick<Employee, 'active' | 'role' | 'unit'>[],
): boolean => employees.some((e) => e.active && (e.role === 'Member' || e.role === 'Head') && sameUnit(e.unit, unit));
