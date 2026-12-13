// Stress test trên Postgres (UAT #7). Chạy: `pnpm stress [--date YYYY-MM-DD]`.
//
// Ghi vào một Postgres trong bộ nhớ (PGlite), không đụng `DATABASE_URL`; file xuất vào thư mục tạm, xóa khi xong. Nhân viên STRESS-01..25 và nhật ký thẻ
// nằm trong DB đó; không gửi thẻ đi đâu. Service dựng qua lõi lắp ráp (`buildCore`) như production.
// Định nghĩa "lượt" và thước đo: tests/uat/README.md.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgRepos } from '../../src/data/postgres/index.js';
import { openMemoryDatabase } from '../../src/data/testing/pglite-database.js';
import { consoleLogger } from '../../src/service.js';
import { systemClock } from '../../src/shared/clock.js';
import { ConfigError, loadConfig } from '../../src/shared/config.js';
import { addDays, localDateOf, parseLocalDate, type LocalDate } from '../../src/shared/time.js';
import { createStressUnit, findFreshWorkDate, formatReport, runStress, seedStressEmployees, stressCore } from './stress.js';

/** Không có `--date` thì tìm ngày làm việc trống từ khoảng 10 năm sau ngày chạy. */
const DEFAULT_OFFSET_DAYS = 3653;

function dateArg(argv: string[]): LocalDate | null {
  const i = argv.indexOf('--date');
  if (i === -1) return null;
  const value = argv[i + 1];
  if (value === undefined) throw new Error('--date cần giá trị YYYY-MM-DD');
  return parseLocalDate(value);
}

async function main(dir: string): Promise<boolean> {
  const config = loadConfig(process.env);
  const db = await openMemoryDatabase();
  try {
    const pg = await createPgRepos({
      db,
      exportsDir: join(dir, 'exports'),
      baseUrl: config.site.baseUrl,
      clock: systemClock,
      create: true,
    });
    await seedStressEmployees(pg.writer, config.goLiveDate, await createStressUnit(pg.repos.units));
    const { deps } = stressCore(pg, { config, clock: systemClock, logger: consoleLogger });
    const workDate =
      dateArg(process.argv.slice(2)) ??
      (await findFreshWorkDate(deps, addDays(localDateOf(systemClock.now()), DEFAULT_OFFSET_DAYS)));
    console.log(`DB tạm trong bộ nhớ, ngày làm việc ${workDate}.`);

    const report = await runStress([deps], workDate);
    console.log(formatReport(report));
    return report.ok;
  } finally {
    await db.close();
  }
}

const dir = mkdtempSync(join(tmpdir(), 'hr-portal-stress-'));
try {
  process.exitCode = (await main(dir)) ? 0 : 1;
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
