import { expect, test } from 'vitest';
import type { LogworkCategory } from '../../shared/model/logwork.js';
import { openTestDatabase } from '../testing/pglite.js';
import type { Database } from './db.js';
import { PgLogworkCategoryRepo } from './logwork-category-repo.js';

/** `db` mà lượt khác kịp lưu dự án `name`, `code` ngay trước lệnh ghi `verb` của repo, sau khi repo đã kiểm tra trùng. */
const racing = (db: Database, verb: 'INSERT' | 'UPDATE', name: string, code: string | null): Database => ({
  ...db,
  transaction: (fn) =>
    db.transaction((tx) =>
      fn({
        ...tx,
        async query(text, params) {
          if (text.startsWith(verb)) {
            await tx.query('INSERT INTO logwork_projects (name, active, position, code) VALUES ($1, true, 99, $2)', [name, code]);
          }
          return tx.query(text, params);
        },
      }),
    ),
});

test('lượt khác lưu cùng mã sau bước kiểm tra: index unique chặn, báo trùng mã chứ không phải trùng tên', async () => {
  const db = await openTestDatabase();
  const repo = new PgLogworkCategoryRepo(db);
  const a = (await repo.add('Backend')) as LogworkCategory;
  expect(await new PgLogworkCategoryRepo(racing(db, 'INSERT', 'Khác', 'be')).add('Frontend', { code: 'BE' })).toBe('duplicate-code');
  expect(await new PgLogworkCategoryRepo(racing(db, 'UPDATE', 'Khác', 'be')).update(a.id, { code: 'BE' })).toBe('duplicate-code');
  expect(await repo.list()).toEqual([a]);
});

test('lượt khác lưu cùng tên sau bước kiểm tra: index unique chặn, báo trùng tên', async () => {
  const db = await openTestDatabase();
  const repo = new PgLogworkCategoryRepo(db);
  const a = (await repo.add('Backend')) as LogworkCategory;
  expect(await new PgLogworkCategoryRepo(racing(db, 'INSERT', 'frontend', null)).add('Frontend', { code: 'FE' })).toBe('duplicate-name');
  expect(await new PgLogworkCategoryRepo(racing(db, 'UPDATE', 'frontend', null)).update(a.id, { name: 'Frontend' })).toBe('duplicate-name');
  expect(await repo.list()).toEqual([a]);
});
