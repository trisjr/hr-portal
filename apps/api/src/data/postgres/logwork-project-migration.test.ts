// Migration đổi tên hạng mục logwork thành dự án logwork (issue #299): chỉ đổi tên bảng, index, cột; dữ liệu giữ nguyên.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openMemoryDatabase } from '../testing/pglite-database.js';
import type { Database } from './db.js';
import { MIGRATIONS, migrate } from './migrations.js';

/** Phiên bản ngay trước migration đổi tên. */
const PREVIOUS = 26;

const AT = new Date('2026-12-07T10:00:00Z');

let db: Database;

beforeEach(async () => {
  db = await openMemoryDatabase();
  await db.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
  for (let version = 1; version <= PREVIOUS; version++) {
    await db.exec(MIGRATIONS[version - 1]!);
    await db.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, now())', [version]);
  }
  await db.exec(`
    INSERT INTO logwork_categories (name, active, position, code, description) VALUES
      ('GLA Talent Platform', true, 3, 'GLA', 'Sản phẩm GLA'),
      ('Internal', true, 1, NULL, NULL),
      ('Dự án cũ', false, 2, 'OLD', NULL);
    INSERT INTO logwork_entries (personnel_id, work_date, added_at, category, content, links, source, token_id, request_id, detail)
      VALUES ('TNM001', '2026-12-07', '2026-12-07T10:00:00Z', 'GLA Talent Platform', 'Viết API', '["https://example.com/pr/1"]', 'mcp', '7', 'req-line', 'Chi tiết dòng');
    INSERT INTO logwork_drafts (personnel_id, created_at, category, content, links, token_id, request_id, detail)
      VALUES ('TNM001', '2026-12-07T10:00:00Z', 'Internal', 'Họp', '["https://example.com/doc"]', '7', 'req-draft', 'Chi tiết nháp');
    INSERT INTO click_up_archives (personnel_id, iso_week, category, task_id, list_id, url)
      VALUES ('TNM001', '2026-W50', 'GLA Talent Platform', 'task-1', 'L24', 'https://app.clickup.com/t/task-1');
  `);
  await migrate(db);
});

afterEach(() => db.close());

test('dự án, dòng logwork, bản nháp và bản lưu ClickUp còn nguyên mọi giá trị dưới tên mới', async () => {
  expect((await db.query('SELECT * FROM logwork_projects ORDER BY position')).rows).toEqual([
    { id: 2, name: 'Internal', active: true, position: 1, code: null, description: null, chat_id: null },
    { id: 3, name: 'Dự án cũ', active: false, position: 2, code: 'OLD', description: null, chat_id: null },
    { id: 1, name: 'GLA Talent Platform', active: true, position: 3, code: 'GLA', description: 'Sản phẩm GLA', chat_id: null },
  ]);
  expect((await db.query('SELECT * FROM logwork_entries')).rows).toEqual([
    {
      id: 1, personnel_id: 'TNM001', work_date: '2026-12-07', added_at: AT, project: 'GLA Talent Platform', content: 'Viết API',
      links: ['https://example.com/pr/1'], source: 'mcp', token_id: '7', request_id: 'req-line', detail: 'Chi tiết dòng',
    },
  ]);
  expect((await db.query('SELECT * FROM logwork_drafts')).rows).toEqual([
    {
      id: 1, personnel_id: 'TNM001', work_date: null, created_at: AT, project: 'Internal', content: 'Họp',
      links: ['https://example.com/doc'], token_id: '7', request_id: 'req-draft', detail: 'Chi tiết nháp',
    },
  ]);
  expect((await db.query('SELECT * FROM click_up_archives')).rows).toEqual([
    { personnel_id: 'TNM001', iso_week: '2026-W50', project: 'GLA Talent Platform', task_id: 'task-1', list_id: 'L24', url: 'https://app.clickup.com/t/task-1', closed_at: null },
  ]);
});

test('bảng, index, khóa chính và sequence không còn tên cũ; dự án thêm sau lấy id kế tiếp', async () => {
  const { rows } = await db.query<{ name: string }>(
    "SELECT relname AS name FROM pg_class WHERE relname LIKE 'logwork_categories%' OR relname LIKE 'logwork_projects%' ORDER BY relname",
  );
  expect(rows.map((r) => r.name)).toEqual([
    'logwork_projects',
    'logwork_projects_code',
    'logwork_projects_id_seq',
    'logwork_projects_name',
    'logwork_projects_pkey',
  ]);
  const added = await db.query("INSERT INTO logwork_projects (name, active, position) VALUES ('Marketing', true, 4) RETURNING id");
  expect(added.rows).toEqual([{ id: 4 }]);
});

test('tên trùng và mã trùng vẫn bị index chặn, không phân biệt hoa thường', async () => {
  await expect(
    db.query("INSERT INTO logwork_projects (name, active, position) VALUES ('INTERNAL', true, 4)"),
  ).rejects.toMatchObject({ code: '23505', constraint: 'logwork_projects_name' });
  await expect(
    db.query("INSERT INTO logwork_projects (name, active, position, code) VALUES ('Khác', true, 4, 'gla')"),
  ).rejects.toMatchObject({ code: '23505', constraint: 'logwork_projects_code' });
});
