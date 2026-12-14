import { describe, expect, test } from 'vitest';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import type { AdjustmentLogRepo, AttendanceRepo, RequestRepo } from '../shared/ports/repos.js';
import { parseLocalDate, type LocalDate } from '../shared/time.js';
import { MAX_RECOMPUTE_PASSES, toLogEntries, writeDay, type DayWrite } from './day-write.js';
import { applyPunch, emptyRecord } from './punches.js';
import { D, makeTestDeps, OWNER_EMAIL, RetryingAttendanceRepo, vn, type TestDeps } from './testing/fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';

const at = (t: string) => vn('2026-12-07', t);

function proxyWrite(t: TestDeps, time: string, patch: Partial<DayWrite> = {}): DayWrite {
  const employee = t.employee('TNM001');
  return {
    employee,
    workDate: D,
    now: at('15:00'),
    actor: 'TNM020',
    reason: 'lỗi mạng',
    apply: (current) =>
      applyPunch({
        current,
        employee,
        workDate: D,
        slot: 'inMorning',
        at: at(time),
        trigger: 'proxy',
        device: null,
        overwrite: true,
      }),
    ...patch,
  };
}

async function seedRecord(t: TestDeps, patch: Partial<AttendanceRecord>) {
  const base = emptyRecord(t.employee('TNM001'), D);
  await t.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
}

/** Đếm lượt `mutate`; `before` chạy trước lượt thứ `n` (đếm từ 1). */
class CountingAttendanceRepo implements AttendanceRepo {
  count = 0;
  constructor(
    private readonly inner: AttendanceRepo,
    private readonly before: (n: number) => Promise<void> = () => Promise.resolve(),
  ) {}

  get(recordId: string) {
    return this.inner.get(recordId);
  }

  listInRange(from: Parameters<AttendanceRepo['listInRange']>[0], to: Parameters<AttendanceRepo['listInRange']>[1]) {
    return this.inner.listInRange(from, to);
  }

  async mutate(recordId: string, fn: (current: AttendanceRecord | null) => AttendanceRecord) {
    await this.before(++this.count);
    return this.inner.mutate(recordId, fn);
  }
}

const failingLogs = (): AdjustmentLogRepo => ({
  append: () => Promise.reject(new Error('503')),
  listInRange: () => Promise.resolve([]),
});

