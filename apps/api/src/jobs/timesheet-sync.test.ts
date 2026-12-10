// Bảng giờ (issue #149, ADR 0008): job 23:00 mỗi ngày gửi mọi dòng của cửa sổ sang List qua cổng Bảng giờ.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { submitProxy } from '../bot/commands/proxy.js';
import { emptyRecord } from '../bot/punches.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { TIMESHEET_BATCH_TIMEOUT_MS } from '../shared/ports/timesheet.js';
import { parseLocalDate, parseLocalTime } from '../shared/time.js';
import { createScheduler, DEFAULT_SCHEDULER_OPTIONS } from './scheduler.js';
import { runClock } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness, type HarnessOptions } from './testing/harness.js';

const d = parseLocalDate;

/**
 * Harness lúc 22:58 ngày `date`, đã chạy bù các slot còn mở của hôm trước (kể cả Bảng giờ hôm trước), rồi xóa List giả
 * và các dòng đã ghi nhận là đã gửi, để lượt 23:00 của `date` là lần sync đầu tiên.
 */
async function setup(date: string, o: Omit<HarnessOptions, 'now'> = {}, swapWorkdays: string[] = []) {
  const h = createHarness({ ...o, now: vn(date, '22:58') });
  h.repos.swapWorkdays.seed(swapWorkdays.map((s) => ({ date: d(s), name: 'Làm bù' })));
  await h.jobs.tick();
  h.timesheet.clear();
  h.repos.timesheetHashes.clear();
  return h;
}

/** Tua qua slot 23:00 của `date`. */
const syncAt = (h: Harness, date: string) => runClock(h, vn(date, '23:01'));

/**
 * Lượt 23:00 của một đêm sau: nhảy đồng hồ tới 22:58 ngày `date` (như service vừa chạy lại, các slot còn mở được chạy
 * bù) rồi tua qua 23:00, thay vì tua cả ngày theo nhịp 30 giây.
 */
function syncNight(h: Harness, date: string) {
  h.clock.set(vn(date, '22:58'));
  return syncAt(h, date);
}

const rowsOf = (h: Harness, personnelId: string) =>
  [...h.timesheet.rows.values()].filter((r) => r.employeeId === personnelId).sort((a, b) => a.date.localeCompare(b.date));

/** Khóa các dòng đã gửi tới flow từ lần gọi thứ `from` (đếm từ 0), theo thứ tự gửi. */
const sentKeys = (h: Harness, from = 0) => h.timesheet.calls.slice(from).flat().map((r) => r.key);

const rowOf = (h: Harness, personnelId: string, date: string) => h.timesheet.rows.get(recordIdOf(d(date), personnelId));

/** Cảnh báo Admin của sync Bảng giờ, mỗi cảnh báo một lần (theo bản gửi owner): `[alertId, message]`. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.intent.alertId.startsWith('TIMESHEET') && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL
      ? [[s.intent.alertId, s.intent.message] as const]
      : [],
  );

/** Mọi cảnh báo Admin (kể cả `SLOT-FAILED`), theo bản gửi owner: `[alertId, message]`. */
const adminAlerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL
      ? [[s.intent.alertId, s.intent.message] as const]
      : [],
  );

const employees = (patches: Record<string, Partial<Employee>>) =>
  FIXTURE_EMPLOYEES.map((e) => ({ ...e, ...(patches[e.personnelId] ?? {}) }));

async function seedRecord(h: Harness, personnelId: string, date: string, patch: Partial<AttendanceRecord>) {
  const e = h.people.find((p) => p.personnelId === personnelId)!;
  await h.repos.attendance.mutate(recordIdOf(d(date), personnelId), () => ({ ...emptyRecord(e, d(date)), ...patch }));
}

/** Ngày Thứ 2–6 từ 04/11 (GoLiveDate) tới 08/12/2026. */
const WEEKDAYS_FROM_GO_LIVE = [
  '2026-11-04', '2026-11-05', '2026-11-06',
  '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13',
  '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20',
  '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27',
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
  '2026-12-07', '2026-12-08',
];

