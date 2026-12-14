// Dữ liệu mẫu dùng chung cho test, UAT và dữ liệu giả phía API: ca làm việc của test, `Employee` và `Unit`.
// Chỉ import từ `shared/` để fixtures của domain dùng được mà domain vẫn thuần.
import type { Employee } from '../model/employee.js';
import type { Unit } from '../model/unit.js';
import type { ShiftConfig } from '../ports/attendance-rules.js';
import { parseLocalDate, parseLocalTime } from '../time.js';

/** Ca của test: sáng 08:00–12:00, chiều 13:30–17:30, đúng giờ trong 15 phút, khung In mở trước 15 phút. */
export const SHIFTS: ShiftConfig = {
  morning: { start: parseLocalTime('08:00'), end: parseLocalTime('12:00') },
  afternoon: { start: parseLocalTime('13:30'), end: parseLocalTime('17:30') },
  onTimeWindowMinutes: 15,
  checkInOpensBeforeMinutes: 15,
};

/**
 * Unit theo tên, id suy từ tên. Mỗi lần gọi trả object mới, để code so Unit theo tham chiếu thay vì theo id thì test đỏ.
 */
export const unitOf = (name: string): Unit => ({ id: `UNIT-${name}`, name });

let employeeSeq = 0;

/**
 * `Employee` chưa có `id` (để seed repo). Mặc định là Member không thuộc Unit, phải chấm công và logwork, đang làm từ
 * 01/01/2026; mặc định không phụ thuộc role. Không truyền `personnelId` thì lấy mã `TNM9xx` mới; họ tên và email suy từ mã.
 */
export function newEmployee(over: Partial<Omit<Employee, 'id'>> = {}): Omit<Employee, 'id'> {
  employeeSeq += 1;
  const personnelId = over.personnelId ?? `TNM9${String(employeeSeq).padStart(2, '0')}`;
  return {
    personnelId,
    fullName: `Người thử ${personnelId}`,
    email: `${personnelId.toLowerCase()}@tenomad.test`,
    unit: null,
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: parseLocalDate('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
    ...over,
  };
}

/** `newEmployee` kèm `id`, mặc định `EMP-<mã>`. */
export function makeEmployee(over: Partial<Employee> = {}): Employee {
  const employee = newEmployee(over);
  return { id: over.id ?? `EMP-${employee.personnelId}`, ...employee };
}
