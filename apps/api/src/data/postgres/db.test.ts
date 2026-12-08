import { expect, test } from 'vitest';
import { openMemoryDatabase } from '../testing/pglite-database.js';
import { openTestDatabase } from '../testing/pglite.js';
import { upsertSql } from './db.js';
import { MIGRATIONS, migrate } from './migrations.js';

const TABLES = [
  'adjustment_logs',
  'attendance_records',
  'bot_state',
  'click_up_archives',
  'click_up_sync_status',
  'employees',
  'exports',
  'holidays',
  'leaves',
  'login_attempts',
  'login_tokens',
  'logwork_categories',
  'logwork_drafts',
  'logwork_entries',
  'notifications',
  'personal_access_tokens',
  'requests',
  'schema_version',
  'timesheet_hashes',
  'units',
];

const maxVersion = async (db: Awaited<ReturnType<typeof openTestDatabase>>) =>
  (await db.query<{ v: number }>('SELECT MAX(version) AS v FROM schema_version')).rows[0]!.v;

test('migrate tạo đủ 19 bảng', async () => {
  const db = await openMemoryDatabase();
  await migrate(db);
  const { rows } = await db.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  expect(rows.map((r) => r.name)).toEqual(TABLES);
});

test('migrate chạy lần hai không đổi phiên bản', async () => {
  const db = await openTestDatabase();
  expect(await maxVersion(db)).toBe(MIGRATIONS.length);
  await migrate(db);
  expect(await maxVersion(db)).toBe(MIGRATIONS.length);
});

test('DB ở phiên bản mới hơn code thì migrate ném lỗi', async () => {
  const db = await openTestDatabase();
  await db.query('INSERT INTO schema_version (version, applied_at) VALUES (99, now())');
  await expect(migrate(db)).rejects.toThrow('phiên bản mới hơn');
});

test('create: false với DB chưa có schema thì ném lỗi chỉ cách import:hr và không tạo bảng', async () => {
  const db = await openMemoryDatabase();
  await expect(migrate(db, { create: false })).rejects.toThrow('import:hr');
  const { rows } = await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema = 'public'");
  expect(rows).toEqual([]);
});

test('create: false với DB đã có schema thì chạy bình thường', async () => {
  const db = await openTestDatabase();
  await expect(migrate(db, { create: false })).resolves.toBeUndefined();
});

test('transaction ném lỗi giữa chừng thì rollback và ném lại', async () => {
  const db = await openTestDatabase();
  const boom = new Error('boom');
  await expect(
    db.transaction(async (tx) => {
      await tx.query('INSERT INTO exports (file_name, created_at) VALUES ($1, now())', ['a.xlsx']);
      throw boom;
    }),
  ).rejects.toBe(boom);
  expect((await db.query('SELECT COUNT(*)::int AS n FROM exports')).rows).toEqual([{ n: 0 }]);
});

test('upsertSql ghi đè mọi cột trừ khóa', () => {
  expect(upsertSql('t', 'k', ['k', 'a', 'b'])).toBe(
    'INSERT INTO t (k, a, b) VALUES ($1, $2, $3) ON CONFLICT (k) DO UPDATE SET a = EXCLUDED.a, b = EXCLUDED.b',
  );
});
