// Chỉ test dùng: dựng instance `BotDeps` của stress trên Postgres (PGlite).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BotDeps } from '../../src/bot/deps.js';
import { SHIFTS } from '../../src/bot/testing/fixtures.js';
import { createPgRepos } from '../../src/data/postgres/index.js';
import { openTestDatabase } from '../../src/data/testing/pglite.js';
import { FakeClock } from '../../src/shared/fakes/fake-clock.js';
import { parseLocalDate } from '../../src/shared/time.js';
import { createStressUnit, stressDeps, stressIdentities } from './stress.js';

export const FAKE_WORK_DATE = parseLocalDate('2026-12-08'); // Thứ 3

/**
 * Đúng một instance: service chạy một process (spec mục 3), nên không giả lập nhiều process cùng ghi.
 * `instances` vẫn là mảng để `runStress`, `runCrowd`, `runSameRecord` không phải đổi. `writer` để test nạp ngày lễ; `repos` là repo
 * Postgres gốc, để test dựng module dữ liệu nền.
 */
export async function pgStressWorld() {
  const clock = new FakeClock(new Date('2026-12-07T01:00:00Z'));
  const pg = await createPgRepos({
    db: await openTestDatabase(),
    exportsDir: join(mkdtempSync(join(tmpdir(), 'hr-portal-stress-')), 'exports'),
    baseUrl: 'https://stress.example.com',
    clock,
  });
  const shared = stressIdentities(clock, parseLocalDate('2026-01-01'), await createStressUnit(pg.repos.units));
  const lines: string[] = [];
  const logger: BotDeps['logger'] = {
    info: (msg, meta) => lines.push(`INFO ${msg} ${JSON.stringify(meta ?? {})}`),
    error: (msg, meta) => lines.push(`ERROR ${msg} ${JSON.stringify(meta ?? {})}`),
  };
  const deps = stressDeps(pg.repos, shared, {
    clock,
    logger,
    config: {
      shifts: SHIFTS,
      goLiveDate: parseLocalDate('2026-12-07'),
      site: { baseUrl: 'https://stress.example.com', sessionSecret: 'stress-session-secret-0123456789abcd' },
      ownerEmail: 'owner@tenomad.test',
    },
  });
  return { instances: [deps], lines, clock, writer: pg.writer, repos: pg.repos };
}
