import {
  SITE_ORIGIN,
  type LogworkEntry,
  type LogworkEntryFields,
  type LogworkEntryKey,
  type LogworkEntryOrigin,
} from '../../shared/model/logwork.js';
import type { LogworkEntryRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';
import { integerIdOf as idOf } from './codec.js';
import type { Database } from './db.js';

interface Row {
  id: number;
  personnel_id: string;
  work_date: string;
  added_at: Date;
  category: string;
  content: string;
  links: string[];
  detail: string | null;
  source: LogworkEntryOrigin['source'];
  token_id: string | null;
  request_id: string | null;
}

function toEntry(r: Row): LogworkEntry {
  return {
    lineId: String(r.id),
    personnelId: r.personnel_id,
    workDate: r.work_date as LocalDate,
    addedAt: r.added_at,
    category: r.category,
    content: r.content,
    links: r.links,
    detail: r.detail,
  };
}

export class PgLogworkEntryRepo implements LogworkEntryRepo {
  constructor(private readonly db: Database) {}

  async listDay(personnelId: string, workDate: LocalDate): Promise<LogworkEntry[]> {
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM logwork_entries WHERE personnel_id = $1 AND work_date = $2 ORDER BY added_at, id',
      [personnelId, workDate],
    );
    return rows.map(toEntry);
  }

  async listRange(personnelId: string, from: LocalDate, to: LocalDate): Promise<LogworkEntry[]> {
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM logwork_entries WHERE personnel_id = $1 AND work_date BETWEEN $2 AND $3 ORDER BY work_date, added_at, id',
      [personnelId, from, to],
    );
    return rows.map(toEntry);
  }

  async listInRange(from: LocalDate, to: LocalDate): Promise<LogworkEntry[]> {
    const { rows } = await this.db.query<Row>('SELECT * FROM logwork_entries WHERE work_date BETWEEN $1 AND $2', [from, to]);
    return rows.map(toEntry);
  }

  async add(e: Omit<LogworkEntry, 'lineId'>, origin: LogworkEntryOrigin = SITE_ORIGIN): Promise<LogworkEntry> {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO logwork_entries (personnel_id, work_date, added_at, category, content, links, source, token_id, request_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        e.personnelId,
        e.workDate,
        e.addedAt,
        e.category,
        e.content,
        JSON.stringify(e.links),
        origin.source,
        origin.tokenId,
        origin.requestId,
        e.detail,
      ],
    );
    return toEntry(rows[0]!);
  }

  async findByRequestId(personnelId: string, requestId: string): Promise<LogworkEntry | null> {
    const { rows } = await this.db.query<Row>('SELECT * FROM logwork_entries WHERE personnel_id = $1 AND request_id = $2', [
      personnelId,
      requestId,
    ]);
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async originOf(key: LogworkEntryKey): Promise<LogworkEntryOrigin | null> {
    const id = idOf(key.lineId);
    if (id === null) return null;
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM logwork_entries WHERE id = $1 AND personnel_id = $2 AND work_date = $3',
      [id, key.personnelId, key.workDate],
    );
    const r = rows[0];
    return r ? { source: r.source, tokenId: r.token_id, requestId: r.request_id } : null;
  }

  async update(key: LogworkEntryKey, f: LogworkEntryFields): Promise<LogworkEntry | null> {
    const id = idOf(key.lineId);
    if (id === null) return null;
    const { rows } = await this.db.query<Row>(
      `UPDATE logwork_entries SET category = $4, content = $5, links = $6, detail = CASE WHEN $8 THEN $7 ELSE detail END
       WHERE id = $1 AND personnel_id = $2 AND work_date = $3 RETURNING *`,
      [id, key.personnelId, key.workDate, f.category, f.content, JSON.stringify(f.links), f.detail ?? null, f.detail !== undefined],
    );
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async remove(key: LogworkEntryKey): Promise<boolean> {
    const id = idOf(key.lineId);
    if (id === null) return false;
    const { rows } = await this.db.query<{ id: number }>(
      'DELETE FROM logwork_entries WHERE id = $1 AND personnel_id = $2 AND work_date = $3 RETURNING id',
      [id, key.personnelId, key.workDate],
    );
    return rows.length > 0;
  }
}
