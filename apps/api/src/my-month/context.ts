import type { MonthRows } from '../export/columns.js';
import type { DayFact } from '../reports/facts.js';
import type { MonthRef } from '../reports/weeks.js';
import type { Employee } from '../shared/model/employee.js';
import type { ReportDataset } from '../shared/ports/reports.js';

/**
 * Mọi thứ một khối của trang Công của tôi cần cho một tháng của `employee`, tải và dựng một lần cho mọi khối.
 */
export interface MyMonthContext {
  employee: Employee;
  month: MonthRef;
  now: Date;
  /** Đã qua giờ chốt của `month`. */
  closed: boolean;
  /**
   * Dữ liệu của bảng công tháng đó. `employees` chỉ có `employee`; bản ghi, đơn và log vẫn là của mọi người, nên khối đọc
   * thẳng từ đây phải lọc theo `employee`.
   */
  dataset: ReportDataset;
  /** Bảng công nếu xuất lúc này, chỉ có dòng của `employee`: mã từng ca và số của tháng lấy ở đây, không tính lại. */
  monthRows: MonthRows;
  /** Mọi ngày của tháng, cũ nhất trước, từ cùng hàm bảng công dùng. */
  facts: DayFact[];
}
