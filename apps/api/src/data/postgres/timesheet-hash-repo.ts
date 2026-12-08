import type { TimesheetHashRepo } from '../../shared/ports/repos.js';
import type { Database } from './db.js';

/** Dấu băm dòng Bảng giờ đã gửi thành công (bảng `timesheet_hashes`, ADR 0008). */
export class PgTimesheetHashRepo implements TimesheetHashRepo {
  constructor(private readonly db: Database) {}

  async get(keys: string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const { rows } = await this.db.query<{ key: string; hash: string }>(
      'SELECT key, hash FROM timesheet_hashes WHERE key = ANY($1::text[])',
      [keys],
    );
    return new Map(rows.map((r) => [r.key, r.hash]));
  }

  async save(entries: { key: string; hash: string }[]): Promise<void> {
    if (entries.length === 0) return;
    await this.db.query(
      `INSERT INTO timesheet_hashes (key, hash)
       SELECT * FROM unnest($1::text[], $2::text[])
       ON CONFLICT (key) DO UPDATE SET hash = EXCLUDED.hash`,
      [entries.map((e) => e.key), entries.map((e) => e.hash)],
    );
  }
}
