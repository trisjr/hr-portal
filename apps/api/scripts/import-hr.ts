/**
 * Nạp nhân viên, nghỉ phép, ngày lễ từ CSV vào DB; xóa nghỉ phép, ngày lễ theo CSV.
 * Không có `--apply` thì chỉ kiểm file và in tóm tắt, chưa kiểm cột Unit. Có `--holidays` và đã đặt `DATABASE_URL` thì
 * đọc thêm Ngày làm thay trong DB (chỉ đọc, không chạy migration) để báo Ngày lễ trùng Ngày làm thay ngay khi chạy thử.
 * Có `--apply` thì kết nối `DATABASE_URL`, chạy migration (tạo schema nếu chưa có), rồi kiểm cột Unit theo danh mục Unit
 * và Ngày lễ trùng Ngày làm thay trước khi ghi: tên Unit lạ hoặc ngừng dùng, hay có Ngày lễ trùng, thì không ghi gì, không tự
 * tạo Unit.
 *
 *   pnpm --filter @hr-portal/api import:hr --employees nv.csv --leaves nghi.csv --holidays le.csv --apply
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  keepExistingFields,
  parseEmployees,
  parseHolidayDates,
  parseHolidays,
  parseLeaves,
  type ParseResult,
} from '../src/data/import/hr-csv.js';
import { applyHrImport, swapWorkdayClash } from '../src/data/import/hr-import.js';
import { connectPostgres } from '../src/data/postgres/db.js';
import { createPgRepos } from '../src/data/postgres/index.js';
import { PgSwapWorkdayRepo } from '../src/data/postgres/reference-repos.js';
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
  const url = process.env.DATABASE_URL;
  if (holidays.length > 0 && (url === undefined || url === '')) {
    console.warn('Chưa đặt DATABASE_URL nên chưa kiểm Ngày lễ trùng Ngày làm thay; --apply sẽ kiểm trước khi ghi.');
  } else if (holidays.length > 0) {
    const db = connectPostgres(url!);
    let clash: string | null = null;
    try {
      clash = await swapWorkdayClash(holidays, new PgSwapWorkdayRepo(db));
    } catch (e) {
      // Chạy thử không bắt buộc có DB: chỉ báo chưa kiểm được, --apply vẫn kiểm trước khi ghi.
      console.warn(`Chưa kiểm được Ngày lễ trùng Ngày làm thay (${e instanceof Error ? e.message : String(e)}); --apply sẽ kiểm trước khi ghi.`);
    } finally {
      await db.close();
    }
    if (clash !== null) {
      console.error(clash);
      console.error('Có lỗi, --apply sẽ không ghi gì. Sửa file hoặc trang Ngày lễ rồi chạy lại.');
      process.exit(1);
    }
  }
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
  // Người đã có giữ Sync ClickUp, và giữ tên ngắn khi file không có cột ShortName.
  const text = opts.employees === undefined ? '' : readFileSync(opts.employees, 'utf8');
  const result = await applyHrImport(w, repos.swapWorkdays, {
    employees: keepExistingFields(text, withUnits, await repos.employees.list()),
    leaves,
    holidays,
    deleteLeaves,
    deleteHolidays,
  });
  if ('refused' in result) {
    console.error(`${result.refused} Chưa ghi gì.`);
    process.exitCode = 1;
  } else {
    for (const warning of result.warnings) console.warn(warning);
    console.log('Đã ghi vào cơ sở dữ liệu:');
    console.log(`  nhân viên: ${employees.length}, nghỉ phép: ${leaves.length}, ngày lễ: ${holidays.length}`);
    console.log(`  đã xóa nghỉ phép: ${result.leavesRemoved}, đã xóa ngày lễ: ${result.holidaysRemoved}`);
  }
} catch (e) {
  // Ví dụ email đã thuộc nhân viên khác trong DB. Các dòng trước đó đã ghi; sửa file rồi chạy lại không nhân đôi.
  console.error(`Lỗi khi ghi: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
