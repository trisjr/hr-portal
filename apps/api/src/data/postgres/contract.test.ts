import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { describeRepoContract, type ContractHarness } from '../testing/repo-contract.js';
import { openTestDatabase } from '../testing/pglite.js';
import { connectPostgres, type Database } from './db.js';
import { createPgRepos } from './index.js';

async function harness(db: Database): Promise<ContractHarness> {
  const clock = new FakeClock(new Date('2026-12-07T01:00:00Z'));
  const exportsDir = join(mkdtempSync(join(tmpdir(), 'hr-portal-contract-')), 'exports');
  const { repos, outbox, writer } = await createPgRepos({ db, exportsDir, baseUrl: 'https://hr.example.com', clock });
  return {
    clock,
    ...repos,
    readExport: (name) => {
      try {
        return new Uint8Array(readFileSync(join(exportsDir, name)));
      } catch {
        return undefined;
      }
    },
    markNotificationSent: (key) => outbox.markSent(key, 0, null),
    seedEmployees: async (items) => {
      for (const e of items) await writer.upsertEmployee(e);
    },
    seedLeaves: async (items) => {
      for (const l of items) await writer.addLeave(l);
    },
    seedHolidays: async (items) => {
      for (const h of items) await writer.addHoliday(h);
    },
  };
}

// Mỗi ca test một DB; đóng sau ca để không giữ hàng chục instance PGlite trong worker (CI hết RAM, runner bị dừng).
const opened: Database[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.close()));
});
const track = (db: Database) => {
  opened.push(db);
  return db;
};

describeRepoContract('Postgres (PGlite)', async () => harness(track(await openTestDatabase())));

// Chạy thêm trên Postgres thật qua driver `pg` khi có TEST_DATABASE_URL, ví dụ
// TEST_DATABASE_URL=postgres://postgres:pw@localhost:5432/postgres pnpm test. Mỗi ca test một schema riêng.
const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  describeRepoContract('Postgres (pg)', async () => {
    const schema = `contract_${randomUUID().replaceAll('-', '')}`;
    const admin = connectPostgres(testUrl);
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.close();
    const url = new URL(testUrl);
    url.searchParams.set('options', `-c search_path=${schema}`);
    return harness(track(connectPostgres(url.toString())));
  });
}
