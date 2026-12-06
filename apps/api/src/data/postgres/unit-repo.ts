import type { CatalogUnit } from '../../shared/model/unit.js';
import type { UnitRepo } from '../../shared/ports/repos.js';
import { integerIdOf } from './codec.js';
import type { Database } from './db.js';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

interface Row {
  id: number;
  name: string;
  active: boolean;
  click_up_folder_id: string | null;
}

const COLUMNS = 'id, name, active, click_up_folder_id';

const toUnit = (r: Row): CatalogUnit => ({ id: String(r.id), name: r.name, active: r.active, clickUpFolderId: r.click_up_folder_id });

export class PgUnitRepo implements UnitRepo {
  constructor(private readonly db: Database) {}

  async list(): Promise<CatalogUnit[]> {
    const { rows } = await this.db.query<Row>(`SELECT ${COLUMNS} FROM units ORDER BY lower(name) COLLATE "C", id`);
    return rows.map(toUnit);
  }

  async add(name: string): Promise<CatalogUnit | null> {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO units (name, active) VALUES ($1, true) ON CONFLICT (lower(name)) DO NOTHING RETURNING ${COLUMNS}`,
      [name],
    );
    return rows[0] ? toUnit(rows[0]) : null;
  }

  async rename(id: string, name: string): Promise<CatalogUnit | 'not-found' | 'duplicate'> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    return this.db.transaction(async (tx) => {
      const current = await tx.query<Row>('SELECT id FROM units WHERE id = $1 FOR UPDATE', [key]);
      if (current.rows.length === 0) return 'not-found';
      const taken = await tx.query('SELECT 1 FROM units WHERE lower(name) = lower($1) AND id <> $2', [name, key]);
      if (taken.rows.length > 0) return 'duplicate';
      const { rows } = await tx.query<Row>(`UPDATE units SET name = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [key, name]);
      return toUnit(rows[0]!);
    }).catch((e: unknown) => {
      // Lượt khác vừa lấy cùng tên sau bước kiểm tra: index unique chặn lại.
      if ((e as { code?: unknown }).code === UNIQUE_VIOLATION) return 'duplicate' as const;
      throw e;
    });
  }

  async setActive(id: string, active: boolean): Promise<CatalogUnit | 'not-found' | 'in-use'> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    // Một câu lệnh: kiểm tra nhân viên Active và ngừng dùng cùng lúc. Phía lưu nhân viên kiểm tra `active` của Unit
    // trong code trước khi ghi, nên một lượt lưu chạy song song vẫn có thể lọt (chấp nhận được với vài Admin).
    const { rows } = await this.db.query<Row>(
      `UPDATE units SET active = $2 WHERE id = $1
         AND ($2::boolean OR NOT EXISTS (SELECT 1 FROM employees WHERE unit_id = $1 AND active))
       RETURNING ${COLUMNS}`,
      [key, active],
    );
    if (rows[0]) return toUnit(rows[0]);
    const found = await this.db.query('SELECT 1 FROM units WHERE id = $1', [key]);
    return found.rows.length === 0 ? 'not-found' : 'in-use';
  }

  async setClickUpFolder(id: string, folderId: string | null): Promise<CatalogUnit | 'not-found'> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    const { rows } = await this.db.query<Row>(`UPDATE units SET click_up_folder_id = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [
      key,
      folderId,
    ]);
    return rows[0] ? toUnit(rows[0]) : 'not-found';
  }

  async usedIds(): Promise<string[]> {
    const { rows } = await this.db.query<{ unit_id: number }>(
      'SELECT unit_id FROM employees WHERE unit_id IS NOT NULL UNION SELECT unit_id FROM attendance_records WHERE unit_id IS NOT NULL',
    );
    return rows.map((r) => String(r.unit_id));
  }

  async remove(id: string): Promise<'removed' | 'not-found' | 'in-use'> {
    const key = integerIdOf(id);
    if (key === null) return 'not-found';
    // Khóa ngoại `unit_id` của nhân viên và chấm công chặn xóa Unit đã dùng.
    return this.db
      .query('DELETE FROM units WHERE id = $1 RETURNING id', [key])
      .then(({ rows }) => (rows.length > 0 ? ('removed' as const) : ('not-found' as const)))
      .catch((e: unknown) => {
        if ((e as { code?: unknown }).code === FOREIGN_KEY_VIOLATION) return 'in-use' as const;
        throw e;
      });
  }
}
