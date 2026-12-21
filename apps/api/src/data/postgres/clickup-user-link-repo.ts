import type { ClickUpUserLink } from '../../shared/model/clickup-archive.js';
import type { ClickUpUserLinkRepo } from '../../shared/ports/repos.js';
import type { Database } from './db.js';

interface LinkRow {
  personnel_id: string;
  email: string;
  click_up_user_id: string;
  matched_at: Date;
}

/** Tài khoản ClickUp đã khớp của từng người (bảng `click_up_user_links`, ADR 0016). */
export class PgClickUpUserLinkRepo implements ClickUpUserLinkRepo {
  constructor(private readonly db: Database) {}

  async get(personnelId: string): Promise<ClickUpUserLink | null> {
    const { rows } = await this.db.query<LinkRow>('SELECT * FROM click_up_user_links WHERE personnel_id = $1', [personnelId]);
    const r = rows[0];
    if (r === undefined) return null;
    return { personnelId: r.personnel_id, email: r.email, clickUpUserId: r.click_up_user_id, matchedAt: r.matched_at };
  }

  async save(l: ClickUpUserLink): Promise<void> {
    await this.db.query(
      `INSERT INTO click_up_user_links (personnel_id, email, click_up_user_id, matched_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (personnel_id) DO UPDATE SET
         email = EXCLUDED.email, click_up_user_id = EXCLUDED.click_up_user_id, matched_at = EXCLUDED.matched_at`,
      [l.personnelId, l.email, l.clickUpUserId, l.matchedAt],
    );
  }

  async delete(personnelId: string): Promise<void> {
    await this.db.query('DELETE FROM click_up_user_links WHERE personnel_id = $1', [personnelId]);
  }
}