describe('Bảng giờ: sync 23:00', () => {
  test('mỗi người phải chấm công có một dòng cho mọi ngày Thứ 2–6 trong cửa sổ, trong hạn vào làm/nghỉ việc, từ GoLiveDate tới hôm nay', async () => {
    const h = await setup('2026-12-08', {
      goLiveDate: d('2026-11-04'),
      employees: employees({
        TNM002: { startDate: d('2026-11-16') },
        TNM003: { active: false, endDate: d('2026-11-20') },
        TNM012: { active: false, endDate: null },
      }),
    });

    await syncAt(h, '2026-12-08');

    expect(rowsOf(h, 'TNM001').map((r) => r.date)).toEqual(WEEKDAYS_FROM_GO_LIVE);
    expect(rowsOf(h, 'TNM002').map((r) => r.date)).toEqual(WEEKDAYS_FROM_GO_LIVE.filter((x) => x >= '2026-11-16'));
    expect(rowsOf(h, 'TNM003').map((r) => r.date)).toEqual(WEEKDAYS_FROM_GO_LIVE.filter((x) => x <= '2026-11-20'));
    // Không phải chấm công, hoặc Active = Không mà thiếu EndDate: không có dòng.
    expect(rowsOf(h, 'TNM012')).toEqual([]);
    expect(rowsOf(h, 'TNM030')).toEqual([]);
    expect(new Set([...h.timesheet.rows.values()].map((r) => r.employeeId))).toEqual(
      new Set(['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM020', 'TNM021']),
    );
    expect(rowOf(h, 'TNM001', '2026-12-08')).toEqual({
      key: 'ATT-20261208-TNM001',
      date: '2026-12-08',
      employeeId: 'TNM001',
      employeeName: 'Nguyễn Văn A',
      morningIn: null,
      morningOut: null,
      afternoonIn: null,
      afternoonOut: null,
      workedHours: 0,
      notes: null,
    });
  });

  test('ngày nghỉ phép, ngày lễ, ca vắng có dòng với giờ trống và 0 giờ; người không bấm mốc nào vẫn đủ dòng mọi ngày', async () => {
    const h = await setup('2026-12-08');
    h.repos.holidays.seed([{ date: d('2026-12-03'), name: 'Nghỉ bù' }]);
    await seedRecord(h, 'TNM002', '2026-12-07', { shift1Status: 'P', shift2Status: 'P', dailyCode: 'P' });
    await seedRecord(h, 'TNM003', '2026-12-04', { shift1Status: 'Ro', shift2Status: 'Ro', dailyCode: 'Ro' });

    await syncAt(h, '2026-12-08');

    const empty = { morningIn: null, morningOut: null, afternoonIn: null, afternoonOut: null, workedHours: 0 };
    expect(rowOf(h, 'TNM002', '2026-12-07')).toMatchObject(empty);
    expect(rowOf(h, 'TNM001', '2026-12-03')).toMatchObject(empty);
    expect(rowOf(h, 'TNM003', '2026-12-04')).toMatchObject(empty);
    expect(rowsOf(h, 'TNM010').map((r) => [r.date, r.workedHours])).toEqual([
      ['2026-12-01', 0],
      ['2026-12-02', 0],
      ['2026-12-03', 0],
      ['2026-12-04', 0],
      ['2026-12-07', 0],
      ['2026-12-08', 0],
    ]);
  });

  test.each([
    { swap: true, saturday: 'như Thứ 6' },
    { swap: false, saturday: 'không có dòng' },
  ])('Thứ 7 12/12, Ngày làm thay $swap: người phải chấm công $saturday', async ({ swap }) => {
    const h = await setup('2026-12-12', {}, swap ? ['2026-12-12'] : []);

    await syncAt(h, '2026-12-12');

    const idsOn = (date: string) => [...h.timesheet.rows.values()].filter((r) => r.date === date).map((r) => r.employeeId).sort();
    expect(idsOn('2026-12-11')).toEqual(['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']);
    expect(idsOn('2026-12-12')).toEqual(swap ? idsOn('2026-12-11') : []);
  });

  test('Giờ làm: In sớm tính từ đầu ca, Out muộn vẫn tính, cả ngày tối đa 8 giờ; ca thiếu Out tính 0; giờ là HH:mm giờ VN', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-08', {
      inMorning: vn('2026-12-08', '08:10'),
      outMorning: vn('2026-12-08', '12:00'),
      inAfternoon: vn('2026-12-08', '13:25'),
      outAfternoon: vn('2026-12-08', '18:00'),
    });
    await seedRecord(h, 'TNM001', '2026-12-07', {
      inMorning: vn('2026-12-07', '08:00'),
      outMorning: vn('2026-12-07', '12:00'),
      inAfternoon: vn('2026-12-07', '13:30'),
    });

    await syncAt(h, '2026-12-08');

    expect(rowOf(h, 'TNM001', '2026-12-08')).toMatchObject({
      morningIn: '08:10',
      morningOut: '12:00',
      afternoonIn: '13:25',
      afternoonOut: '18:00',
      workedHours: 8,
    });
    expect(rowOf(h, 'TNM001', '2026-12-07')).toMatchObject({
      morningIn: '08:00',
      morningOut: '12:00',
      afternoonIn: '13:30',
      afternoonOut: null,
      workedHours: 4,
    });
    expect(rowOf(h, 'TNM001', '2026-12-04')?.workedHours).toBe(0);
  });

  test('chạy ngày 1 vẫn gồm trọn tháng trước', async () => {
    const h = await setup('2026-12-01', { goLiveDate: d('2026-10-01') });

    await syncAt(h, '2026-12-01');

    const dates = rowsOf(h, 'TNM001').map((r) => r.date);
    expect([dates[0], dates.at(-1), dates.length]).toEqual(['2026-11-02', '2026-12-01', 22]);
  });

  test('mỗi lần gọi tối đa 100 dòng; lượt chạy không lỗi thì không báo Admin', async () => {
    const h = await setup('2026-12-31');

    await syncAt(h, '2026-12-31');

    // 23 ngày Thứ 2–6 của tháng 12 × 8 người phải chấm công.
    expect(h.timesheet.calls.map((c) => c.length)).toEqual([100, 84]);
    expect(h.timesheet.rows.size).toBe(184);
    expect(alerts(h)).toEqual([]);
  });

  test('một lô lỗi: lô còn lại vẫn gửi, Nhóm Admin nhận đúng một cảnh báo với số dòng chưa đẩy và lỗi đầu tiên (cắt ngắn)', async () => {
    const h = await setup('2026-12-31');
    h.timesheet.failCall(1, `Flow 502 ${'x'.repeat(1000)}`);

    await syncAt(h, '2026-12-31');

    expect(h.timesheet.calls.map((c) => c.length)).toEqual([100, 84]);
    expect(h.timesheet.rows.size).toBe(84);
    expect(alerts(h)).toEqual([
      [
        'TIMESHEET-SYNC-2026-12-31',
        `The 23:00 timesheet sync for 2026-12-31 could not push 100 of 184 rows to SharePoint. First error: Flow 502 ${'x'.repeat(491)}…`,
      ],
    ]);
  });

  test('mọi lô đều lỗi: vẫn chỉ một cảnh báo cho lượt đó, với lỗi của lô đầu', async () => {
    const h = await setup('2026-12-31');
    h.timesheet.failCall(1, 'Flow 502 lô 1');
    h.timesheet.failCall(2, 'Flow 502 lô 2');

    await syncAt(h, '2026-12-31');

    expect(h.timesheet.calls).toHaveLength(2);
    expect(alerts(h)).toEqual([
      ['TIMESHEET-SYNC-2026-12-31', 'The 23:00 timesheet sync for 2026-12-31 could not push 184 of 184 rows to SharePoint. First error: Flow 502 lô 1'],
    ]);
  });

  test('chạy bù: service khởi động sau 23:00 vẫn sync ngày đó, đúng một lần', async () => {
    const h = createHarness({ now: vn('2026-12-08', '23:30'), goLiveDate: d('2026-12-08') });

    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-08', '23:50'));

    expect(h.timesheet.calls).toHaveLength(1);
    expect([...h.timesheet.rows.keys()].filter((k) => k.startsWith('ATT-20261208-'))).toHaveLength(8);
  });

  test('chưa có cổng Bảng giờ: không gọi gì, không báo Admin, chỉ ghi log', async () => {
    const h = await setup('2026-12-08', { timesheetSyncEnabled: false });

    await syncAt(h, '2026-12-08');

    expect(h.timesheet.calls).toEqual([]);
    expect(alerts(h)).toEqual([]);
    expect(h.logger.lines.some((l) => l.includes('Sync Bảng giờ đang tắt'))).toBe(true);
  });
});

