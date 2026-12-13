// Cổng ghi dữ liệu nền (Nhân viên, Ngày lễ, Ngày làm thay, tên Unit) cho site; cài đặt ở `jobs/reference-data.ts` (#255).
import type { Employee } from '../model/employee.js';
import type { Holiday, SwapWorkday } from '../model/leave.js';
import type { CatalogUnit } from '../model/unit.js';
import type { LocalDate } from '../time.js';
import type { CalendarClash } from './repos.js';

/** Mọi lượt ghi dữ liệu nền từ site. Kiểu trả về giữ nguyên của writer gốc; ghi bị từ chối thì không làm mới gì. */
export interface ReferenceDataWriter {
  /** Như `HrDataWriter.upsertEmployee`; ghi xong chỉ làm mới cache, không tính lại công. */
  saveEmployee(row: Omit<Employee, 'id'>): Promise<Employee>;
  /**
   * Ghi lần lượt từng dòng rồi làm mới cache đúng một lần. Một dòng ném lỗi thì
   * dừng, vẫn làm mới cache cho các dòng đã ghi rồi mới ném tiếp. Danh sách rỗng thì không ghi, không làm mới gì.
   */
  saveEmployees(rows: Omit<Employee, 'id'>[]): Promise<void>;
  /** Như `UnitRepo.rename`; ghi xong chỉ làm mới cache (Nhân viên trong cache mang tên Unit), không tính lại công. */
  renameUnit(id: string, name: string): Promise<CatalogUnit | 'not-found' | 'duplicate'>;
  /** Như `HolidayWriter.addDates`; ghi xong quét lại và tính lại công các ngày vừa thêm. */
  addHolidays(dates: LocalDate[], name: string): Promise<{ added: Holiday[] } | CalendarClash>;
  /** Như `HolidayWriter.renameDates`; ghi xong chỉ làm mới cache, không tính lại công. */
  renameHolidays(dates: LocalDate[], name: string): Promise<{ renamed: Holiday[] } | { missing: LocalDate[] }>;
  /** Như `HolidayWriter.deleteDates`; ghi xong quét lại và tính lại công các ngày vừa xóa. */
  deleteHolidays(dates: LocalDate[]): Promise<{ deleted: LocalDate[] } | { missing: LocalDate[] }>;
  /** Như `SwapWorkdayWriter.addDate`; ghi xong quét lại và tính lại công ngày đó. */
  addSwapWorkday(date: LocalDate, name: string): Promise<{ added: SwapWorkday } | CalendarClash>;
  /** Như `SwapWorkdayWriter.renameDate`; ghi xong chỉ làm mới cache, không tính lại công. */
  renameSwapWorkday(date: LocalDate, name: string): Promise<SwapWorkday | null>;
  /** Như `SwapWorkdayWriter.deleteDate`; ghi xong quét lại và tính lại công ngày đó. */
  deleteSwapWorkday(date: LocalDate): Promise<boolean>;
}
