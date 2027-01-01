import type { Employee, Role } from '../../shared/model/employee.js';
import { LEAVE_TYPES, ROLES } from '../../shared/model/enums.js';
import type { Holiday, Leave, LeaveHalf, LeaveType } from '../../shared/model/leave.js';
import type { CatalogUnit, Unit } from '../../shared/model/unit.js';
import { parseLocalDate, type LocalDate } from '../../shared/time.js';
import { parseCsv } from './csv.js';

/** `errors` dạng `"<số dòng>: <cột> <lý do>"`; số dòng là số hàng của bảng, hàng tiêu đề là 1. */
export interface ParseResult<T> {
  rows: T[];
  errors: string[];
}

/**
 * Một hàng dữ liệu, đọc ô theo tên cột. Ô sai thì ghi lỗi `"<cột> <lý do>"` vào `errors` và trả giá trị tạm,
 * để một hàng sai nhiều ô báo đủ từng ô.
 */
class Row {
  readonly errors: string[] = [];

  constructor(
    private readonly header: Map<string, number>,
    private readonly cells: string[],
  ) {}

  text(col: string): string {
    const i = this.header.get(col);
    return i === undefined ? '' : (this.cells[i] ?? '').trim();
  }

  required(col: string): string {
    const v = this.text(col);
    if (v === '') this.errors.push(`${col} bị trống`);
    return v;
  }

  optional(col: string): string | null {
    const v = this.text(col);
    return v === '' ? null : v;
  }

  date(col: string): LocalDate {
    const v = this.required(col);
    return v === '' ? (v as LocalDate) : this.toDate(col, v);
  }

  optionalDate(col: string): LocalDate | null {
    const v = this.optional(col);
    return v === null ? null : this.toDate(col, v);
  }

  /** Ô trống là `true`. */
  bool(col: string): boolean {
    const v = this.text(col).toLowerCase();
    if (v === '' || v === 'true' || v === 'có' || v === '1') return true;
    if (v !== 'false' && v !== 'không' && v !== '0') {
      this.errors.push(`${col} "${this.text(col)}" không hợp lệ (nhận true/false/có/không/1/0)`);
    }
    return false;
  }

  /**
   * Ô tên Unit tra trong danh mục, không phân biệt hoa thường; trống là không có Unit. Tên lạ hoặc Unit ngừng dùng
   * thì lỗi, không tạo Unit (ADR 0004). `units = null`: không tra, luôn `null`.
   */
  unit(col: string, units: CatalogUnit[] | null): Unit | null {
    const v = this.optional(col);
    if (v === null || units === null) return null;
    const found = units.find((u) => u.name.toLowerCase() === v.toLowerCase());
    if (found === undefined) this.errors.push(`${col} "${v}" không có trong danh mục`);
    else if (!found.active) this.errors.push(`${col} "${v}" đã ngừng dùng`);
    return found ? { id: found.id, name: found.name } : null;
  }

  oneOf<T extends string>(col: string, values: readonly T[]): T {
    const v = this.required(col);
    if (v !== '' && !(values as readonly string[]).includes(v)) {
      this.errors.push(`${col} "${v}" không hợp lệ (nhận ${values.join(', ')})`);
    }
    return v as T;
  }

  private toDate(col: string, v: string): LocalDate {
    try {
      return parseLocalDate(v);
    } catch {
      this.errors.push(`${col} "${v}" không hợp lệ (cần dạng YYYY-MM-DD)`);
      return v as LocalDate;
    }
  }
}

/**
 * Đọc bảng có tiêu đề: thiếu cột bắt buộc thì chỉ báo lỗi ở dòng 1. Hàng nào lỗi thì bỏ hàng đó,
 * ghi lỗi và đọc tiếp, để người nhập thấy hết lỗi một lần.
 */
