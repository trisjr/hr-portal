import { expect, test } from 'vitest';
import { openMemoryDatabase } from '../testing/pglite-database.js';
import { openTestDatabase } from '../testing/pglite.js';
import { upsertSql } from './db.js';
import { PgLogworkDraftRepo } from './logwork-draft-repo.js';
import { MIGRATIONS, migrate } from './migrations.js';

const TABLES = [
  'adjustment_logs',
  'attendance_records',
  'bot_state',
  'click_up_archives',
  'click_up_sync_status',
  'click_up_user_links',
  'employees',
  'exports',
  'holidays',
  'late_reminder_sends',
  'leaves',
  'login_attempts',
  'login_tokens',
  'logwork_drafts',
  'logwork_entries',
  'logwork_projects',
  'notifications',
  'personal_access_tokens',
  'requests',
  'schema_version',
  'swap_workdays',
  'timesheet_hashes',
  'units',
];

const maxVersion = async (db: Awaited<ReturnType<typeof openTestDatabase>>) =>
  (await db.query<{ v: number }>('SELECT MAX(version) AS v FROM schema_version')).rows[0]!.v;

test('migrate tạo đủ 22 bảng', async () => {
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

test('bản nháp logwork thôi mang ngày (#179): DB đã có bản nháp kèm ngày vẫn migrate được, bản nháp cũ còn, bản nháp mới không cần ngày', async () => {
  const db = await openMemoryDatabase();
  try {
    // Phiên bản ngay trước migration của #179.
    const previous = 19;
    await db.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
    for (let version = 1; version <= previous; version++) {
      await db.exec(MIGRATIONS[version - 1]!);
      await db.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, now())', [version]);
    }
    await db.query(
      `INSERT INTO logwork_drafts (personnel_id, work_date, created_at, category, content, links, token_id, request_id)
       VALUES ('TNM001', '2026-12-07', '2026-12-07T14:00:00Z', 'Dev', 'Bản nháp cũ', '[]', '7', 'req-old')`,
    );

    await migrate(db);

    const drafts = new PgLogworkDraftRepo(db);
    const added = await drafts.add({
      personnelId: 'TNM001', createdAt: new Date('2026-12-08T01:00:00Z'), project: 'Dev', content: 'Bản nháp mới', links: [], detail: null, tokenId: '7', requestId: 'req-new',
    });
    expect((await drafts.list('TNM001')).map((d) => [d.content, d.requestId])).toEqual([
      ['Bản nháp cũ', 'req-old'],
      ['Bản nháp mới', 'req-new'],
    ]);
    expect(added).not.toHaveProperty('workDate');
  } finally {
    await db.close();
  }
});

test('upsertSql ghi đè mọi cột trừ khóa', () => {
  expect(upsertSql('t', 'k', ['k', 'a', 'b'])).toBe(
    'INSERT INTO t (k, a, b) VALUES ($1, $2, $3) ON CONFLICT (k) DO UPDATE SET a = EXCLUDED.a, b = EXCLUDED.b',
  );
});
