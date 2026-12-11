import type { LogworkCategory } from '../../shared/model/logwork.js';
import type { LogworkCategoryConflict, LogworkCategoryPatch, LogworkCategoryRepo } from '../../shared/ports/repos.js';
import { integerIdOf } from './codec.js';
import type { Database, Queryable } from './db.js';

interface Row {
  id: number;
  name: string;
  active: boolean;
  click_up_code: string | null;
  description: string | null;
}

const COLUMNS = 'id, name, active, click_up_code, description';
const UNIQUE_VIOLATION = '23505';
const CODE_INDEX = 'logwork_categories_click_up_code';

const toCategory = (r: Row): LogworkCategory => ({
  id: String(r.id),
  name: r.name,
  active: r.active,
  clickUpCode: r.click_up_code,
  description: r.description,
});

/** Tên hoặc mã đã thuộc hạng mục khác `exceptId` (tên xét trước). */
async function conflictOf(
  tx: Queryable,
  fields: LogworkCategoryPatch,
  exceptId: number | null,
): Promise<LogworkCategoryConflict | null> {
  const { name, clickUpCode } = fields;
  if (name !== undefined) {
    const taken = await tx.query('SELECT 1 FROM logwork_categories WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2', [name, exceptId]);
    if (taken.rows.length > 0) return 'duplicate-name';
  }
  if (clickUpCode != null) {
    const taken = await tx.query('SELECT 1 FROM logwork_categories WHERE lower(click_up_code) = lower($1) AND id IS DISTINCT FROM $2', [
      clickUpCode,
      exceptId,
    ]);
    if (taken.rows.length > 0) return 'duplicate-code';
  }
  return null;
}

/** Lượt khác vừa lấy cùng tên hoặc mã sau bước kiểm tra: index unique chặn lại. */
function raceConflict(e: unknown): LogworkCategoryConflict {
  const err = e as { code?: unknown; constraint?: unknown; message?: unknown };
  if (err.code !== UNIQUE_VIOLATION) throw e;
  return err.constraint === CODE_INDEX || String(err.message).includes(CODE_INDEX) ? 'duplicate-code' : 'duplicate-name';
}

export class PgLogworkCategoryRepo implements LogworkCategoryRepo {
  constructor(private readonly db: Database) {}

  async list(): Promise<LogworkCategory[]> {
    const { rows } = await this.db.query<Row>(`SELECT ${COLUMNS} FROM logwork_categories ORDER BY position, id`);
    return rows.map(toCategory);
  }

  async add(
    name: string,
    fields: Pick<LogworkCategoryPatch, 'clickUpCode' | 'description'> = {},
  ): Promise<LogworkCategory | LogworkCategoryConflict> {
    const clickUpCode = fields.clickUpCode ?? null;
    const description = fields.description ?? null;
    return this.db
      .transaction(async (tx) => {
        const conflict = await conflictOf(tx, { name, clickUpCode }, null);
        if (conflict !== null) return conflict;
        const { rows } = await tx.query<Row>(
          `INSERT INTO logwork_categories (name, active, position, click_up_code, description)
           SELECT $1, true, COALESCE(MAX(position), 0) + 1, $2, $3 FROM logwork_categories
           RETURNING ${COLUMNS}`,
          [name, clickUpCode, description],
        );
        return toCategory(rows[0]!);
      })
      .catch(raceConflict);
  }

  async update(id: string, patch: LogworkCategoryPatch): Promise<LogworkCategory | 'not-found' | LogworkCategoryConflict> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    return this.db
      .transaction(async (tx) => {
        const current = await tx.query<Row>('SELECT id FROM logwork_categories WHERE id = $1 FOR UPDATE', [key]);
        if (current.rows.length === 0) return 'not-found';
        const conflict = await conflictOf(tx, patch, key);
        if (conflict !== null) return conflict;
        // $4, $6: có gửi mã, mô tả không; gửi `null` là xóa, nên không dùng COALESCE cho hai trường này.
        const { rows } = await tx.query<Row>(
          `UPDATE logwork_categories SET name = COALESCE($2, name), active = COALESCE($3, active),
             click_up_code = CASE WHEN $4 THEN $5 ELSE click_up_code END,
             description = CASE WHEN $6 THEN $7 ELSE description END
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [
            key,
            patch.name ?? null,
            patch.active ?? null,
            patch.clickUpCode !== undefined,
            patch.clickUpCode ?? null,
            patch.description !== undefined,
            patch.description ?? null,
          ],
        );
        return toCategory(rows[0]!);
      })
      .catch(raceConflict);
  }

  async reorder(ids: string[]): Promise<boolean> {
    const keys = ids.map(integerIdOf);
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: number }>('SELECT id FROM logwork_categories FOR UPDATE');
      const all = new Set(rows.map((r) => r.id));
      if (keys.length !== all.size || new Set(keys).size !== keys.length || !keys.every((k) => k !== null && all.has(k))) {
        return false;
      }
      for (const [i, k] of keys.entries()) {
        await tx.query('UPDATE logwork_categories SET position = $2 WHERE id = $1', [k, i + 1]);
      }
      return true;
    });
  }
}