function parseTable<T>(table: string[][], requiredCols: string[], read: (r: Row, line: number) => T): ParseResult<T> {
  const [head = [], ...body] = table;
  const header = new Map(head.map((h, i) => [h.trim(), i]));
  const missing = requiredCols.filter((c) => !header.has(c));
  if (missing.length > 0) return { rows: [], errors: missing.map((c) => `1: ${c} thiếu cột tiêu đề`) };
  const rows: T[] = [];
  const errors: string[] = [];
  body.forEach((cells, i) => {
    const line = i + 2;
    const r = new Row(header, cells);
    const value = read(r, line);
    if (r.errors.length === 0) rows.push(value);
    else errors.push(...r.errors.map((e) => `${line}: ${e}`));
  });
  return { rows, errors };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

/**
 * Cột `Unit` là tên Unit, tra trong `units` (danh mục). `units = null`: chưa có danh mục để tra (chạy thử `import:hr`
 * chưa mở DB); mọi hàng có `unit = null`.
 */
export function parseEmployees(text: string, units: CatalogUnit[] | null): ParseResult<Omit<Employee, 'id'>> {
  return parseEmployeeRows(parseCsv(text), units);
}

/** Như `parseEmployees` nhưng nhận bảng đã tách ô (hàng đầu là tiêu đề), ví dụ đọc từ file Excel. */
export function parseEmployeeRows(table: string[][], units: CatalogUnit[] | null): ParseResult<Omit<Employee, 'id'>> {
  const seen = new Map<string, number>();
  const seenEmail = new Map<string, number>();
  const seenShortName = new Map<string, number>();
  return parseTable(table, ['PersonnelID', 'FullName', 'Email', 'Role', 'StartDate'], (r, line) => {
    const personnelId = r.required('PersonnelID');
    const email = r.required('Email');
    if (email !== '' && !EMAIL_RE.test(email)) r.errors.push(`Email "${email}" không hợp lệ`);
    const e: Omit<Employee, 'id'> = {
      personnelId,
      fullName: r.required('FullName'),
      email,
      unit: r.unit('Unit', units),
      role: r.oneOf<Role>('Role', ROLES),
      attendanceRequired: r.bool('AttendanceRequired'),
      logworkRequired: r.bool('LogworkRequired'),
      active: r.bool('Active'),
      startDate: r.date('StartDate'),
      endDate: r.optionalDate('EndDate'),
      unitHistory: r.optional('UnitHistory'),
      shortName: r.optional('ShortName'),
      // Không có cột trong file: người đó tự bật trên trang Settings; import giữ giá trị cũ (`importEmployees`).
      clickUpSyncEnabled: false,
    };
    const first = seen.get(personnelId);
    if (personnelId !== '' && first !== undefined) {
      r.errors.push(`PersonnelID "${personnelId}" trùng với dòng ${first}`);
    } else if (personnelId !== '') seen.set(personnelId, line);
    const firstEmail = seenEmail.get(email.toLowerCase());
    if (email !== '' && firstEmail !== undefined) r.errors.push(`Email "${email}" trùng với dòng ${firstEmail}`);
    else if (email !== '') seenEmail.set(email.toLowerCase(), line);
    // Tên ngắn: không khoảng trắng, không trùng trong cùng file (không phân biệt hoa thường).
    const shortName = e.shortName;
    if (shortName !== null && /\s/.test(shortName)) r.errors.push(`ShortName "${shortName}" không được chứa khoảng trắng`);
    else if (shortName !== null) {
      const firstShortName = seenShortName.get(shortName.toLowerCase());
      if (firstShortName !== undefined) r.errors.push(`ShortName "${shortName}" trùng với dòng ${firstShortName}`);
      else seenShortName.set(shortName.toLowerCase(), line);
    }
    return e;
  });
}

/**
 * `import:hr` ghi đè người đã có theo `rows` (đọc từ `text`), nhưng giữ Sync ClickUp (file không bao giờ có cột này,
 * người đó tự bật trên trang Settings) và giữ tên ngắn khi file không có cột `ShortName`. Người mới giữ nguyên dòng.
 */
export function keepExistingFields(
  text: string,
  rows: Omit<Employee, 'id'>[],
  existing: Employee[],
): Omit<Employee, 'id'>[] {
  const hasShortName = (parseCsv(text)[0] ?? []).some((h) => h.trim() === 'ShortName');
  const known = new Map(existing.map((e) => [e.personnelId, e]));
  return rows.map((row) => {
    const current = known.get(row.personnelId);
    if (current === undefined) return row;
    return {
      ...row,
      shortName: hasShortName ? row.shortName : current.shortName,
      clickUpSyncEnabled: current.clickUpSyncEnabled,
    };
  });
}

/** Cột `Half` của sổ nghỉ phép giữ chữ HR đang dùng; lưu thành mã (ADR 0014). */
const LEAVE_HALF_OF_CSV: Record<string, LeaveHalf> = { 'Cả ngày': 'FULL_DAY', Sáng: 'MORNING', Chiều: 'AFTERNOON' };

export function parseLeaves(text: string): ParseResult<Omit<Leave, 'id'>> {
  return parseTable(parseCsv(text), ['PersonnelID', 'Date', 'Type', 'Half'], (r) => ({
    personnelId: r.required('PersonnelID'),
    date: r.date('Date'),
    type: r.oneOf<LeaveType>('Type', LEAVE_TYPES),
    half: LEAVE_HALF_OF_CSV[r.oneOf('Half', Object.keys(LEAVE_HALF_OF_CSV))]!,
  }));
}

export function parseHolidays(text: string): ParseResult<Omit<Holiday, 'id'>> {
  return parseTable(parseCsv(text), ['Date', 'Name'], (r) => ({ date: r.date('Date'), name: r.required('Name') }));
}

/** Chỉ cần cột `Date`; dùng cho xóa ngày lễ. */
export function parseHolidayDates(text: string): ParseResult<LocalDate> {
  return parseTable(parseCsv(text), ['Date'], (r) => r.date('Date'));
}
