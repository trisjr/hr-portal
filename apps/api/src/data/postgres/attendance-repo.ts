import { KeyedQueue } from '../../shared/keyed-queue.js';
import type {
  AttendanceFlag,
  AttendanceRecord,
  LogworkStatus,
  PunchNote,
  PunchOrigin,
  PunchSlot,
  ShiftStatus,
  SourceAudit,
} from '../../shared/model/attendance.js';
import type { AttendanceRepo } from '../../shared/ports/repos.js';
import type { LocalDate } from '../../shared/time.js';
import { decodeJson, encodeJson, unitIdColumn } from './codec.js';
import { upsertSql, type Database, type Queryable } from './db.js';

interface Row {
  record_id: string;
  work_date: string;
  personnel_id: string;
  full_name: string;
  unit_id: number | null;
  unit_name: string | null;
  in_morning: Date | null;
  out_morning: Date | null;
  in_afternoon: Date | null;
  out_afternoon: Date | null;
  shift1_status: string | null;
  shift2_status: string | null;
  daily_code: string | null;
  late_minutes: number;
  early_minutes: number;
  shortfall_minutes: number;
  is_compensated: boolean;
  logwork_status: string | null;
  click_up_tasks: string | null;
  source_audit: unknown;
  flags: unknown;
  punch_origins: unknown;
  punch_notes: unknown;
}

const UPSERT = upsertSql('attendance_records', 'record_id', [
  'record_id', 'work_date', 'personnel_id', 'full_name', 'unit_id',
  'in_morning', 'out_morning', 'in_afternoon', 'out_afternoon', 'shift1_status', 'shift2_status', 'daily_code',
  'late_minutes', 'early_minutes', 'shortfall_minutes', 'is_compensated', 'logwork_status',
  'click_up_tasks', 'source_audit', 'flags', 'punch_origins', 'punch_notes',
]);

function toRecord(r: Row): AttendanceRecord {
  return {
    recordId: r.record_id,
    workDate: r.work_date as LocalDate,
    personnelId: r.personnel_id,
    fullName: r.full_name,
    unit: r.unit_id === null ? null : { id: String(r.unit_id), name: r.unit_name! },
    inMorning: r.in_morning,
    outMorning: r.out_morning,
    inAfternoon: r.in_afternoon,
    outAfternoon: r.out_afternoon,
    shift1Status: r.shift1_status as ShiftStatus | null,
    shift2Status: r.shift2_status as ShiftStatus | null,
    dailyCode: r.daily_code,
    lateMinutes: r.late_minutes,
    earlyMinutes: r.early_minutes,
    shortfallMinutes: r.shortfall_minutes,
    isCompensated: r.is_compensated,
    logworkStatus: r.logwork_status as LogworkStatus | null,
    clickUpTasks: r.click_up_tasks,
    sourceAudit: decodeJson<SourceAudit[]>(r.source_audit),
    flags: decodeJson<AttendanceFlag[]>(r.flags),
    punchOrigins: decodeJson<Partial<Record<PunchSlot, PunchOrigin>>>(r.punch_origins),
    punchNotes: decodeJson<Partial<Record<PunchSlot, PunchNote>>>(r.punch_notes),
  };
}

/** Bản ghi kèm tên Unit; điều kiện viết trên `a`. */
const SELECT_RECORDS = 'SELECT a.*, u.name AS unit_name FROM attendance_records a LEFT JOIN units u ON u.id = a.unit_id';

async function read(q: Queryable, recordId: string, lock = false): Promise<AttendanceRecord | null> {
  const { rows } = await q.query<Row>(`${SELECT_RECORDS} WHERE a.record_id = $1${lock ? ' FOR UPDATE OF a' : ''}`, [
    recordId,
  ]);
  return rows[0] ? toRecord(rows[0]) : null;
}

async function write(q: Queryable, r: AttendanceRecord): Promise<void> {
  await q.query(UPSERT, [
    r.recordId,
    r.workDate,
    r.personnelId,
    r.fullName,
    unitIdColumn(r.unit),
    r.inMorning,
    r.outMorning,
    r.inAfternoon,
    r.outAfternoon,
    r.shift1Status,
    r.shift2Status,
    r.dailyCode,
    r.lateMinutes,
    r.earlyMinutes,
    r.shortfallMinutes,
    r.isCompensated,
    r.logworkStatus,
    r.clickUpTasks,
    encodeJson(r.sourceAudit),
    encodeJson(r.flags),
    encodeJson(r.punchOrigins),
    encodeJson(r.punchNotes),
  ]);
}

export class PgAttendanceRepo implements AttendanceRepo {
  private readonly queue = new KeyedQueue();

  constructor(private readonly db: Database) {}

  get(recordId: string): Promise<AttendanceRecord | null> {
    return read(this.db, recordId);
  }

  async listInRange(from: LocalDate, to: LocalDate, personnelId?: string): Promise<AttendanceRecord[]> {
    const person = personnelId === undefined ? [] : [personnelId];
    const { rows } = await this.db.query<Row>(
      `${SELECT_RECORDS} WHERE a.work_date BETWEEN $1 AND $2${person.length > 0 ? ' AND a.personnel_id = $3' : ''} ORDER BY a.work_date, a.record_id COLLATE "C"`,
      [from, to, ...person],
    );
    return rows.map(toRecord);
  }

  mutate(
    recordId: string,
    fn: (current: AttendanceRecord | null) => AttendanceRecord,
  ): Promise<AttendanceRecord> {
    return this.queue.run(recordId, () =>
      this.db.transaction(async (tx) => {
        const next = fn(await read(tx, recordId, true));
        if (next.recordId !== recordId) {
          throw new Error(`mutate(${recordId}) trả về bản ghi ${next.recordId}`);
        }
        await write(tx, next);
        return (await read(tx, recordId))!;
      }),
    );
  }
}
