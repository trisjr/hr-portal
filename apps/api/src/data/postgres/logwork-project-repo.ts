import type { LogworkProject } from '../../shared/model/logwork.js';
import type {
  LogworkProjectAddFields,
  LogworkProjectConflict,
  LogworkProjectPatch,
  LogworkProjectRepo,
} from '../../shared/ports/repos.js';
import { integerIdOf } from './codec.js';
import type { Database, Queryable } from './db.js';

interface Row {
  id: number;
  name: string;
  active: boolean;
  code: string | null;
  description: string | null;
  chat_id: string | null;
}

const COLUMNS = 'id, name, active, code, description, chat_id';
const UNIQUE_VIOLATION = '23505';
const CODE_INDEX = 'logwork_projects_code';

const toProject = (r: Row): LogworkProject => ({
  id: String(r.id),
  name: r.name,
  active: r.active,
  code: r.code,
  description: r.description,
  chatId: r.chat_id,
});

/** `value` đã có ở cột `column` của dự án khác `exceptId`, không phân biệt hoa thường. `column` chỉ là hằng, không lấy từ dữ liệu người dùng. */
async function taken(tx: Queryable, column: 'name' | 'code', value: string, exceptId: number | null): Promise<boolean> {
  const { rows } = await tx.query(`SELECT 1 FROM logwork_projects WHERE lower(${column}) = lower($1) AND id IS DISTINCT FROM $2`, [
    value,
    exceptId,
  ]);
  return rows.length > 0;
}

/** Tên hoặc mã đã thuộc dự án khác `exceptId` (tên xét trước). */
async function conflictOf(
  tx: Queryable,
  fields: LogworkProjectPatch,
  exceptId: number | null,
): Promise<LogworkProjectConflict | null> {
  const { name, code } = fields;
  if (name !== undefined && (await taken(tx, 'name', name, exceptId))) return 'duplicate-name';
  if (code != null && (await taken(tx, 'code', code, exceptId))) return 'duplicate-code';
  return null;
}

/** Lượt khác vừa lấy cùng tên hoặc mã sau bước kiểm tra: index unique chặn lại. */
function raceConflict(e: unknown): LogworkProjectConflict {
  const err = e as { code?: unknown; constraint?: unknown };
  if (err.code !== UNIQUE_VIOLATION) throw e;
  return err.constraint === CODE_INDEX ? 'duplicate-code' : 'duplicate-name';
}

export class PgLogworkProjectRepo implements LogworkProjectRepo {
  constructor(private readonly db: Database) {}

  async list(): Promise<LogworkProject[]> {
    const { rows } = await this.db.query<Row>(`SELECT ${COLUMNS} FROM logwork_projects ORDER BY position, id`);
    return rows.map(toProject);
  }

  async add(
    name: string,
    fields: LogworkProjectAddFields = {},
  ): Promise<LogworkProject | LogworkProjectConflict> {
    const code = fields.code ?? null;
    const description = fields.description ?? null;
    return this.db
      .transaction(async (tx) => {
        const conflict = await conflictOf(tx, { name, code }, null);
        if (conflict !== null) return conflict;
        const { rows } = await tx.query<Row>(
          `INSERT INTO logwork_projects (name, active, position, code, description, chat_id)
           SELECT $1, true, COALESCE(MAX(position), 0) + 1, $2, $3, $4 FROM logwork_projects
           RETURNING ${COLUMNS}`,
          [name, code, description, fields.chatId ?? null],
        );
        return toProject(rows[0]!);
      })
      .catch(raceConflict);
  }

  async update(id: string, patch: LogworkProjectPatch): Promise<LogworkProject | 'not-found' | LogworkProjectConflict> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    return this.db
      .transaction(async (tx) => {
        const current = await tx.query<Row>('SELECT id FROM logwork_projects WHERE id = $1 FOR UPDATE', [key]);
        if (current.rows.length === 0) return 'not-found';
        const conflict = await conflictOf(tx, patch, key);
        if (conflict !== null) return conflict;
        // $4, $6, $8: có gửi mã, mô tả, Nhóm dự án không; gửi `null` là xóa, nên không dùng COALESCE cho các trường này.
        const { rows } = await tx.query<Row>(
          `UPDATE logwork_projects SET name = COALESCE($2, name), active = COALESCE($3, active),
             code = CASE WHEN $4 THEN $5 ELSE code END,
             description = CASE WHEN $6 THEN $7 ELSE description END,
             chat_id = CASE WHEN $8 THEN $9 ELSE chat_id END
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [
            key,
            patch.name ?? null,
            patch.active ?? null,
            patch.code !== undefined,
            patch.code ?? null,
            patch.description !== undefined,
            patch.description ?? null,
            patch.chatId !== undefined,
            patch.chatId ?? null,
          ],
        );
        return toProject(rows[0]!);
      })
      .catch(raceConflict);
  }

  async reorder(ids: string[]): Promise<boolean> {
    const keys = ids.map(integerIdOf);
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: number }>('SELECT id FROM logwork_projects FOR UPDATE');
      const all = new Set(rows.map((r) => r.id));
      if (keys.length !== all.size || new Set(keys).size !== keys.length || !keys.every((k) => k !== null && all.has(k))) {
        return false;
      }
      for (const [i, k] of keys.entries()) {
        await tx.query('UPDATE logwork_projects SET position = $2 WHERE id = $1', [k, i + 1]);
      }
      return true;
    });
  }
}
