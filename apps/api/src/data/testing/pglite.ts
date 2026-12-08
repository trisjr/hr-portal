// Chỉ test dùng: mỗi lần gọi một DB PGlite riêng đã chạy migration.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { inject } from 'vitest';
import type { Database } from '../postgres/db.js';
import { pgliteDatabase } from './pglite-database.js';

let template: Promise<PGlite> | undefined;
const opened = new Set<Database>();

/**
 * Nạp bản mẫu do `pglite-setup.ts` dựng (một lần mỗi worker), các lần sau chỉ clone.
 * DB nào test không tự đóng thì `closeTestDatabases` đóng khi hết file test.
 */
export async function openTestDatabase(): Promise<Database> {
  template ??= PGlite.create({ loadDataDir: new Blob([readFileSync(inject('pgliteTemplate'))]) });
  const inner = pgliteDatabase(await (await template).clone());
  const db: Database = {
    ...inner,
    async close() {
      if (!opened.delete(db)) return;
      await inner.close();
    },
  };
  opened.add(db);
  return db;
}

/** Đóng mọi DB `openTestDatabase` mở mà chưa đóng: mỗi clone là một Postgres WASM riêng, để lại thì RAM của worker cứ tăng. */
export async function closeTestDatabases(): Promise<void> {
  await Promise.all([...opened].map((db) => db.close()));
}