describe('Bảng giờ: chỉ gửi dòng đổi', () => {
  // 11/12/2026 là Thứ 6: lượt Thứ 7 sau đó không có ngày làm việc mới, chỉ gửi dòng đổi.
  test('lần đầu gửi mọi dòng của cửa sổ; lần sau không đổi gì thì không gọi flow', async () => {
    const h = await setup('2026-12-11');

    await syncAt(h, '2026-12-11');
    // 9 ngày Thứ 2–6 từ 01/12 (GoLiveDate) × 8 người phải chấm công.
    expect(sentKeys(h)).toHaveLength(72);
    const sent = h.timesheet.calls.length;

    await syncNight(h, '2026-12-12');

    expect(h.timesheet.calls.length).toBe(sent);
    expect(h.timesheet.rows.size).toBe(72);
  });

  test('Chấm hộ một ngày đã qua trong cửa sổ: lượt sau gửi lại đúng dòng đó', async () => {
    const h = await setup('2026-12-11');
    await syncAt(h, '2026-12-11');
    const sent = h.timesheet.calls.length;

    h.clock.set(vn('2026-12-12', '10:00'));
    const admin = h.people.find((p) => p.personnelId === 'TNM020')!;
    await submitProxy(h.botDeps, admin, {
      verb: 'proxy',
      mode: 'one',
      personnelId: 'TNM001',
      slot: 'inMorning',
      workDate: d('2026-12-03'),
      time: parseLocalTime('08:05'),
      reason: 'quên bấm',
    });
    await syncNight(h, '2026-12-12');

    expect(sentKeys(h, sent)).toEqual(['ATT-20261203-TNM001']);
    expect(rowOf(h, 'TNM001', '2026-12-03')).toMatchObject({ morningIn: '08:05', morningOut: null });
  });

  test('đổi tên: lượt sau gửi lại mọi dòng của người đó trong cửa sổ với tên mới, không gửi dòng người khác', async () => {
    const h = await setup('2026-12-11');
    await syncAt(h, '2026-12-11');
    const sent = h.timesheet.calls.length;

    const a = h.people.find((p) => p.personnelId === 'TNM001')!;
    h.repos.employees.update(a.id, { fullName: 'Nguyễn Văn Anh' });
    await syncNight(h, '2026-12-12');

    const resent = h.timesheet.calls.slice(sent).flat();
    expect(resent.map((r) => r.date)).toEqual([
      '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ]);
    expect(new Set(resent.map((r) => r.employeeId))).toEqual(new Set(['TNM001']));
    expect(new Set(rowsOf(h, 'TNM001').map((r) => r.employeeName))).toEqual(new Set(['Nguyễn Văn Anh']));
    expect(rowOf(h, 'TNM002', '2026-12-01')?.employeeName).not.toBe('Nguyễn Văn Anh');
  });

  test('lô lỗi được gửi lại ở lượt sau, lô đã thành công thì không; lượt mọi lô thành công không để lại gì', async () => {
    // 25/12/2026 là Thứ 6: 19 ngày Thứ 2–6 × 8 người = 152 dòng, hai lô 100 + 52.
    const h = await setup('2026-12-25');
    h.timesheet.failCall(1, 'Flow 502');
    await syncAt(h, '2026-12-25');
    expect(h.timesheet.calls.map((c) => c.length)).toEqual([100, 52]);
    const failedKeys = h.timesheet.calls[0]!.map((r) => r.key);

    await syncNight(h, '2026-12-26');

    expect(sentKeys(h, 2)).toEqual(failedKeys);
    expect(h.timesheet.rows.size).toBe(152);

    await syncNight(h, '2026-12-27');

    expect(h.timesheet.calls).toHaveLength(3);
  });
});

describe('Bảng giờ: hạn của một lượt chạy', () => {
  test('flow chậm: còn ít hơn hạn một lô thì không gửi lô mới, báo Admin một lần; lượt sau gửi nốt phần chưa đẩy', async () => {
    // 25/12/2026 là Thứ 6: 40 ngày Thứ 2–6 từ 02/11 × 8 người = 320 dòng, bốn lô 100 + 100 + 100 + 20.
    const h = createHarness({ now: vn('2026-12-25', '22:58'), goLiveDate: d('2026-11-01') });
    h.jobs = createScheduler(h.jobDeps, { ...DEFAULT_SCHEDULER_OPTIONS, timesheetSlotTimeoutMs: 7 * 60_000 });
    await h.jobs.tick();
    h.timesheet.clear();
    h.repos.timesheetHashes.clear();
    // Mỗi lô flow trả lời đúng lúc hết hạn chờ: lô 1, 2, 3 bắt đầu ở phút 0, 2, 4; tới phút 6 chỉ còn 1 phút.
    h.timesheet.beforeWrite = () => h.clock.advance(TIMESHEET_BATCH_TIMEOUT_MS);

    await syncAt(h, '2026-12-25');
    for (let i = 0; i < 5; i++) {
      h.clock.advance(30_000);
      await h.jobs.tick();
    }

    expect(h.timesheet.calls.map((c) => c.length)).toEqual([100, 100, 100]);
    expect(adminAlerts(h)).toEqual([
      [
        'TIMESHEET-SYNC-2026-12-25',
        'The 23:00 timesheet sync for 2026-12-25 could not push 20 of 320 rows to SharePoint. Stopped at the 7-minute time limit; the rest is sent at the next run.',
      ],
    ]);
    const firstNight = sentKeys(h);

    h.timesheet.beforeWrite = null;
    await syncNight(h, '2026-12-26');

    const rest = sentKeys(h, 3);
    expect(rest).toHaveLength(20);
    expect(new Set([...firstNight, ...rest]).size).toBe(320);
    expect(h.timesheet.rows.size).toBe(320);
    expect(adminAlerts(h)).toHaveLength(1);
  });
});

describe('Bảng giờ: cột Notes (Ghi chú mốc và lý do đơn ân hạn, issue #157)', () => {
  const graceRequest = (h: Harness, status: 'OPEN' | 'REJECTED', reason: string) =>
    h.repos.requests.create({
      type: 'LATE_GRACE',
      personnelId: 'TNM001',
      workDate: d('2026-12-07'),
      shift: 'MORNING',
      reason,
      note: null,
      status,
      approver: 'TNM020',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });

  test('ghi chú Out chiều và đơn ân hạn ca sáng: mỗi mục một dòng theo thứ tự mốc, dạng "<Mốc> HH:mm: <nội dung>"', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-07', {
      inMorning: vn('2026-12-07', '08:20'),
      outMorning: vn('2026-12-07', '12:00'),
      inAfternoon: vn('2026-12-07', '13:30'),
      outAfternoon: vn('2026-12-07', '15:00'),
      punchNotes: { outAfternoon: 'đi khám bệnh' },
    });
    await graceRequest(h, 'OPEN', 'Kẹt xe');

    await syncAt(h, '2026-12-08');

    expect(rowOf(h, 'TNM001', '2026-12-07')?.notes).toBe('In sáng 08:20: Kẹt xe\nOut chiều 15:00: đi khám bệnh');
  });

  test('dấu băm của dòng có lý do đơn ân hạn không đổi khi Ca đổi sang mã tiếng Anh (#221): không phải gửi lại', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-07', { inMorning: vn('2026-12-07', '08:20'), outMorning: vn('2026-12-07', '12:00') });
    await graceRequest(h, 'OPEN', 'Kẹt xe');

    await syncAt(h, '2026-12-08');

    const key = recordIdOf(d('2026-12-07'), 'TNM001');
    // Dấu băm do bản trước #221 tính cho cùng dữ liệu.
    expect((await h.repos.timesheetHashes.get([key])).get(key)).toBe('695f66dbddd680e4309590a28c8b15e039700f705108b8f8659e058d561f28a7');
  });

  test('ngày không có ghi chú mốc và không có đơn ân hạn: notes là null', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-07', { inMorning: vn('2026-12-07', '08:00'), outMorning: vn('2026-12-07', '12:00') });

    await syncAt(h, '2026-12-08');

    expect(rowOf(h, 'TNM001', '2026-12-07')?.notes).toBeNull();
    expect(rowOf(h, 'TNM001', '2026-12-08')?.notes).toBeNull();
  });

  test('đơn ân hạn bị từ chối vẫn đưa lý do vào Notes', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-07', { inMorning: vn('2026-12-07', '08:40') });
    await graceRequest(h, 'REJECTED', 'Mưa to');

    await syncAt(h, '2026-12-08');

    expect(rowOf(h, 'TNM001', '2026-12-07')?.notes).toBe('In sáng 08:40: Mưa to');
  });

  test('ghi chú và lý do đơn có xuống dòng: gộp thành một dấu cách, mỗi mục vẫn một dòng', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-07', {
      inMorning: vn('2026-12-07', '08:20'),
      outMorning: vn('2026-12-07', '10:00'),
      punchNotes: { outMorning: 'đi khám bệnh \r\n\n  ở bệnh viện\nBạch Mai' },
    });
    await graceRequest(h, 'OPEN', 'Kẹt xe\n  ở cầu');

    await syncAt(h, '2026-12-08');

    expect(rowOf(h, 'TNM001', '2026-12-07')?.notes).toBe('In sáng 08:20: Kẹt xe ở cầu\nOut sáng 10:00: đi khám bệnh ở bệnh viện Bạch Mai');
  });

  test('thêm ghi chú mốc sau lần sync: lượt sau gửi lại đúng dòng đó', async () => {
    const h = await setup('2026-12-08');
    await seedRecord(h, 'TNM001', '2026-12-08', { inMorning: vn('2026-12-08', '08:00') });
    await syncAt(h, '2026-12-08');
    const sent = h.timesheet.calls.length;

    await seedRecord(h, 'TNM001', '2026-12-08', {
      inMorning: vn('2026-12-08', '08:00'),
      outMorning: vn('2026-12-08', '10:00'),
      punchNotes: { outMorning: 'đón con' },
    });
    await syncNight(h, '2026-12-09');

    expect(sentKeys(h, sent)).toContain('ATT-20261208-TNM001');
    expect(rowOf(h, 'TNM001', '2026-12-08')?.notes).toBe('Out sáng 10:00: đón con');
  });
});

