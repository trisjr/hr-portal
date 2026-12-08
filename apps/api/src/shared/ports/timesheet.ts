// Cổng ghi Bảng giờ sang SharePoint List qua flow Power Automate (ADR 0008). HR Portal chỉ ghi, không đọc lại List.
import type { LocalDate } from '../time.js';

/** Một dòng Bảng giờ: một người một ngày. Giờ là `HH:mm` giờ VN, `null` khi thiếu mốc. */
export interface TimesheetRow {
  /** Mã bản ghi chấm công `ATT-YYYYMMDD-<PersonnelID>`, khóa của dòng trên List. */
  key: string;
  date: LocalDate;
  employeeId: string;
  employeeName: string;
  morningIn: string | null;
  morningOut: string | null;
  afternoonIn: string | null;
  afternoonOut: string | null;
  /** Giờ làm, số giờ thập phân làm tròn 2 chữ số. */
  workedHours: number;
  /**
   * Ghi chú mốc của từng mốc và lý do đơn ân hạn của ca (đặt ở dòng In của ca đó, bất kể trạng thái đơn), mỗi mục một
   * dòng theo thứ tự mốc, dạng `<Mốc> HH:mm: <nội dung>` (ADR 0009). `null` khi không có mục nào.
   */
  notes: string | null;
}

/** `error` không chứa URL hay secret của flow. */
export type TimesheetWriteResult = { ok: true } | { ok: false; error: string };

/** Thời gian tối đa một lần `writeRows`: quá hạn thì cả lô tính là lỗi. */
export const TIMESHEET_BATCH_TIMEOUT_MS = 120_000;

export interface TimesheetPort {
  /**
   * Ghi một lô dòng (tối đa 100); List tạo hoặc sửa từng dòng theo `key`, nên gửi lặp vô hại. Trả lời trong
   * `TIMESHEET_BATCH_TIMEOUT_MS`.
   */
  writeRows(rows: TimesheetRow[]): Promise<TimesheetWriteResult>;
}
