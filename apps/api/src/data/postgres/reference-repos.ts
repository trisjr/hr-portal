import type { Employee, Role } from '../../shared/model/employee.js';
import type { Holiday, Leave, LeaveHalf, LeaveType, SwapWorkday } from '../../shared/model/leave.js';
import type { HrDataWriter } from '../../shared/ports/hr-writer.js';
import type {
  CalendarClash,
  EmployeeRepo,
  HolidayRepo,
  HolidayWriter,
  LeaveRepo,
  SwapWorkdayRepo,
  SwapWorkdayWriter,
} from '../../shared/ports/repos.js';
import { formatDate } from '../../shared/format.js';
import type { LocalDate } from '../../shared/time.js';
import { unitIdColumn } from './codec.js';
import type { Database, Queryable } from './db.js';

const UNIQUE_VIOLATION = '23505';

/**
 * Khóa advisory khi thêm Ngày lễ hoặc Ngày làm thay: một ngày không được là cả hai, mà chỉ mục không trùng chỉ chặn
 * trong một bảng, nên hai lượt thêm khác bảng cùng ngày phải chạy lần lượt.
 */
const CALENDAR_LOCK = 4_801_002;

interface EmployeeRow {
  id: number;
  personnel_id: string;
  full_name: string;
  email: string;
  unit_id: number | null;
  unit_name: string | null;
  role: string;
  attendance_required: boolean;
  logwork_required: boolean;
  active: boolean;
  start_date: string;
  end_date: string | null;
  unit_history: string | null;
  short_name: string | null;
  click_up_sync_enabled: boolean;
}

interface LeaveRow {
  id: number;
  personnel_id: string;
  date: string;
  type: string;
  half: string;
}

interface HolidayRow {
  id: number;
  date: string;
  name: string;
}

interface SwapWorkdayRow {
  id: number;
  date: string;
  name: string;
}

function toEmployee(r: EmployeeRow): Employee {
  return {
    id: String(r.id),
    personnelId: r.personnel_id,
    fullName: r.full_name,
    email: r.email,
    unit: r.unit_id === null ? null : { id: String(r.unit_id), name: r.unit_name! },
    role: r.role as Role,
    attendanceRequired: r.attendance_required,
    logworkRequired: r.logwork_required,
    active: r.active,
    startDate: r.start_date as LocalDate,
    endDate: r.end_date as LocalDate | null,
    unitHistory: r.unit_history,
    shortName: r.short_name,
    clickUpSyncEnabled: r.click_up_sync_enabled,
  };
}

/** Nhân viên kèm tên Unit; điều kiện viết trên `e`. */
const SELECT_EMPLOYEES = 'SELECT e.*, u.name AS unit_name FROM employees e LEFT JOIN units u ON u.id = e.unit_id';

async function readEmployee(q: Queryable, personnelId: string): Promise<Employee> {
  const { rows } = await q.query<EmployeeRow>(`${SELECT_EMPLOYEES} WHERE e.personnel_id = $1`, [personnelId]);
  return toEmployee(rows[0]!);
}

function toLeave(r: LeaveRow): Leave {
  return {
    id: String(r.id),
    personnelId: r.personnel_id,
    date: r.date as LocalDate,
    type: r.type as LeaveType,
    half: r.half as LeaveHalf,
  };
}

function toHoliday(r: HolidayRow): Holiday {
  return { id: String(r.id), date: r.date as LocalDate, name: r.name };
}

const toSwapWorkday = (r: SwapWorkdayRow): SwapWorkday => ({ id: String(r.id), date: r.date as LocalDate, name: r.name });

export class PgEmployeeRepo implements EmployeeRepo {
  constructor(private readonly db: Database) {}

  /** Trả cả người không `Active`. */
  async list(): Promise<Employee[]> {
    const { rows } = await this.db.query<EmployeeRow>(`${SELECT_EMPLOYEES} ORDER BY e.id`);
    return rows.map(toEmployee);
  }
}

export class PgLeaveRepo implements LeaveRepo {
  constructor(private readonly db: Database) {}

  async listInRange(from: LocalDate, to: LocalDate): Promise<Leave[]> {
    const { rows } = await this.db.query<LeaveRow>('SELECT * FROM leaves WHERE date BETWEEN $1 AND $2 ORDER BY id', [
      from,
      to,
    ]);
    return rows.map(toLeave);
  }
}

export class PgHolidayRepo implements HolidayRepo, HolidayWriter {
  constructor(private readonly db: Database) {}

  async listInRange(from: LocalDate, to: LocalDate): Promise<Holiday[]> {
    const { rows } = await this.db.query<HolidayRow>('SELECT * FROM holidays WHERE date BETWEEN $1 AND $2 ORDER BY id', [
      from,
      to,
    ]);
    return rows.map(toHoliday);
  }

