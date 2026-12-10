import type { Employee } from '../model/employee.js';
import type { LogworkEntry } from '../model/logwork.js';
import type { LocalDate } from '../time.js';

export type LogworkLine = Pick<LogworkEntry, 'addedAt' | 'category' | 'content' | 'links'>;

/** `LOGGED`: ngày đó có ít nhất một dòng logwork. `MISSING`: không có dòng nào. */
export interface DailyLogwork {
  status: 'LOGGED' | 'MISSING';
  /** Theo giờ. */
  lines: LogworkLine[];
}

/** Logwork một người một ngày, đọc từ các dòng nhập trên site (ADR 0003). */
export interface LogworkSource {
  getDailyLogwork(employee: Employee, date: LocalDate): Promise<DailyLogwork>;
}
