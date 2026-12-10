import type { Employee } from '../model/employee.js';
import type { Holiday, Leave } from '../model/leave.js';
import type { LocalDate } from '../time.js';

/** Ghi dữ liệu HR (nhân viên, nghỉ phép, ngày lễ). Chỉ bản Postgres cài. */
export interface HrDataWriter {
  /**
   * Theo `personnelId`: chưa có thì thêm, có rồi thì ghi đè mọi cột.
   * Email (so không phân biệt hoa thường) đã thuộc người khác thì ném `Error('Email đã thuộc về <personnelId>')`.
   */
  upsertEmployee(e: Omit<Employee, 'id'>): Promise<Employee>;
  /** Trùng `(personnelId, date, type, half)` thì trả bản đã có. */
  addLeave(l: Omit<Leave, 'id'>): Promise<Leave>;
  /** Trùng `date` thì cập nhật `name`. Ngày đã là Ngày làm thay thì ném `Error('Ngày <dd/mm/yyyy> đã là Ngày làm thay')`, không ghi. */
  addHoliday(h: Omit<Holiday, 'id'>): Promise<Holiday>;
  /** Xóa dòng khớp đủ `(personnelId, date, type, half)`; không có dòng nào thì trả `false`. */
  removeLeave(k: Omit<Leave, 'id'>): Promise<boolean>;
  /** Không có dòng nào thì trả `false`. */
  removeHoliday(date: LocalDate): Promise<boolean>;
}
