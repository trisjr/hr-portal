// Migration của Tin agent (ADR 0018): DB có sẵn dữ liệu nâng cấp được, không ai và không dự án nào tự có thêm quyền hay nhóm chat.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openMemoryDatabase } from '../testing/pglite-database.js';
import type { Database } from './db.js';
import { MIGRATIONS, migrate } from './migrations.js';

/** Phiên bản ngay trước các migration của Tin agent. */
const PREVIOUS = 29;

let db: Database;

beforeEach(async () => {
  db = await openMemoryDatabase();
  await db.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
  for (let version = 1; version <= PREVIOUS; version++) {
    await db.exec(MIGRATIONS[version - 1]!);
    await db.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, now())', [version]);
  }
});

afterEach(() => db.close());

test('dự án cũ giữ nguyên mọi giá trị và chưa có Nhóm dự án (#325)', async () => {
  await db.exec(`
    INSERT INTO logwork_projects (name, active, position, code, description) VALUES
      ('GLA Talent Platform', true, 2, 'GLA', 'Sản phẩm GLA'),
      ('Dự án cũ', false, 1, NULL, NULL);
  `);
  await migrate(db);
  expect((await db.query('SELECT * FROM logwork_projects ORDER BY position')).rows).toEqual([
    { id: 2, name: 'Dự án cũ', active: false, position: 1, code: null, description: null, chat_id: null },
    { id: 1, name: 'GLA Talent Platform', active: true, position: 2, code: 'GLA', description: 'Sản phẩm GLA', chat_id: null },
  ]);
});

test('DB chưa có dữ liệu nào vẫn nâng cấp được', async () => {
  await migrate(db);
  expect((await db.query('SELECT * FROM logwork_projects')).rows).toEqual([]);
});
