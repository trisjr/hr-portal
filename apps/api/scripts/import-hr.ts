/**
 * Nạp nhân viên, nghỉ phép, ngày lễ từ CSV vào DB; xóa nghỉ phép, ngày lễ theo CSV.
 * Không có `--apply` thì chỉ kiểm file và in tóm tắt, không mở DB, nên chưa kiểm cột Unit.
 * Có `--apply` thì kết nối `DATABASE_URL`, chạy migration (tạo schema nếu chưa có), rồi kiểm cột Unit theo danh mục Unit
 * trong DB trước khi ghi: tên Unit lạ hoặc ngừng dùng thì không ghi gì, không tự tạo Unit.
 *
 *   pnpm --filter @hr-portal/api import:hr --employees nv.csv --leaves nghi.csv --holidays le.csv --apply
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseEmployees, parseHolidayDates, parseHolidays, parseLeaves, type ParseResult } from '../src/data/import/hr-csv.js';
import { connectPostgres } from '../src/data/postgres/db.js';
import { createPgRepos } from '../src/data/postgres/index.js';
import { systemClock } from '../src/shared/clock.js';
import { loadConfig } from '../src/shared/config.js';

const USAGE =
  'Cách dùng: import:hr [--employees <file>] [--leaves <file>] [--holidays <file>] ' +
  '[--delete-leaves <file>] [--delete-holidays <file>] [--apply]';

function args() {
  try {
    return parseArgs({
      options: {
        employees: { type: 'string' },
        leaves: { type: 'string' },
        holidays: { type: 'string' },
        'delete-leaves': { type: 'string' },
        'delete-holidays': { type: 'string' },
        apply: { type: 'boolean', default: false },
      },
    }).values;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(USAGE);
    process.exit(2);
  }
}

const opts = args();
let failed = false;

/** Đọc và kiểm một file; lỗi thì in ra và đánh dấu để không ghi gì. */
function load<T>(label: string, file: string | undefined, parse: (text: string) => ParseResult<T>): T[] {
  if (file === undefined) return [];
  let result: ParseResult<T>;
  try {
    result = parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`${label} (${file}): không đọc được file: ${e instanceof Error ? e.message : String(e)}`);
    failed = true;
    return [];
  }
  console.log(`${label} (${file}): ${result.rows.length} dòng hợp lệ, ${result.errors.length} lỗi`);
  for (const err of result.errors) console.error(`  ${label} dòng ${err}`);
  if (result.errors.length > 0) failed = true;
  return result.rows;
}

const employees = load('Nhân viên', opts.employees, (text) => parseEmployees(text, null));
const leaves = load('Nghỉ phép', opts.leaves, parseLeaves);
const holidays = load('Ngày lễ', opts.holidays, parseHolidays);
const deleteLeaves = load('Xóa nghỉ phép', opts['delete-leaves'], parseLeaves);
const deleteHolidays = load('Xóa ngày lễ', opts['delete-holidays'], parseHolidayDates);

const given = [opts.employees, opts.leaves, opts.holidays, opts['delete-leaves'], opts['delete-holidays']];
if (given.every((f) => f === undefined)) {
  console.error('Chưa chọn file nào.');
  console.error(USAGE);
  process.exit(2);
}
if (failed) {
  console.error('Có lỗi, không ghi gì. Sửa file rồi chạy lại.');
  process.exit(1);
}
if (!opts.apply) {
  console.log('Chưa ghi gì (chạy thử). Thêm --apply để ghi vào DB.');
  process.exit(0);
}

const config = loadConfig(process.env);
const db = connectPostgres(config.data.databaseUrl);
try {
  const { writer: w, repos } = await createPgRepos({
    db,
    exportsDir: path.join(config.data.dir, 'exports'),
    baseUrl: config.site.baseUrl,
    clock: systemClock,
    create: true,
  });
  const units = await repos.units.list();
  const withUnits = load('Nhân viên', opts.employees, (text) => parseEmployees(text, units));
  if (failed) throw new Error('cột Unit có tên không dùng được, không ghi gì. Tạo Unit trên trang Units rồi chạy lại.');
  // File không có Sync ClickUp (người đó tự bật trên trang Logwork): người đã có giữ giá trị trong DB.
  const syncEnabled = new Set((await repos.employees.list()).filter((e) => e.clickUpSyncEnabled).map((e) => e.personnelId));
  for (const e of withUnits) await w.upsertEmployee({ ...e, clickUpSyncEnabled: syncEnabled.has(e.personnelId) });
  for (const l of leaves) await w.addLeave(l);
  for (const h of holidays) await w.addHoliday(h);
  let leavesRemoved = 0;
  for (const l of deleteLeaves) {
    if (await w.removeLeave(l)) leavesRemoved++;
    else console.warn(`Cảnh báo: không có nghỉ phép ${l.personnelId} ${l.date} ${l.type} ${l.half} để xóa`);
  }
  let holidaysRemoved = 0;
  for (const date of deleteHolidays) {
    if (await w.removeHoliday(date)) holidaysRemoved++;
    else console.warn(`Cảnh báo: không có ngày lễ ${date} để xóa`);
  }
  console.log('Đã ghi vào cơ sở dữ liệu:');
  console.log(`  nhân viên: ${employees.length}, nghỉ phép: ${leaves.length}, ngày lễ: ${holidays.length}`);
  console.log(`  đã xóa nghỉ phép: ${leavesRemoved}, đã xóa ngày lễ: ${holidaysRemoved}`);
} catch (e) {
  // Ví dụ email đã thuộc nhân viên khác trong DB. Các dòng trước đó đã ghi; sửa file rồi chạy lại không nhân đôi.
  console.error(`Lỗi khi ghi: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
