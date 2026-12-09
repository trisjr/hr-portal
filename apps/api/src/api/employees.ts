import type { EmployeeDto, EmployeeImportResultDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { parseCsv } from '../data/import/csv.js';
import { parseEmployeeRows } from '../data/import/hr-csv.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import type { CatalogUnit, Unit } from '../shared/model/unit.js';
import type { SiteDeps } from '../site/deps.js';
import type { Viewer } from '../site/viewer.js';

export const EMPLOYEES_FORBIDDEN = 'Only owner, Admin and CEO can access this page.';
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const UNIT_NOT_FOUND = 'Unit not found.';
const unitInactive = (name: string) => `Unit "${name}" is inactive.`;

/** Cột của file import, cũng là thứ tự cột của file mẫu. */
const COLUMNS = [
  'PersonnelID',
  'FullName',
  'Email',
  'Unit',
  'Role',
  'AttendanceRequired',
  'LogworkRequired',
  'Active',
  'StartDate',
  'EndDate',
  'ShortName',
] as const;

type NewEmployee = Omit<Employee, 'id'>;

/** Cột không bắt buộc của file import và trường tương ứng: thiếu cột thì người đã có giữ giá trị cũ. */
const OPTIONAL_FIELDS = {
  Unit: 'unit',
  AttendanceRequired: 'attendanceRequired',
  LogworkRequired: 'logworkRequired',
  Active: 'active',
  EndDate: 'endDate',
  UnitHistory: 'unitHistory',
  ShortName: 'shortName',
} as const satisfies Record<string, keyof NewEmployee>;

/** Kết quả đọc và kiểm tra: `errors` khác rỗng thì không ghi gì. */
export type EmployeeWrite<T> = { kind: 'invalid'; errors: string[] } | { kind: 'ok'; value: T };

export const canManageEmployees = (v: Viewer) => v.isOwner || (v.employee !== null && hasAdminRights(v.employee.role));

export const byPersonnelId = (a: Pick<Employee, 'personnelId'>, b: Pick<Employee, 'personnelId'>) => (a.personnelId < b.personnelId ? -1 : a.personnelId > b.personnelId ? 1 : 0);

export async function employeeList(deps: SiteDeps): Promise<EmployeeDto[]> {
  // Đọc qua cache như các trang khác; ghi xong luôn `refreshCache` nên danh sách thấy ngay người mới.
  return (await deps.employees.list()).sort(byPersonnelId).map((e) => ({
    personnelId: e.personnelId,
    fullName: e.fullName,
    email: e.email,
    unit: e.unit,
    role: e.role,
    attendanceRequired: e.attendanceRequired,
    logworkRequired: e.logworkRequired,
    active: e.active,
    startDate: e.startDate,
    endDate: e.endDate,
    shortName: e.shortName,
  }));
}

/** Email đã thuộc người khác trong DB (không tính người cùng mã, vì cùng mã là ghi đè). */
function emailConflicts(rows: NewEmployee[], existing: Employee[]): string[] {
  const owners = new Map(existing.map((e) => [e.email.toLowerCase(), e.personnelId]));
  return rows.flatMap((r) => {
    const owner = owners.get(r.email.toLowerCase());
    return owner !== undefined && owner !== r.personnelId ? [`Email "${r.email}" is already assigned to ${owner}`] : [];
  });
}

/** Mã người khác trong DB đang giữ tên ngắn của `row` (không phân biệt hoa thường, không tính người cùng mã). */
function shortNameHolder(row: NewEmployee, existing: Employee[]): string | undefined {
  const short = row.shortName?.toLowerCase();
  if (short === undefined) return undefined;
  return existing.find((e) => e.shortName?.toLowerCase() === short && e.personnelId !== row.personnelId)?.personnelId;
}

/**
 * Đọc body JSON của form thành một hàng, cùng kiểm tra với import. `unitId` là id một Unit đang dùng trong danh mục
 * (chuỗi rỗng: không có Unit); Unit ngừng dùng chỉ được giữ khi đó là `current`, Unit hiện tại của người được sửa,
 * và người đó lưu ở trạng thái không Active.
 */
function parseFormBody(
  body: Record<string, unknown>,
  units: CatalogUnit[],
  current: Unit | null = null,
): EmployeeWrite<NewEmployee> {
  const cell = (key: string) => {
    const v = body[key];
    return typeof v === 'string' ? v : typeof v === 'boolean' ? String(v) : '';
  };
  // Cột Unit để trống: Unit lấy theo `unitId` bên dưới, không theo tên.
  const keys = [
    'personnelId',
    'fullName',
    'email',
    null,
    'role',
    'attendanceRequired',
    'logworkRequired',
    'active',
    'startDate',
    'endDate',
    'shortName',
  ];
  const parsed = parseEmployeeRows([[...COLUMNS], keys.map((k) => (k === null ? '' : cell(k)))], null);
  // Một hàng duy nhất: bỏ tiền tố số dòng ("2: ").
  const errors = parsed.errors.map((e) => e.replace(/^\d+: /, ''));
  const unitId = cell('unitId');
  const unit = unitId === '' ? null : units.find((u) => u.id === unitId);
  if (unit === undefined) return { kind: 'invalid', errors: [...errors, UNIT_NOT_FOUND] };
  if (errors.length > 0) return { kind: 'invalid', errors };
  const row = parsed.rows[0]!;
  if (unit !== null && !unit.active && (row.active || unit.id !== current?.id)) {
    return { kind: 'invalid', errors: [unitInactive(unit.name)] };
  }
  return { kind: 'ok', value: { ...row, unit: unit && { id: unit.id, name: unit.name } } };
}

/** Ghi một hàng từ form nếu email và tên ngắn không thuộc người khác, rồi trả bản mới qua cache. */
async function saveFormRow(deps: SiteDeps, row: NewEmployee, existing: Employee[]): Promise<EmployeeWrite<EmployeeDto>> {
  const holder = shortNameHolder(row, existing);
  const conflicts = [
    ...emailConflicts([row], existing),
    ...(holder === undefined ? [] : [`Short name "${row.shortName}" is already assigned to ${holder}`]),
  ];
  if (conflicts.length > 0) return { kind: 'invalid', errors: conflicts };
  await deps.hrWriter.upsertEmployee(row);
  await deps.refreshCache();
  return { kind: 'ok', value: (await employeeList(deps)).find((e) => e.personnelId === row.personnelId)! };
}

/** Thêm một người từ form. Mã đã có thì báo lỗi, không ghi đè (ghi đè dùng import). */
export async function addEmployee(deps: SiteDeps, body: Record<string, unknown>): Promise<EmployeeWrite<EmployeeDto>> {
  const parsed = parseFormBody(body, await deps.units.list());
  if (parsed.kind === 'invalid') return parsed;
  const row = parsed.value;
  const existing = await deps.employees.list();
  if (existing.some((e) => e.personnelId === row.personnelId)) {
    return { kind: 'invalid', errors: [`Employee ID "${row.personnelId}" already exists.`] };
  }
  return saveFormRow(deps, row, existing);
}

/**
 * Sửa một người từ form: mã lấy từ đường dẫn (bỏ qua `personnelId` trong body), không có thì `not-found`.
 * Form không có lịch sử Unit và Sync ClickUp (người đó tự bật) nên giữ `unitHistory`, `clickUpSyncEnabled` hiện tại.
 */
export async function updateEmployee(
  deps: SiteDeps,
  personnelId: string,
  body: Record<string, unknown>,
): Promise<EmployeeWrite<EmployeeDto> | { kind: 'not-found' }> {
  const existing = await deps.employees.list();
  const current = existing.find((e) => e.personnelId === personnelId);
  if (current === undefined) return { kind: 'not-found' };
  const parsed = parseFormBody({ ...body, personnelId }, await deps.units.list(), current.unit);
  if (parsed.kind === 'invalid') return parsed;
  return saveFormRow(
    deps,
    { ...parsed.value, unitHistory: current.unitHistory, clickUpSyncEnabled: current.clickUpSyncEnabled },
    existing,
  );
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  // Ô ngày của Excel về dạng `Date` theo UTC; ô true/false về dạng boolean.
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'boolean') return String(v);
  return cell.text;
}