describe('Bảng giờ: Admin sync tay', () => {
  /** Chặn flow giả ở đầu mỗi lô cho tới khi gọi `release`. */
  function gate(h: Harness) {
    let release: () => void = () => undefined;
    const open = new Promise<void>((resolve) => (release = resolve));
    h.timesheet.beforeWrite = () => open;
    return () => release();
  }

  const started = (h: Harness, by = 'Admin A') => {
    const r = h.jobs.syncTimesheetNow(by);
    if (r.kind !== 'started') throw new Error(`sync tay không chạy: ${r.kind}`);
    return r.done;
  };

  test('chạy ngay cửa sổ tới hôm nay, báo kết quả vào Nhóm Admin; bấm lại thì chỉ gửi dòng đổi và vẫn có kết quả', async () => {
    const h = createHarness({ now: vn('2026-12-09', '10:00') });
    await h.jobs.tick();
    h.timesheet.clear();
    h.repos.timesheetHashes.clear();
    await started(h);

    const total = h.timesheet.rows.size;
    expect(rowOf(h, 'TNM001', '2026-12-09')).toBeDefined();
    expect(alerts(h)).toEqual([
      [
        `TIMESHEET-SYNC-MANUAL-${vn('2026-12-09', '10:00').getTime()}`,
        `The manual timesheet sync started by Admin A pushed ${total} changed rows to SharePoint (${total} rows checked).`,
      ],
    ]);

    h.clock.advance(60_000);
    await started(h, 'Admin B');

    expect(h.timesheet.calls.flat()).toHaveLength(total);
    expect(alerts(h)[1]).toEqual([
      `TIMESHEET-SYNC-MANUAL-${vn('2026-12-09', '10:01').getTime()}`,
      `The manual timesheet sync started by Admin B pushed 0 changed rows to SharePoint (${total} rows checked).`,
    ]);
  });

  test('đang có lượt sync chạy thì bấm nữa là busy, không xếp thêm lượt', async () => {
    const h = createHarness({ now: vn('2026-12-09', '10:00') });
    await h.jobs.tick();
    const release = gate(h);
    const done = started(h);

    expect(h.jobs.syncTimesheetNow('Admin B')).toEqual({ kind: 'busy' });

    release();
    await done;
    expect(alerts(h)).toHaveLength(1);
  });

  test('chưa đặt TIMESHEET_FLOW_URL: off, không gửi gì', () => {
    const h = createHarness({ now: vn('2026-12-09', '10:00'), timesheetSyncEnabled: false });
    expect(h.jobs.syncTimesheetNow('Admin A')).toEqual({ kind: 'off' });
    expect(h.timesheet.calls).toEqual([]);
  });

  test('lượt 23:00 tới lúc lượt tay đang chạy: chờ lượt tay xong, không gửi lại dòng vừa gửi, không cảnh báo lỗi', async () => {
    const h = await setup('2026-12-08');
    const release = gate(h);
    const done = started(h);

    const night = syncAt(h, '2026-12-08');
    // Cho lượt 23:00 kịp tới hàng đợi Bảng giờ trước khi mở flow.
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await Promise.all([done, night]);

    const keys = sentKeys(h);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(h.timesheet.rows.size);
    // Chỉ có kết quả của lượt tay; lượt 23:00 thành công thì im lặng.
    expect(adminAlerts(h)).toEqual([[expect.stringMatching(/^TIMESHEET-SYNC-MANUAL-/), expect.stringContaining('pushed')]]);
  });

  test('lượt tay lỗi không chặn cảnh báo lỗi của lượt 23:00 cùng ngày', async () => {
    const h = await setup('2026-12-08');
    h.timesheet.failCall(1, 'Flow 502');
    h.timesheet.failCall(2, 'Flow 503');
    await started(h);
    await syncAt(h, '2026-12-08');

    const total = h.timesheet.calls[0]!.length;
    expect(alerts(h)).toEqual([
      [
        `TIMESHEET-SYNC-MANUAL-${vn('2026-12-08', '22:58').getTime()}`,
        `The manual timesheet sync started by Admin A could not push ${total} of ${total} rows to SharePoint. First error: Flow 502`,
      ],
      [
        'TIMESHEET-SYNC-2026-12-08',
        `The 23:00 timesheet sync for 2026-12-08 could not push ${total} of ${total} rows to SharePoint. First error: Flow 503`,
      ],
    ]);
  });
});
