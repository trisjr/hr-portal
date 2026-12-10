// Phần ghi của `import:hr` (scripts/import-hr.ts), tách ra để test được trên PGlite.
import type { Employee } from '../../shared/model/employee.js';
import type { Holiday, Leave } from '../../shared/model/leave.js';
import { formatDate } from '../../shared/format.js';
import type { HrDataWriter } from '../../shared/ports/hr-writer.js';
import type { SwapWorkdayRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';

/** Những gì một lượt `import:hr` ghi, đã đọc và kiểm từ CSV. */
export interface HrImport {
  employees: Omit<Employee, 'id'>[];
  leaves: Omit<Leave, 'id'>[];
  holidays: Omit<Holiday, 'id'>[];
  deleteLeaves: Omit<Leave, 'id'>[];
  deleteHolidays: LocalDate[];
}

/**
 * Câu lỗi khi có Ngày lễ trong file rơi vào Ngày làm thay đã có (ADR 0015: một ngày không vừa là Ngày lễ vừa là Ngày làm
 * thay); không trùng thì `null`. Chỉ đọc, nên chạy thử cũng gọi được.
 */
export async function swapWorkdayClash(holidays: Pick<Holiday, 'date'>[], swapWorkdays: SwapWorkdayRepo): Promise<string | null> {
  if (holidays.length === 0) return null;
  const dates = [...new Set(holidays.map((h) => h.date))].sort();
  const taken = new Set((await swapWorkdays.listInRange(dates[0]!, dates.at(-1)!)).map((s) => s.date));
  const clash = dates.filter((date) => taken.has(date));
  if (clash.length === 0) return null;
  return `Ngày lễ trùng Ngày làm thay: ${clash.map(formatDate).join(', ')}. Xóa Ngày làm thay đó trên trang Ngày lễ hoặc bỏ dòng khỏi file rồi chạy lại.`;
}

/**
 * Ghi `input` vào DB. Kiểm Ngày lễ trùng Ngày làm thay trước: có trùng thì trả `refused`, không ghi gì. Sau đó ghi lần lượt
 * nhân viên, nghỉ phép, Ngày lễ rồi xóa; một dòng ghi lỗi thì ném lỗi, các dòng trước đã ghi (chạy lại không nhân đôi).
 * Trả số dòng đã xóa và cảnh báo cho dòng xóa không có trong DB.
 */
export async function applyHrImport(
  w: HrDataWriter,
  swapWorkdays: SwapWorkdayRepo,
  input: HrImport,
): Promise<{ refused: string } | { leavesRemoved: number; holidaysRemoved: number; warnings: string[] }> {
  const refused = await swapWorkdayClash(input.holidays, swapWorkdays);
  if (refused !== null) return { refused };
  for (const e of input.employees) await w.upsertEmployee(e);
  for (const l of input.leaves) await w.addLeave(l);
  for (const h of input.holidays) await w.addHoliday(h);
  const warnings: string[] = [];
  let leavesRemoved = 0;
  for (const l of input.deleteLeaves) {
    if (await w.removeLeave(l)) leavesRemoved++;
    else warnings.push(`Cảnh báo: không có nghỉ phép ${l.personnelId} ${l.date} ${l.type} ${l.half} để xóa`);
  }
  let holidaysRemoved = 0;
  for (const date of input.deleteHolidays) {
    if (await w.removeHoliday(date)) holidaysRemoved++;
    else warnings.push(`Cảnh báo: không có ngày lễ ${date} để xóa`);
  }
  return { leavesRemoved, holidaysRemoved, warnings };
}
