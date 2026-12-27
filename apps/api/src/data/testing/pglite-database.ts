// Postgres chạy trong process (PGlite) bọc thành `Database`. Dùng cho test và `pnpm stress`, không dùng ở production.
import { PGlite, types, type PGliteInterface } from '@electric-sql/pglite';
import type { Database, Queryable } from '../postgres/db.js';
import { MIGRATIONS } from '../postgres/migrations.js';

const options = { parsers: { [types.DATE]: (v: string) => v } };

function queryable(c: Pick<PGliteInterface, 'query' | 'exec'>): Queryable {
  return {
    async query<T>(text: string, params?: unknown[]) {
      const r = await c.query<T>(text, params, options);
      return { rows: r.rows, rowCount: r.affectedRows ?? 0 };
    },
    async exec(text) {
      await c.exec(text, options);
    },
  };
}

export function pgliteDatabase(pg: PGliteInterface): Database {
  return {
    ...queryable(pg),
    transaction: (fn) => pg.transaction((tx) => fn(queryable(tx))),
    close: () => pg.close(),
  };
}

/** DB trống trong bộ nhớ, chưa chạy migration. */
export async function openMemoryDatabase(): Promise<Database> {
  return pgliteDatabase(await PGlite.create());
}

/** Chạy các migration tới hết `version` trên DB trống, như DB production trước khi deploy bản mới. */
export async function migrateTo(db: Database, version: number): Promise<void> {
  await db.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
  for (let v = 1; v <= version; v++) {
    await db.exec(MIGRATIONS[v - 1]!);
    await db.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, now())', [v]);
  }
}