  /**
   * Một câu `INSERT` nhiều dòng nên tất cả hoặc không. Lượt khác vừa thêm cùng ngày sau bước kiểm tra thì chỉ mục
   * `holidays_date` chặn lại; chạy lại để bước kiểm tra thấy dòng đó và báo ngày trùng.
   */
  addDates(dates: LocalDate[], name: string): Promise<{ added: Holiday[] } | CalendarClash> {
    const sorted = [...dates].sort();
    const slots = sorted.map((_, i) => `$${i + 1}`).join(', ');
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [CALENDAR_LOCK]);
      const taken = await tx.query<{ date: string }>(`SELECT date FROM holidays WHERE date IN (${slots}) ORDER BY date`, sorted);
      if (taken.rows.length > 0) return { clash: 'holiday' as const, dates: taken.rows.map((r) => r.date as LocalDate) };
      const swaps = await tx.query<{ date: string }>(`SELECT date FROM swap_workdays WHERE date IN (${slots}) ORDER BY date`, sorted);
      if (swaps.rows.length > 0) return { clash: 'swapWorkday' as const, dates: swaps.rows.map((r) => r.date as LocalDate) };
      const values = sorted.map((_, i) => `($${i + 1}, $${sorted.length + 1})`).join(', ');
      const { rows } = await tx.query<HolidayRow>(
        `INSERT INTO holidays (date, name) VALUES ${values} RETURNING *`,
        [...sorted, name],
      );
      return { added: rows.map(toHoliday).sort((a, b) => (a.date < b.date ? -1 : 1)) };
    }).catch((e: unknown) => {
      if ((e as { code?: unknown }).code === UNIQUE_VIOLATION) return this.addDates(dates, name);
      throw e;
    });
  }

  renameDates(dates: LocalDate[], name: string): Promise<{ renamed: Holiday[] } | { missing: LocalDate[] }> {
    return this.db.transaction(async (tx) => {
      const found = await lockDates(tx, dates);
      if ('missing' in found) return found;
      const { rows } = await tx.query<HolidayRow>(`UPDATE holidays SET name = $1 WHERE date = ANY($2::date[]) RETURNING *`, [
        name,
        found.dates,
      ]);
      return { renamed: rows.map(toHoliday).sort((a, b) => (a.date < b.date ? -1 : 1)) };
    });
  }

  deleteDates(dates: LocalDate[]): Promise<{ deleted: LocalDate[] } | { missing: LocalDate[] }> {
    return this.db.transaction(async (tx) => {
      const found = await lockDates(tx, dates);
      if ('missing' in found) return found;
      await tx.query(`DELETE FROM holidays WHERE date = ANY($1::date[])`, [found.dates]);
      return { deleted: found.dates };
    });
  }
}

export class PgSwapWorkdayRepo implements SwapWorkdayRepo, SwapWorkdayWriter {
  constructor(private readonly db: Database) {}

  async listInRange(from: LocalDate, to: LocalDate): Promise<SwapWorkday[]> {
    const { rows } = await this.db.query<SwapWorkdayRow>('SELECT * FROM swap_workdays WHERE date BETWEEN $1 AND $2 ORDER BY id', [
      from,
      to,
    ]);
    return rows.map(toSwapWorkday);
  }

  addDate(date: LocalDate, name: string): Promise<{ added: SwapWorkday } | CalendarClash> {
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [CALENDAR_LOCK]);
      if ((await tx.query('SELECT 1 FROM holidays WHERE date = $1', [date])).rows.length > 0) return { clash: 'holiday' as const, dates: [date] };
      if ((await tx.query('SELECT 1 FROM swap_workdays WHERE date = $1', [date])).rows.length > 0) return { clash: 'swapWorkday' as const, dates: [date] };
      const { rows } = await tx.query<SwapWorkdayRow>('INSERT INTO swap_workdays (date, name) VALUES ($1, $2) RETURNING *', [date, name]);
      return { added: toSwapWorkday(rows[0]!) };
    });
  }

  async renameDate(date: LocalDate, name: string): Promise<SwapWorkday | null> {
    const { rows } = await this.db.query<SwapWorkdayRow>('UPDATE swap_workdays SET name = $1 WHERE date = $2 RETURNING *', [name, date]);
    return rows[0] === undefined ? null : toSwapWorkday(rows[0]);
  }

  async deleteDate(date: LocalDate): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM swap_workdays WHERE date = $1', [date]);
    return rowCount > 0;
  }
}

