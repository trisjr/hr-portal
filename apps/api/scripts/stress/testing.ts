// Chỉ test dùng: dựng instance stress trên lõi lắp ráp (`buildCore`) và Postgres (PGlite).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BotLogger } from '../../src/bot/deps.js';
import { createPgRepos } from '../../src/data/postgres/index.js';
import { openTestDatabase } from '../../src/data/testing/pglite.js';
import { FakeClock } from '../../src/shared/fakes/fake-clock.js';
import { testConfig } from '../../src/shared/testing/config.js';
import { parseLocalDate } from '../../src/shared/time.js';
import { createStressUnit, seedStressEmployees, stressCore } from './stress.js';

export const FAKE_WORK_DATE = parseLocalDate('2026-12-08'); // Thứ 3

/**
 * Đúng một instance: service chạy một process (spec mục 3), nên không giả lập nhiều process cùng ghi.
 * `instances` vẫn là mảng để `runStress`, `runCrowd`, `runSameRecord` không phải đổi; `instances[i]` là `cores[i].deps`.
 * `writer` ghi thẳng vào DB, không qua lõi (như `import:hr`). Test gọi `close()` khi xong để đóng DB.
 */
export async function pgStressWorld() {
  const clock = new FakeClock(new Date('2026-12-07T01:00:00Z'));
  const config = testConfig({ goLiveDate: parseLocalDate('2026-12-07') });
  const db = await openTestDatabase();
  const dir = mkdtempSync(join(tmpdir(), 'hr-portal-stress-'));
  const pg = await createPgRepos({ db, exportsDir: join(dir, 'exports'), baseUrl: config.site.baseUrl, clock });
  await seedStressEmployees(pg.writer, parseLocalDate('2026-01-01'), await createStressUnit(pg.repos.units));
  const lines: string[] = [];
  const logger: BotLogger = {
    info: (msg, meta) => lines.push(`INFO ${msg} ${JSON.stringify(meta ?? {})}`),
    error: (msg, meta) => lines.push(`ERROR ${msg} ${JSON.stringify(meta ?? {})}`),
  };
  const cores = [stressCore(pg, { config, clock, logger })];
  const close = async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { cores, instances: cores.map((c) => c.deps), lines, clock, writer: pg.writer, close };
}
