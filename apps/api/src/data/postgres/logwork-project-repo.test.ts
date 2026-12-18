import { expect, test } from 'vitest';
import type { LogworkProject } from '../../shared/model/logwork.js';
import { openTestDatabase } from '../testing/pglite.js';
import type { Database } from './db.js';
import { PgLogworkProjectRepo } from './logwork-project-repo.js';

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
  const repo = new PgLogworkProjectRepo(db);
  const a = (await repo.add('HR Portal')) as LogworkProject;
  expect(await new PgLogworkProjectRepo(racing(db, 'INSERT', 'Khác', 'gla')).add('GLA Talent Platform', { code: 'GLA' })).toBe('duplicate-code');
  expect(await new PgLogworkProjectRepo(racing(db, 'UPDATE', 'Khác', 'gla')).update(a.id, { code: 'GLA' })).toBe('duplicate-code');
  expect(await repo.list()).toEqual([a]);
});

test('lượt khác lưu cùng tên sau bước kiểm tra: index unique chặn, báo trùng tên', async () => {
  const db = await openTestDatabase();
  const repo = new PgLogworkProjectRepo(db);
  const a = (await repo.add('HR Portal')) as LogworkProject;
  expect(await new PgLogworkProjectRepo(racing(db, 'INSERT', 'gla talent platform', null)).add('GLA Talent Platform', { code: 'GLA' })).toBe('duplicate-name');
  expect(await new PgLogworkProjectRepo(racing(db, 'UPDATE', 'gla talent platform', null)).update(a.id, { name: 'GLA Talent Platform' })).toBe('duplicate-name');
  expect(await repo.list()).toEqual([a]);
});
