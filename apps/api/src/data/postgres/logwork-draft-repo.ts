import type { LogworkDraft, LogworkDraftFields, LogworkDraftKey } from '../../shared/model/logwork.js';
import type { LogworkDraftRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';
import { integerIdOf } from './codec.js';
import type { Database } from './db.js';

interface Row {
  id: number;
  personnel_id: string;
  work_date: string;
  created_at: Date;
  category: string;
  content: string;
  links: string[];
  token_id: string;
  request_id: string;
}

/** Id bản nháp có tiền tố `draft-`, để không bao giờ trùng id dòng logwork (cũng là số). */
const PREFIX = 'draft-';

const idOf = (draftId: string): number | null => (draftId.startsWith(PREFIX) ? integerIdOf(draftId.slice(PREFIX.length)) : null);

function toDraft(r: Row): LogworkDraft {
  return {
    draftId: `${PREFIX}${r.id}`,
    personnelId: r.personnel_id,
    workDate: r.work_date as LocalDate,
    createdAt: r.created_at,
    category: r.category,
    content: r.content,
    links: r.links,
    tokenId: r.token_id,
    requestId: r.request_id,
  };
}

export class PgLogworkDraftRepo implements LogworkDraftRepo {
  constructor(private readonly db: Database) {}

  async listRange(personnelId: string, from: LocalDate, to: LocalDate): Promise<LogworkDraft[]> {
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM logwork_drafts WHERE personnel_id = $1 AND work_date BETWEEN $2 AND $3 ORDER BY work_date, created_at, id',
      [personnelId, from, to],
    );
    return rows.map(toDraft);
  }

  async add(d: Omit<LogworkDraft, 'draftId'>): Promise<LogworkDraft> {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO logwork_drafts (personnel_id, work_date, created_at, category, content, links, token_id, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [d.personnelId, d.workDate, d.createdAt, d.category, d.content, JSON.stringify(d.links), d.tokenId, d.requestId],
    );
    return toDraft(rows[0]!);
  }

  async findByRequestId(personnelId: string, requestId: string): Promise<LogworkDraft | null> {
    const { rows } = await this.db.query<Row>('SELECT * FROM logwork_drafts WHERE personnel_id = $1 AND request_id = $2', [
      personnelId,
      requestId,
    ]);
    return rows[0] ? toDraft(rows[0]) : null;
  }

  async update(key: LogworkDraftKey, f: LogworkDraftFields): Promise<LogworkDraft | null> {
    const id = idOf(key.draftId);
    if (id === null) return null;
    const { rows } = await this.db.query<Row>(
      `UPDATE logwork_drafts SET category = $3, content = $4, links = $5
       WHERE id = $1 AND personnel_id = $2 RETURNING *`,
      [id, key.personnelId, f.category, f.content, JSON.stringify(f.links)],
    );
    return rows[0] ? toDraft(rows[0]) : null;
  }

  async remove(key: LogworkDraftKey): Promise<LogworkDraft | null> {
    const id = idOf(key.draftId);
    if (id === null) return null;
    const { rows } = await this.db.query<Row>('DELETE FROM logwork_drafts WHERE id = $1 AND personnel_id = $2 RETURNING *', [
      id,
      key.personnelId,
    ]);
    return rows[0] ? toDraft(rows[0]) : null;
  }
}
