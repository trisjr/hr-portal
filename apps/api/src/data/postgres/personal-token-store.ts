import type { PersonalAccessToken } from '../../shared/model/personal-access-token.js';
import type { PersonalAccessTokenStore } from '../../shared/ports/personal-tokens.js';
import type { Database } from './db.js';

interface Row {
  id: number;
  personnel_id: string;
  name: string;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  last_used_at: Date | null;
}

const COLUMNS = 'id, personnel_id, name, created_at, expires_at, revoked_at, last_used_at';

const fromRow = (r: Row): PersonalAccessToken => ({
  id: String(r.id),
  personnelId: r.personnel_id,
  name: r.name,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  revokedAt: r.revoked_at,
  lastUsedAt: r.last_used_at,
});

/** Id do người dùng gửi lên: không phải số nguyên dương thì không khớp token nào. */
const idOf = (id: string): number | null => (/^[1-9]\d{0,9}$/.test(id) ? Number(id) : null);

/** Bảng `personal_access_tokens` (chỉ lưu SHA-256 của token). */
export class PgPersonalAccessTokenStore implements PersonalAccessTokenStore {
  constructor(private readonly db: Database) {}

  async create(t: { personnelId: string; name: string; tokenHash: string; createdAt: Date; expiresAt: Date }) {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO personal_access_tokens (personnel_id, name, token_hash, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
      [t.personnelId, t.name, t.tokenHash, t.createdAt, t.expiresAt],
    );
    return fromRow(rows[0]!);
  }

  async listOwn(personnelId: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM personal_access_tokens
       WHERE personnel_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC, id DESC`,
      [personnelId],
    );
    return rows.map(fromRow);
  }

  async findUsable(tokenHash: string, now: Date) {
    const { rows } = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM personal_access_tokens
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [tokenHash, now],
    );
    return rows[0] === undefined ? null : fromRow(rows[0]);
  }

  async touch(id: string, at: Date) {
    await this.db.query('UPDATE personal_access_tokens SET last_used_at = $2 WHERE id = $1', [idOf(id), at]);
  }

  async revoke(personnelId: string, id: string, at: Date) {
    const key = idOf(id);
    if (key === null) return false;
    const { rows } = await this.db.query<{ id: number }>(
      `UPDATE personal_access_tokens SET revoked_at = $3
       WHERE id = $1 AND personnel_id = $2 AND revoked_at IS NULL RETURNING id`,
      [key, personnelId, at],
    );
    return rows.length > 0;
  }
}
