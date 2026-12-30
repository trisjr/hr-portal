// Migration của Tin agent (ADR 0018), quyền quản lý Ngày lễ (ADR 0020) và quyền quản lý Dự án logwork (ADR 0021): DB có sẵn dữ liệu nâng cấp được, không ai và không dự án nào tự có thêm quyền hay nhóm chat.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrateTo, openMemoryDatabase } from '../testing/pglite-database.js';
import type { Database } from './db.js';
import { migrate } from './migrations.js';
import { PgPersonalAccessTokenStore } from './personal-access-token-store.js';

/** Phiên bản ngay trước các migration của Tin agent. */
const PREVIOUS = 29;

let db: Database;

beforeEach(async () => {
  db = await openMemoryDatabase();
  await migrateTo(db, PREVIOUS);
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

test('token cũ còn nguyên, không gửi được Tin agent (#326), không quản lý được Ngày lễ (#343) hay Dự án logwork (#346)', async () => {
  await db.exec(`
    INSERT INTO personal_access_tokens (personnel_id, name, token_hash, created_at, expires_at) VALUES
      ('TNM001', 'Claude Code laptop', 'hash-1', '2026-12-01T02:00:00Z', '2027-03-01T02:00:00Z'),
      ('TNM002', 'VS Code', 'hash-2', '2026-12-02T02:00:00Z', '2027-03-02T02:00:00Z');
  `);
  await migrate(db);
  const store = new PgPersonalAccessTokenStore(db);
  const now = new Date('2026-12-27T02:00:00Z');
  const noRights = { canSendMessages: false, canManageHolidays: false, canManageProjects: false };
  expect(await store.findUsable('hash-1', now)).toMatchObject({ personnelId: 'TNM001', name: 'Claude Code laptop', ...noRights });
  expect(await store.findUsable('hash-2', now)).toMatchObject({ personnelId: 'TNM002', name: 'VS Code', ...noRights });
});

test('DB chưa có dữ liệu nào vẫn nâng cấp được', async () => {
  await migrate(db);
  expect((await db.query('SELECT * FROM logwork_projects')).rows).toEqual([]);
  expect((await db.query('SELECT * FROM personal_access_tokens')).rows).toEqual([]);
});