/**
 * Khóa dòng Ngày lễ của từng ngày (bỏ lặp, theo ngày) trong giao dịch `tx`, để lượt khác không xóa mất giữa bước kiểm
 * tra và bước ghi; có ngày không phải Ngày lễ thì trả các ngày đó.
 */
async function lockDates(tx: Queryable, dates: LocalDate[]): Promise<{ dates: LocalDate[] } | { missing: LocalDate[] }> {
  const sorted = [...new Set(dates)].sort();
  const { rows } = await tx.query<{ date: string }>(`SELECT date FROM holidays WHERE date = ANY($1::date[]) FOR UPDATE`, [sorted]);
  const found = new Set(rows.map((r) => r.date));
  const missing = sorted.filter((date) => !found.has(date));
  return missing.length > 0 ? { missing } : { dates: sorted };
}

export class PgHrDataWriter implements HrDataWriter {
  constructor(private readonly db: Database) {}

  upsertEmployee(e: Omit<Employee, 'id'>): Promise<Employee> {
    return this.db.transaction(async (tx) => {
      const owner = await tx.query<{ personnel_id: string }>(
        'SELECT personnel_id FROM employees WHERE lower(email) = lower($1) AND personnel_id <> $2',
        [e.email, e.personnelId],
      );
      if (owner.rows[0]) throw new Error(`Email đã thuộc về ${owner.rows[0].personnel_id}`);
      if (e.shortName !== null) {
        const holder = await tx.query<{ personnel_id: string }>(
          'SELECT personnel_id FROM employees WHERE lower(short_name) = lower($1) AND personnel_id <> $2',
          [e.shortName, e.personnelId],
        );
        if (holder.rows[0]) throw new Error(`Tên ngắn đã thuộc về ${holder.rows[0].personnel_id}`);
      }
      await tx.query(
        `INSERT INTO employees (personnel_id, full_name, email, unit_id, role,
           attendance_required, logwork_required, active, start_date, end_date, unit_history, short_name,
           click_up_sync_enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (personnel_id) DO UPDATE SET
           full_name = EXCLUDED.full_name, email = EXCLUDED.email, unit_id = EXCLUDED.unit_id,
           role = EXCLUDED.role,
           attendance_required = EXCLUDED.attendance_required,
           logwork_required = EXCLUDED.logwork_required, active = EXCLUDED.active,
           start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
           unit_history = EXCLUDED.unit_history, short_name = EXCLUDED.short_name,
           click_up_sync_enabled = EXCLUDED.click_up_sync_enabled`,
        [
          e.personnelId,
          e.fullName,
          e.email,
          unitIdColumn(e.unit),
          e.role,
          e.attendanceRequired,
          e.logworkRequired,
          e.active,
          e.startDate,
          e.endDate,
          e.unitHistory,
          e.shortName,
          e.clickUpSyncEnabled,
        ],
      );
      return readEmployee(tx, e.personnelId);
    });
  }

  async addLeave(l: Omit<Leave, 'id'>): Promise<Leave> {
    const key = [l.personnelId, l.date, l.type, l.half];
    await this.db.query('INSERT INTO leaves (personnel_id, date, type, half) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', key);
    const { rows } = await this.db.query<LeaveRow>(
      'SELECT * FROM leaves WHERE personnel_id = $1 AND date = $2 AND type = $3 AND half = $4',
      key,
    );
    return toLeave(rows[0]!);
  }

  addHoliday(h: Omit<Holiday, 'id'>): Promise<Holiday> {
    return this.db.transaction(async (tx) => {
      // Cùng khóa với trang Ngày lễ: một ngày không được vừa là Ngày lễ vừa là Ngày làm thay (ADR 0015).
      await tx.query('SELECT pg_advisory_xact_lock($1)', [CALENDAR_LOCK]);
      if ((await tx.query('SELECT 1 FROM swap_workdays WHERE date = $1', [h.date])).rows.length > 0) {
        throw new Error(`Ngày ${formatDate(h.date)} đã là Ngày làm thay`);
      }
      const { rows } = await tx.query<HolidayRow>(
        'INSERT INTO holidays (date, name) VALUES ($1, $2) ON CONFLICT (date) DO UPDATE SET name = EXCLUDED.name RETURNING *',
        [h.date, h.name],
      );
      return toHoliday(rows[0]!);
    });
  }

  async removeLeave(k: Omit<Leave, 'id'>): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'DELETE FROM leaves WHERE personnel_id = $1 AND date = $2 AND type = $3 AND half = $4',
      [k.personnelId, k.date, k.type, k.half],
    );
    return rowCount > 0;
  }

  async removeHoliday(date: LocalDate): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM holidays WHERE date = $1', [date]);
    return rowCount > 0;
  }
}