/** Sheet đầu tiên thành bảng chuỗi; bỏ các hàng trống ở cuối (Excel hay để lại hàng đã định dạng). */
async function readXlsx(data: ArrayBuffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  const sheet = wb.worksheets[0];
  if (sheet === undefined) return [];
  const table: string[][] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c++) cells.push(cellText(row.getCell(c)));
    table.push(cells);
  }
  while (table.length > 0 && table.at(-1)!.every((c) => c.trim() === '')) table.pop();
  return table;
}

/**
 * Nhập nhân viên từ file `.csv` (UTF-8) hoặc `.xlsx` (sheet đầu), cột như `import:hr`.
 * Có lỗi ở bất kỳ dòng nào thì không ghi gì; hợp lệ hết thì thêm người mới, ghi đè người cùng mã.
 * Ghi đè chỉ theo các cột có trong file: cột không bắt buộc mà file không có thì người đã có giữ giá trị cũ
 * (ô trống trong cột có mặt vẫn theo quy ước của `import:hr`: trống là true hoặc xóa).
 */
export async function importEmployees(deps: SiteDeps, file: File): Promise<EmployeeWrite<EmployeeImportResultDto>> {
  const name = file.name.toLowerCase();
  let table: string[][];
  try {
    if (name.endsWith('.csv')) table = parseCsv(await file.text());
    else if (name.endsWith('.xlsx')) table = await readXlsx(await file.arrayBuffer());
    else return { kind: 'invalid', errors: ['Only .csv or .xlsx files are supported.'] };
  } catch {
    return { kind: 'invalid', errors: ['Could not read file. Please check that it is a valid .csv or .xlsx file.'] };
  }
  const units = await deps.units.list();
  const parsed = parseEmployeeRows(table, units);
  if (parsed.errors.length > 0) return { kind: 'invalid', errors: parsed.errors };
  if (parsed.rows.length === 0) return { kind: 'invalid', errors: ['File contains no employee rows.'] };
  const existing = await deps.employees.list();
  const conflicts = emailConflicts(parsed.rows, existing);
  if (conflicts.length > 0) return { kind: 'invalid', errors: conflicts };
  const header = new Set(table[0]!.map((h) => h.trim()));
  const absent = Object.entries(OPTIONAL_FIELDS).filter(([col]) => !header.has(col)).map(([, field]) => field);
  const known = new Map(existing.map((e) => [e.personnelId, e]));
  const merged = parsed.rows.map((row): NewEmployee => {
    const current = known.get(row.personnelId);
    if (current === undefined) return row;
    // File không bao giờ có Sync ClickUp: người đó tự bật, import giữ nguyên.
    return { ...row, ...Object.fromEntries(absent.map((f) => [f, current[f]])), clickUpSyncEnabled: current.clickUpSyncEnabled };
  });
  // File không có cột Unit thì người đã có giữ Unit cũ, có thể là Unit ngừng dùng: không cho người đó thành Active.
  // Không có lỗi đọc nên dòng i của `merged` là dòng i + 2 của file.
  const inactiveUnits = new Map(units.filter((u) => !u.active).map((u) => [u.id, u.name]));
  const unitErrors = merged.flatMap((r, i) => {
    const name = r.unit === null ? undefined : inactiveUnits.get(r.unit.id);
    return name !== undefined && r.active ? [`${i + 2}: Unit "${name}" đã ngừng dùng`] : [];
  });
  if (unitErrors.length > 0) return { kind: 'invalid', errors: unitErrors };
  // Tên ngắn trùng người khác trong DB, tính cả tên ngắn giữ lại khi file không có cột ShortName.
  const shortNameErrors = merged.flatMap((r, i) => {
    const holder = shortNameHolder(r, existing);
    return holder === undefined ? [] : [`${i + 2}: ShortName "${r.shortName}" đã thuộc về ${holder}`];
  });
  if (shortNameErrors.length > 0) return { kind: 'invalid', errors: shortNameErrors };
  for (const row of merged) await deps.hrWriter.upsertEmployee(row);
  await deps.refreshCache();
  const updated = parsed.rows.filter((r) => known.has(r.personnelId)).length;
  return { kind: 'ok', value: { created: parsed.rows.length - updated, updated } };
}