describe('writeDay', () => {
  test('writeDay ghép DayResult vào bản ghi', async () => {
    const t = makeTestDeps(at('15:00'));
    t.rules.dayResult = { ...t.rules.dayResult, dailyCode: 'X', lateMinutes: 5 };
    const { record } = await writeDay(t.deps, proxyWrite(t, '08:00'));
    const stored = await t.repos.attendance.get(recordIdOf(D, 'TNM001'));
    expect(record.dailyCode).toBe('X');
    expect(stored).toMatchObject({ dailyCode: 'X', lateMinutes: 5, inMorning: at('08:00') });
  });

  test('computeDay nhận nghỉ phép và đơn của đúng người, đúng ngày, holidays tới workDate + 31', async () => {
    const t = makeTestDeps(at('15:00'));
    t.repos.leaves.seed([
      { personnelId: 'TNM001', date: D, type: 'P', half: 'AFTERNOON' },
      { personnelId: 'TNM002', date: D, type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: parseLocalDate('2026-12-08'), type: 'P', half: 'FULL_DAY' },
    ]);
    t.repos.holidays.seed([
      { date: parseLocalDate('2026-12-31'), name: 'trong cửa sổ' },
      { date: parseLocalDate('2027-01-07'), name: 'D + 31' },
      { date: parseLocalDate('2027-01-08'), name: 'ngoài cửa sổ' },
      { date: parseLocalDate('2026-12-06'), name: 'trước ngày' },
    ]);
    const base = {
      reason: 'x',
      note: null,
      status: 'OPEN' as const,
      approver: 'TNM010',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
      shift: 'AFTERNOON' as const,
      type: 'MISSING_PUNCH' as const,
    };
    await t.repos.requests.create({ ...base, personnelId: 'TNM001', workDate: D });
    await t.repos.requests.create({ ...base, personnelId: 'TNM002', workDate: D });
    await t.repos.requests.create({ ...base, personnelId: 'TNM001', workDate: parseLocalDate('2026-12-08') });

    await writeDay(t.deps, proxyWrite(t, '08:00'));

    const input = t.rules.callsOf('computeDay')[0] as DayInput;
    expect(input.leaves.map((l) => [l.personnelId, l.date])).toEqual([['TNM001', D]]);
    expect(input.requests.map((r) => [r.personnelId, r.workDate])).toEqual([['TNM001', D]]);
    expect([...input.calendar.holidays].sort()).toEqual(['2026-12-31', '2027-01-07']);
    expect(input).toMatchObject({ workDate: D, goLiveDate: '2026-12-01', now: at('15:00'), shifts: SHIFTS });
    expect(input.employee.personnelId).toBe('TNM001');
    expect(input.record?.inMorning).toEqual(at('08:00'));
  });

  test('log có OldValue và NewValue dạng ISO', async () => {
    const t = makeTestDeps(at('15:00'));
    await seedRecord(t, { inMorning: at('08:40') });
    await writeDay(t.deps, proxyWrite(t, '08:00'));
    const logs = await t.repos.logs.listInRange(D, D);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      at: at('15:00'),
      actor: 'TNM020',
      subject: 'TNM001',
      source: 'ADMIN_PROXY',
      recordId: 'ATT-20261207-TNM001',
      field: 'InMorning',
      oldValue: at('08:40').toISOString(),
      newValue: at('08:00').toISOString(),
      reason: 'lỗi mạng',
    });
  });

  test('writeDay: fn bị gọi 2 lần thì log lấy theo lần cuối', async () => {
    const t = makeTestDeps(at('15:00'));
    await seedRecord(t, { inMorning: at('08:40') });
    t.deps.attendance = new RetryingAttendanceRepo(t.repos.attendance);
    await writeDay(t.deps, proxyWrite(t, '08:00'));
    const logs = await t.repos.logs.listInRange(D, D);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.oldValue).toBe(at('08:40').toISOString());
  });

  test('append lỗi: writeDay vẫn resolve và gửi ADMIN_ALERT tới từng Admin và CEO Active rồi owner', async () => {
    const t = makeTestDeps(at('15:00'));
    t.deps.logs = failingLogs();
    const { record } = await writeDay(t.deps, proxyWrite(t, '08:00'));
    expect(record.inMorning).toEqual(at('08:00'));
    expect(t.cards.sent.map((s) => s.target)).toEqual([
      { kind: 'person', personnelId: 'TNM020' },
      { kind: 'person', personnelId: 'TNM021' },
      { kind: 'person', personnelId: 'TNM030' },
      { kind: 'email', email: OWNER_EMAIL },
    ]);
    expect(t.cards.sent.every((s) => s.intent.kind === 'ADMIN_ALERT')).toBe(true);
    expect(t.logger.lines.filter((l) => l.startsWith('ERROR'))).toHaveLength(1);
  });

  test('append lỗi và gửi cảnh báo tới owner cũng lỗi: writeDay vẫn resolve, Admin và CEO còn lại vẫn nhận, logger có 2 dòng lỗi', async () => {
    const t = makeTestDeps(at('15:00'));
    t.deps.logs = failingLogs();
    t.cards.failFor({ kind: 'email', email: OWNER_EMAIL });
    await expect(writeDay(t.deps, proxyWrite(t, '08:00'))).resolves.toBeDefined();
    expect(t.cards.sent.map((s) => s.target)).toEqual([
      { kind: 'person', personnelId: 'TNM020' },
      { kind: 'person', personnelId: 'TNM021' },
      { kind: 'person', personnelId: 'TNM030' },
    ]);
    expect(t.logger.lines.filter((l) => l.startsWith('ERROR'))).toHaveLength(2);
  });

  test('ngữ cảnh không đổi: chỉ một lượt mutate', async () => {
    const t = makeTestDeps(at('15:00'));
    const counting = new CountingAttendanceRepo(t.repos.attendance);
    t.deps.attendance = counting;
    await writeDay(t.deps, proxyWrite(t, '08:00'));
    expect(counting.count).toBe(1);
    expect(t.rules.callsOf('computeDay')).toHaveLength(1);
  });

  test('Ngày lễ, Ngày làm thay đọc lại theo thứ tự khác: ngữ cảnh coi như không đổi, chỉ một lượt mutate', async () => {
    const t = makeTestDeps(at('15:00'));
    t.repos.holidays.seed([
      { date: parseLocalDate('2026-12-24'), name: 'A' },
      { date: parseLocalDate('2026-12-31'), name: 'B' },
    ]);
    t.repos.swapWorkdays.seed([
      { date: parseLocalDate('2026-12-19'), name: 'C' },
      { date: parseLocalDate('2026-12-26'), name: 'D' },
    ]);
    // Mỗi lần đọc đảo thứ tự: Postgres không hứa thứ tự giữa hai lần đọc.
    const flipping = <T,>(list: (from: LocalDate, to: LocalDate) => Promise<T[]>) => {
      let reads = 0;
      return async (from: LocalDate, to: LocalDate) => {
        const items = await list(from, to);
        return ++reads % 2 === 0 ? items.reverse() : items;
      };
    };
    t.deps.holidays = { listInRange: flipping((f, to) => t.repos.holidays.listInRange(f, to)) };
    t.deps.swapWorkdays = { listInRange: flipping((f, to) => t.repos.swapWorkdays.listInRange(f, to)) };
    const counting = new CountingAttendanceRepo(t.repos.attendance);
    t.deps.attendance = counting;
    await writeDay(t.deps, proxyWrite(t, '08:00'));
    expect(counting.count).toBe(1);
  });

  test('đơn đổi trạng thái giữa lúc đọc ngữ cảnh và lúc mutate: tính lại theo đơn mới, mốc và log chỉ ghi một lần', async () => {
    const t = makeTestDeps(at('15:00'));
    await seedRecord(t, { inMorning: at('08:40') });
    const req = await t.repos.requests.create({
      type: 'LATE_GRACE',
      personnelId: 'TNM001',
      workDate: D,
      shift: 'MORNING',
      reason: 'Kẹt xe',
      note: null,
      status: 'OPEN',
      approver: 'TNM020',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });
    const counting = new CountingAttendanceRepo(t.repos.attendance, async (n) => {
      if (n === 1) await t.repos.requests.mutate(req.requestId, (r) => ({ ...r, status: 'ACCEPTED' }));
    });
    t.deps.attendance = counting;
    let applied = 0;
    const w = proxyWrite(t, '08:00');
    const { record, changes } = await writeDay(t.deps, { ...w, apply: (c, ctx) => (applied++, w.apply(c, ctx)) });

    expect(counting.count).toBe(2);
    expect(applied).toBe(1);
    const inputs = t.rules.callsOf('computeDay') as DayInput[];
    expect(inputs.map((i) => i.requests[0]!.status)).toEqual(['OPEN', 'ACCEPTED']);
    expect(inputs[1]!.record?.inMorning).toEqual(at('08:00'));
    expect(record.inMorning).toEqual(at('08:00'));
    expect(changes).toHaveLength(1);
    expect(await t.repos.logs.listInRange(D, D)).toHaveLength(1);
  });

  test(`ngữ cảnh đổi mãi: dừng sau ${MAX_RECOMPUTE_PASSES} lượt tính lại, ghi log lỗi, writeDay vẫn resolve`, async () => {
    const t = makeTestDeps(at('15:00'));
    const counting = new CountingAttendanceRepo(t.repos.attendance);
    t.deps.attendance = counting;
    let reads = 0;
    const inner = t.repos.requests;
    // writeDay chỉ gọi listInRange; mỗi lần đọc trả một đơn khác để ngữ cảnh không bao giờ ổn định.
    t.deps.requests = {
      ...inner,
      listInRange: async (from, to) => {
        reads++;
        const base = await inner.listInRange(from, to);
        return [...base, { ...base[0]!, personnelId: 'TNM001', reason: `lần ${reads}` }];
      },
    } as RequestRepo;
    await t.repos.requests.create({
      type: 'LATE_GRACE',
      personnelId: 'TNM001',
      workDate: D,
      shift: 'MORNING',
      reason: 'gốc',
      note: null,
      status: 'OPEN',
      approver: 'TNM020',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });

    await expect(writeDay(t.deps, proxyWrite(t, '08:00'))).resolves.toBeDefined();
    expect(counting.count).toBe(1 + MAX_RECOMPUTE_PASSES);
    expect(reads).toBe(2 + MAX_RECOMPUTE_PASSES);
    expect(t.logger.lines.filter((l) => l.startsWith('ERROR'))).toHaveLength(1);
    expect(await t.repos.logs.listInRange(D, D)).toHaveLength(1);
  });

  test('lượt tính lại lỗi: writeDay vẫn resolve, log điều chỉnh vẫn ghi, logger có dòng lỗi', async () => {
    const t = makeTestDeps(at('15:00'));
    const req = await t.repos.requests.create({
      type: 'LATE_GRACE',
      personnelId: 'TNM001',
      workDate: D,
      shift: 'MORNING',
      reason: 'Kẹt xe',
      note: null,
      status: 'OPEN',
      approver: 'TNM020',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });
    t.deps.attendance = new CountingAttendanceRepo(t.repos.attendance, async (n) => {
      if (n === 1) await t.repos.requests.mutate(req.requestId, (r) => ({ ...r, status: 'ACCEPTED' }));
      if (n === 2) throw new Error('503');
    });
    const { record } = await writeDay(t.deps, proxyWrite(t, '08:00'));
    expect(record.inMorning).toEqual(at('08:00'));
    expect(await t.repos.logs.listInRange(D, D)).toHaveLength(1);
    expect(t.logger.lines.filter((l) => l.startsWith('ERROR'))).toHaveLength(1);
  });

  test('fn ném lỗi thì writeDay reject và không ghi log', async () => {
    const t = makeTestDeps(at('15:00'));
    const w = proxyWrite(t, '08:00', {
      apply: () => {
        throw new Error('hỏng');
      },
    });
    await expect(writeDay(t.deps, w)).rejects.toThrow('hỏng');
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
    expect(await t.repos.attendance.get(recordIdOf(D, 'TNM001'))).toBeNull();
  });
});

describe('toLogEntries', () => {
  test('proxy ghi actor là Admin; self không ra dòng', () => {
    const entries = toLogEntries(
      [
        { slot: 'inAfternoon', oldValue: null, newValue: at('13:35'), source: null },
        { slot: 'inMorning', oldValue: at('08:40'), newValue: at('08:00'), source: 'ADMIN_PROXY' },
      ],
      { at: at('15:00'), actor: 'TNM020', subject: 'TNM001', recordId: 'R', reason: 'lý do' },
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: 'TNM020', source: 'ADMIN_PROXY', field: 'InMorning', reason: 'lý do' });
  });
});
