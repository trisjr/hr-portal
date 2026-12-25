import { isoWeekLabel, parseIsoWeek, type ClickUpArchive, type ClickUpSyncOutcome, type ClickUpSyncStatus } from '../../shared/model/clickup-archive.js';
import type { ClickUpArchiveRepo } from '../../shared/ports/repos.js';
import type { IsoWeek } from '../../shared/time.js';
import type { Database } from './db.js';

interface ArchiveRow {
  personnel_id: string;
  iso_week: string;
  project: string;
  task_id: string;
  list_id: string;
  url: string;
  closed_at: Date | null;
}

interface StatusRow {
  personnel_id: string;
  iso_week: string;
  at: Date;
  outcome: string;
  error: string | null;
}

/** Bản lưu ClickUp (bảng `click_up_archives`) và trạng thái sync (bảng `click_up_sync_status`); tuần lưu dạng `YYYY-Www`. */
export class PgClickUpArchiveRepo implements ClickUpArchiveRepo {
  constructor(private readonly db: Database) {}

  async listWeek(personnelId: string, week: IsoWeek): Promise<ClickUpArchive[]> {
    const { rows } = await this.db.query<ArchiveRow>(
      'SELECT * FROM click_up_archives WHERE personnel_id = $1 AND iso_week = $2',
      [personnelId, isoWeekLabel(week)],
    );
    return rows.map((r) => ({
      personnelId: r.personnel_id,
      week: parseIsoWeek(r.iso_week)!,
      project: r.project,
      taskId: r.task_id,
      listId: r.list_id,
      url: r.url,
      closedAt: r.closed_at,
    }));
  }

  async save(a: ClickUpArchive): Promise<void> {
    await this.db.query(
      `INSERT INTO click_up_archives (personnel_id, iso_week, project, task_id, list_id, url, closed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (personnel_id, iso_week, project) DO UPDATE SET
         task_id = EXCLUDED.task_id, list_id = EXCLUDED.list_id, url = EXCLUDED.url,
         closed_at = EXCLUDED.closed_at`,
      [a.personnelId, isoWeekLabel(a.week), a.project, a.taskId, a.listId, a.url, a.closedAt],
    );
  }

  async getStatus(personnelId: string, week: IsoWeek): Promise<ClickUpSyncStatus | null> {
    const { rows } = await this.db.query<StatusRow>(
      'SELECT * FROM click_up_sync_status WHERE personnel_id = $1 AND iso_week = $2',
      [personnelId, isoWeekLabel(week)],
    );
    const r = rows[0];
    if (r === undefined) return null;
    return { personnelId: r.personnel_id, week, at: r.at, outcome: r.outcome as ClickUpSyncOutcome, error: r.error };
  }

  async saveStatus(s: ClickUpSyncStatus): Promise<void> {
    await this.db.query(
      `INSERT INTO click_up_sync_status (personnel_id, iso_week, at, outcome, error)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (personnel_id, iso_week) DO UPDATE SET
         at = EXCLUDED.at, outcome = EXCLUDED.outcome, error = EXCLUDED.error`,
      [s.personnelId, isoWeekLabel(s.week), s.at, s.outcome, s.error],
    );
  }
}
