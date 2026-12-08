// Chỉ test dùng.
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { createInMemoryRepos } from '../../shared/fakes/in-memory-repos.js';
import { createLogworkSource } from '../../data/logwork-source.js';
import { RecordingCardSender } from '../../shared/fakes/recording-card-sender.js';
import { RecordingMonthlyExporter } from '../../shared/fakes/recording-monthly-exporter.js';
import { recordIdOf, type AttendanceRecord } from '../../shared/model/attendance.js';
import type { Employee, Role } from '../../shared/model/employee.js';
import type { NewHrRequest } from '../../shared/model/request.js';
import type { ShiftConfig } from '../../shared/ports/attendance-rules.js';
import type { AttendanceRepo, LogworkDraftRepo } from '../../shared/ports/repos.js';
import { instantAt, parseLocalDate, parseLocalTime, type LocalDate } from '../../shared/time.js';
import type { BotDeps, BotLogger } from '../deps.js';
import { emptyRecord } from '../punches.js';
import type { ActionResult } from '../view.js';
import { StubRules } from './stub-rules.js';
import { unitOf } from '../../reports/testing/fixtures.js';

/** Thời điểm theo giờ VN: `vn('2026-12-07', '08:05')`. */
export function vn(date: string, time: string): Date {
  return instantAt(parseLocalDate(date), parseLocalTime(time));
}

/** Ngày test mặc định, Thứ 2. */
export const D = parseLocalDate('2026-12-07');

export const SHIFTS: ShiftConfig = {
  morning: { start: parseLocalTime('08:00'), end: parseLocalTime('12:00') },
  afternoon: { start: parseLocalTime('13:30'), end: parseLocalTime('17:30') },
  onTimeWindowMinutes: 15,
  checkInOpensBeforeMinutes: 15,
};

/** Email owner trong test; owner không có trong `FIXTURE_EMPLOYEES`. */
export const OWNER_EMAIL = 'owner@tenomad.test';

function person(personnelId: string, fullName: string, role: Role, unitName: string | null, patch: Partial<Employee> = {}) {
  return {
    personnelId,
    fullName,
    email: `${personnelId.toLowerCase()}@tenomad.test`,
    unit: unitName === null ? null : unitOf(unitName),
    role,
    attendanceRequired: true,
    logworkRequired: role === 'Member' || role === 'Head',
    active: true,
    startDate: parseLocalDate('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
    ...patch,
  } satisfies Omit<Employee, 'id'>;
}

export const FIXTURE_EMPLOYEES: Omit<Employee, 'id'>[] = [
  person('TNM001', 'Nguyễn Văn A', 'Member', 'Ocean'),
  person('TNM002', 'Trần Thị B', 'Member', null),
  person('TNM003', 'Lê Văn C', 'Member', 'Pixel'),
  person('TNM010', 'Phạm Head Ocean', 'Head', 'Ocean'),
  person('TNM011', 'Võ Head Pixel 1', 'Head', 'Pixel'),
  person('TNM012', 'Đỗ Head Pixel 2', 'Head', 'Pixel'),
  person('TNM020', 'Hoàng Admin 1', 'Admin', null),
  person('TNM021', 'Bùi Admin 2', 'Admin', null),
  person('TNM030', 'Ngô CEO', 'CEO', null, { attendanceRequired: false }),
];

/** `FIXTURE_EMPLOYEES` kèm `id`, dùng cho hàm thuần không đi qua repo. */
export function fixtureEmployees(): Employee[] {
  return FIXTURE_EMPLOYEES.map((e, i) => ({ ...e, id: `EMP-${i + 1}` }));
}

export type TestLogger = BotLogger & { lines: string[] };

export function makeTestDeps(start: Date) {
  const clock = new FakeClock(start);
  const repos = createInMemoryRepos(clock);
  const people = repos.employees.seed(FIXTURE_EMPLOYEES);
  const rules = new StubRules();
  const logwork = createLogworkSource(repos.logworkEntries);
  const cards = new RecordingCardSender(clock);
  const exporter = new RecordingMonthlyExporter();
  const lines: string[] = [];
  const logger: TestLogger = {
    lines,
    info: (msg, meta) => lines.push(`INFO ${msg} ${JSON.stringify(meta ?? {})}`),
    error: (msg, meta) => lines.push(`ERROR ${msg} ${JSON.stringify(meta ?? {})}`),
  };
  const rescans = { count: 0 };
  const deps: BotDeps & { logworkDrafts: LogworkDraftRepo } = {
    clock,
    rules,
    logwork,
    cards,
    exporter,
    rescanLeaves: () => {
      rescans.count++;
      return Promise.resolve();
    },
    logger,
    ...repos,
    config: {
      shifts: SHIFTS,
      goLiveDate: parseLocalDate('2026-12-01'),
      site: { baseUrl: 'https://hr.example.com', sessionSecret: 'test-session-secret-0123456789abcdef' },
      ownerEmail: OWNER_EMAIL,
    },
  };
  const employee = (personnelId: string): Employee => {
    const e = people.find((p) => p.personnelId === personnelId);
    if (!e) throw new Error(`Không có ${personnelId} trong fixture`);
    return e;
  };
  return { deps, repos, rules, cards, exporter, clock, logger, rescans, employee };
}

export type TestDeps = ReturnType<typeof makeTestDeps>;

/** Mọi bản ghi của ngày `date`. */
export const recordsOn = (t: TestDeps, date: LocalDate = D) => t.repos.attendance.listInRange(date, date);

export const recordOf = (t: TestDeps, personnelId: string, date: LocalDate = D) =>
  t.repos.attendance.get(recordIdOf(date, personnelId));

/** Đặt sẵn bản ghi (không qua `writeDay`, không log). */
export async function seedRecord(
  t: TestDeps,
  personnelId: string,
  patch: Partial<AttendanceRecord>,
  date: LocalDate = D,
): Promise<AttendanceRecord> {
  const base = emptyRecord(t.employee(personnelId), date);
  return t.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
}

export function newRequest(patch: Partial<NewHrRequest> & Pick<NewHrRequest, 'type' | 'personnelId'>): NewHrRequest {
  return {
    workDate: D,
    shift: null,
    reason: 'lý do',
    note: null,
    status: 'Chờ duyệt',
    approver: null,
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    ...patch,
  };
}

/** Dòng thông báo trong `ActionResult`; ném lỗi nếu kết quả là view. */
export function messageOf(result: ActionResult): string {
  if (result.kind !== 'message') throw new Error('Kết quả là view, không phải message');
  return result.text;
}

/**
 * Giả lập repo thử lại: gọi `fn` một lần với bản sao cũ (không có `inMorning`) rồi bỏ kết quả,
 * sau đó mới gọi `fn` với `current` thật.
 */
export class RetryingAttendanceRepo implements AttendanceRepo {
  constructor(private readonly inner: AttendanceRepo) {}

  get(recordId: string) {
    return this.inner.get(recordId);
  }

  listInRange(from: LocalDate, to: LocalDate) {
    return this.inner.listInRange(from, to);
  }

  async mutate(recordId: string, fn: (current: AttendanceRecord | null) => AttendanceRecord) {
    const current = await this.inner.get(recordId);
    fn(current === null ? null : { ...current, inMorning: null });
    return this.inner.mutate(recordId, fn);
  }
}
