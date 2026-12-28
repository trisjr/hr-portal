import { describe, expect, test } from 'vitest';
import { requestIdOf } from '../../shared/model/request.js';
import type { AttendanceRecord } from '../../shared/model/attendance.js';
import type { DayInput, LogworkStatusInput } from '../../shared/ports/attendance-rules.js';
import type { AttendanceRepo } from '../../shared/ports/repos.js';
import { parseLocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { D, makeTestDeps, messageOf, newRequest, recordOf, recordsOn, seedRecord, vn, type TestDeps } from '../testing/fixtures.js';
import { expectView } from '../testing/views.js';
import { handleDecision } from './approval.js';
import { routeAction } from '../router.js';
import { viewOfIntent } from '../views.js';
import { handlePunch } from './punch.js';

type Punch = Extract<ActionData, { verb: 'punch' }>;
const at = (t: string) => vn('2026-12-07', t);

const action = (card: Punch['card'], shift: Punch['shift'], workDate = D): Punch => ({
  verb: 'punch',
  personnelId: 'TNM001',
  workDate,
  card,
  shift,
  choice: 'confirm',
});

async function press(t: TestDeps, time: Date, a: Punch, userAgent: string | null = null) {
  t.clock.set(time);
  return handlePunch(t.deps, t.employee('TNM001'), a, { ip: 'unknown', userAgent });
}

/** Bấm thẻ Check-in và lấy view Check-in trả về. */
async function pressIn(t: TestDeps, time: Date, a: Punch) {
  return expectView(await press(t, time, a), 'checkIn').view;
}

/** Bấm thẻ Check-out và lấy view Check-out trả về. */
async function pressOut(t: TestDeps, time: Date, a: Punch) {
  return expectView(await press(t, time, a), 'checkOut').view;
}

/** Một dòng logwork TNM001 nhập trên site cho ngày `D`. */
const addLine = (t: TestDeps) =>
  t.repos.logworkEntries.add({ personnelId: 'TNM001', workDate: D, addedAt: at('16:20'), project: 'Dev', content: 'Làm API', links: [], detail: null });

/** Lượt `mutate` đầu dừng trước hàng đợi cho tới khi `open()`; các lượt sau chạy ngay. */
class GatedAttendanceRepo implements AttendanceRepo {
  private used = false;
  private enter!: () => void;
  open!: () => void;
  readonly reached = new Promise<void>((r) => (this.enter = r));
  private readonly gate = new Promise<void>((r) => (this.open = r));
  constructor(private readonly inner: AttendanceRepo) {}

  get(recordId: string) {
    return this.inner.get(recordId);
  }

  listInRange(from: Parameters<AttendanceRepo['listInRange']>[0], to: Parameters<AttendanceRepo['listInRange']>[1]) {
    return this.inner.listInRange(from, to);
  }

  async mutate(recordId: string, fn: (current: AttendanceRecord | null) => AttendanceRecord) {
    if (!this.used) {
      this.used = true;
      this.enter();
      await this.gate;
    }
    return this.inner.mutate(recordId, fn);
  }
}

describe('Check-in', () => {
  test('Check-in sáng đúng giờ: ghi In, view đã check-in không có lựa chọn tan ca sớm', async () => {
    const t = makeTestDeps(at('08:05'));
    const v = await pressIn(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    const r = await recordOf(t, 'TNM001');
    expect(r?.inMorning).toEqual(at('08:05'));
    expect(r?.sourceAudit).toEqual(['SELF']);
    expect(v).toMatchObject({ shift: 'MORNING', state: { kind: 'done', inAt: at('08:05'), outAt: null } });
    expect(v.state).not.toHaveProperty('canLeaveEarly');
  });

  test('lựa chọn tan ca sớm cũ (early) không còn: lượt bấm không hợp lệ, không ghi Out', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    t.clock.set(at('10:30'));
    const result = await routeAction(t.deps, { actor: t.employee('TNM001'), verb: 'punch', data: { ...action('CHECK_IN', 'MORNING'), choice: 'early' } });
    expect(messageOf(result)).toBe('This card is invalid or no longer usable.');
    expect((await recordOf(t, 'TNM001'))?.outMorning).toBeNull();
  });

  test('Check-in sáng lúc 12:00: thẻ Đã hết hạn, không ghi', async () => {
    const t = makeTestDeps(at('12:00'));
    const v = await pressIn(t, at('12:00'), action('CHECK_IN', 'MORNING'));
    expect(v.state).toEqual({ kind: 'expired', inAt: null, outAt: null });
    expect(await recordOf(t, 'TNM001')).toBeNull();
  });

  test('bấm Check-in lúc 07:44:59, khung In chưa mở: không ghi, nhận thẻ notOpen mở lúc 07:45, đúng thẻ trang Hôm nay đọc', async () => {
    const now = new Date(at('07:44').getTime() + 59_000);
    const t = makeTestDeps(now);
    const v = await pressIn(t, now, action('CHECK_IN', 'MORNING'));
    expect(v.state).toEqual({ kind: 'notOpen', opensAt: at('07:45') });
    expect(await recordOf(t, 'TNM001')).toBeNull();
    const read = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' }, now);
    expect(v).toEqual(expectView(read, 'checkIn').view);
  });

  test('check-in 08:05 rồi 12:10 bấm lại Check-in: thẻ đã ghi giờ In 08:05, không ghi Out', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    const v = await pressIn(t, at('12:10'), action('CHECK_IN', 'MORNING'));
    expect(v.state).toEqual({ kind: 'done', inAt: at('08:05'), late: { kind: 'none' }, outAt: null, note: null, acceptsNote: false });
    expect((await recordOf(t, 'TNM001'))?.outMorning).toBeNull();
  });

  test('ca có In, bấm lại Check-in sau giờ đóng khung In: đúng thẻ trang Hôm nay đọc, có In, late, ghi chú và Out sớm chấm hộ', async () => {
    const t = makeTestDeps(at('12:30'));
    t.rules.lateMinutes = () => 40;
    await seedRecord(t, 'TNM001', { inMorning: at('08:40'), outMorning: at('10:30'), punchNotes: { inMorning: 'Xe hỏng' } });
    const v = await pressIn(t, at('12:30'), action('CHECK_IN', 'MORNING'));
    expect(v.state).toEqual({
      kind: 'done',
      inAt: at('08:40'),
      late: { kind: 'ineligible', lateMinutes: 40, why: 'TOO_LATE' },
      outAt: at('10:30'),
      note: 'Xe hỏng',
      acceptsNote: false,
    });
    const read = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' }, at('12:30'));
    expect(v).toEqual(expectView(read, 'checkIn').view);
  });

  test('thẻ Check-in sau giờ đóng khung In chỉ giữ Out sớm (chấm hộ), không hiện Out của thẻ Check-out', async () => {
    const t = makeTestDeps(at('12:30'));
    await seedRecord(t, 'TNM001', { inMorning: at('08:05'), outMorning: at('10:30') });
    const early = await pressIn(t, at('12:30'), action('CHECK_IN', 'MORNING'));
    expect(early.state).toMatchObject({ kind: 'done', inAt: at('08:05'), outAt: at('10:30') });

    await seedRecord(t, 'TNM001', { inMorning: at('08:05'), outMorning: at('12:05') });
    const normal = await pressIn(t, at('12:30'), action('CHECK_IN', 'MORNING'));
    expect(normal.state).toMatchObject({ kind: 'done', inAt: at('08:05'), outAt: null });
  });

  test('bấm lại Check-in: không đổi mốc, không thêm log', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    const v = await pressIn(t, at('08:20'), action('CHECK_IN', 'MORNING'));
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:05'));
    expect(v.state).toMatchObject({ kind: 'done', inAt: at('08:05') });
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
  });

  test('muộn: ghi In trước rồi mới hỏi lý do', async () => {
    const t = makeTestDeps(at('08:25'));
    t.rules.lateMinutes = () => 25;
    const v = await pressIn(t, at('08:25'), action('CHECK_IN', 'MORNING'));
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:25'));
    expect(v.state).toMatchObject({ kind: 'done', late: { kind: 'askReason', lateMinutes: 25 } });
  });

  test('Check-in chiều gọi shiftLateMinutes với ca Chiều', async () => {
    const t = makeTestDeps(at('13:40'));
    await press(t, at('13:40'), action('CHECK_IN', 'AFTERNOON'));
    expect(t.rules.callsOf('shiftLateMinutes')).toEqual([
      { workDate: D, shift: 'AFTERNOON', punchIn: at('13:40'), shifts: t.deps.config.shifts },
    ]);
  });

  test('có In sáng, thiếu Out sáng rồi Check-in chiều: không tự điền Out sáng, không log (ADR 0001)', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    await press(t, at('13:35'), action('CHECK_IN', 'AFTERNOON'));
    const r = await recordOf(t, 'TNM001');
    expect(r).toMatchObject({ outMorning: null, inAfternoon: at('13:35'), flags: [], sourceAudit: ['SELF'] });
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
  });

  test('không có In sáng thì không tự điền', async () => {
    const t = makeTestDeps(at('13:35'));
    await press(t, at('13:35'), action('CHECK_IN', 'AFTERNOON'));
    expect((await recordOf(t, 'TNM001'))?.outMorning).toBeNull();
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
  });

  test('UAT #2: lượt bấm đầu tạo bản ghi, lượt sau cập nhật đúng bản ghi đó', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    const first = await recordsOn(t);
    expect(first.map((r) => r.recordId)).toEqual(['ATT-20261207-TNM001']);
    await press(t, at('12:01'), action('CHECK_OUT', 'MORNING'));
    const all = await recordsOn(t);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ recordId: 'ATT-20261207-TNM001', inMorning: at('08:05'), outMorning: at('12:01') });
    expect(t.rules.callsOf('computeDay')).toHaveLength(2);
  });

  test('2 lượt bấm Check-in song song: 1 mốc In, 0 dòng log, cả 2 trả view đã check-in', async () => {
    const t = makeTestDeps(at('08:05'));
    const emp = t.employee('TNM001');
    const p1 = handlePunch(t.deps, emp, action('CHECK_IN', 'MORNING'));
    t.clock.set(new Date(at('08:05').getTime() + 30_000));
    const p2 = handlePunch(t.deps, emp, action('CHECK_IN', 'MORNING'));
    const views = (await Promise.all([p1, p2])).map((r) => expectView(r, 'checkIn').view);
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:05'));
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
    for (const v of views) expect(v.state).toMatchObject({ kind: 'done', inAt: at('08:05') });
  });
});

describe('Check-in bằng điện thoại: báo cho chính người bấm', () => {
  const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const TABLET = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const TNM001 = { kind: 'person', personnelId: 'TNM001' } as const;

  test.each([
    ['MORNING', '08:05'],
    ['AFTERNOON', '13:35'],
  ] as const)('ca %s lúc %s: gửi đúng một PHONE_CHECK_IN của ca đó', async (shift, time) => {
    const t = makeTestDeps(at(time));
    await press(t, at(time), action('CHECK_IN', shift), PHONE);
    expect(t.cards.sent).toEqual([{ target: TNM001, intent: { kind: 'PHONE_CHECK_IN', workDate: D, shift }, at: at(time) }]);
  });

  test.each([
    ['máy tính', DESKTOP],
    ['máy tính bảng', TABLET],
    ['thiết bị không nhận ra', null],
  ])('%s: ghi In, không gửi', async (_, userAgent) => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'), userAgent);
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:05'));
    expect(t.cards.sent).toEqual([]);
  });

  test('đã có In từ máy tính, bấm lại bằng điện thoại trong khung In: không gửi', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'), DESKTOP);
    await press(t, at('08:20'), action('CHECK_IN', 'MORNING'), PHONE);
    expect(t.cards.sent).toEqual([]);
  });

  test('Check-out bằng điện thoại: ghi Out, không gửi', async () => {
    const t = makeTestDeps(at('12:01'));
    await press(t, at('12:01'), action('CHECK_OUT', 'MORNING'), PHONE);
    expect((await recordOf(t, 'TNM001'))?.outMorning).toEqual(at('12:01'));
    expect(t.cards.sent).toEqual([]);
  });

  test('gửi lỗi: vẫn ghi In, trả view đã check-in và ghi log lỗi', async () => {
    const t = makeTestDeps(at('08:05'));
    t.cards.failFor(TNM001);
    const result = await press(t, at('08:05'), action('CHECK_IN', 'MORNING'), PHONE);
    expect(expectView(result, 'checkIn').view.state).toMatchObject({ kind: 'done', inAt: at('08:05') });
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:05'));
    expect(t.logger.lines).toEqual([expect.stringMatching(/^ERROR Không gửi được thông báo Check-in bằng điện thoại /)]);
  });
});

describe('Check-in muộn: view trả về từ handlePunch', () => {
  const GRACE_MORNING = requestIdOf('LATE_GRACE', D, 'TNM001', 'MORNING');

  test('muộn còn ân hạn: view hỏi lý do', async () => {
    const t = makeTestDeps(at('08:25'));
    t.rules.lateMinutes = () => 10;
    const v = await pressIn(t, at('08:25'), action('CHECK_IN', 'MORNING'));
    expect(v.state).toMatchObject({ kind: 'done', late: { kind: 'askReason', lateMinutes: 10 } });
  });

  test('muộn không đủ điều kiện vì quá 30 phút: view nói lý do, còn nhận ghi chú trong khung In', async () => {
    const t = makeTestDeps(at('08:50'));
    t.rules.lateMinutes = () => 35;
    const v = await pressIn(t, at('08:50'), action('CHECK_IN', 'MORNING'));
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:50'));
    expect(v.state).toMatchObject({ kind: 'done', late: { kind: 'ineligible', lateMinutes: 35, why: 'TOO_LATE' }, acceptsNote: true });
    expect(await t.repos.requests.get(GRACE_MORNING)).toBeNull();
  });

  test('muộn không đủ điều kiện vì tuần đã dùng: view nói lý do', async () => {
    const t = makeTestDeps(at('08:35'));
    t.rules.lateMinutes = () => 20;
    t.rules.graceEligible = () => false;
    const v = await pressIn(t, at('08:35'), action('CHECK_IN', 'MORNING'));
    expect(v.state).toMatchObject({ kind: 'done', late: { kind: 'ineligible', lateMinutes: 20, why: 'WEEK_USED' } });
    expect(await t.repos.requests.get(GRACE_MORNING)).toBeNull();
  });

  test('Check-in chiều muộn lúc 14:00: ghi In chiều, view hỏi lý do cho ca Chiều', async () => {
    const t = makeTestDeps(at('14:00'));
    t.rules.lateMinutes = (shift) => (shift === 'AFTERNOON' ? 15 : 0);
    const v = await pressIn(t, at('14:00'), action('CHECK_IN', 'AFTERNOON'));
    expect((await recordOf(t, 'TNM001'))?.inAfternoon).toEqual(at('14:00'));
    expect(v).toMatchObject({
      shift: 'AFTERNOON',
      state: { kind: 'done', inAt: at('14:00'), late: { kind: 'askReason', lateMinutes: 15 } },
    });
  });

  test('Check-in chiều lúc 17:30: view Đã hết hạn, không ghi, không tự điền Out sáng', async () => {
    const t = makeTestDeps(at('17:30'));
    await seedRecord(t, 'TNM001', { inMorning: at('08:05') });
    const v = await pressIn(t, at('17:30'), action('CHECK_IN', 'AFTERNOON'));
    expect(v.state).toEqual({ kind: 'expired', inAt: null, outAt: null });
    const r = await recordOf(t, 'TNM001');
    expect(r).toMatchObject({ inAfternoon: null, outMorning: null, flags: [] });
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
  });
});

describe('Check-out', () => {
  test('Check-out sáng: ghi Out sáng', async () => {
    const t = makeTestDeps(at('12:01'));
    const v = await pressOut(t, at('12:01'), action('CHECK_OUT', 'MORNING'));
    expect((await recordOf(t, 'TNM001'))?.outMorning).toEqual(at('12:01'));
    expect(v.state).toEqual({ kind: 'done', outAt: at('12:01'), note: null });
    expect(t.rules.callsOf('logworkStatusOf')).toEqual([]);
  });

  for (const [shift, time, opens] of [
    ['MORNING', '11:59', '12:00'],
    ['AFTERNOON', '17:29', '17:30'],
  ] as const) {
    test(`Check-out ${shift} lúc ${time}, trước giờ hết ca, có In mà không ghi chú: từ chối, không ghi Out, không đọc logwork`, async () => {
      const t = makeTestDeps(at(time));
      await seedRecord(t, 'TNM001', { inMorning: at('08:05'), outMorning: shift === 'AFTERNOON' ? at('12:01') : null, inAfternoon: shift === 'AFTERNOON' ? at('13:31') : null });
      const result = await press(t, at(time), action('CHECK_OUT', shift));
      expect(messageOf(result)).toBe(`Enter a note to check out before ${opens}.`);
      const r = await recordOf(t, 'TNM001');
      expect(shift === 'MORNING' ? r?.outMorning : r?.outAfternoon).toBeNull();
      expect(t.rules.callsOf('logworkStatusOf')).toEqual([]);
    });
  }

  test('bấm Check-out sáng lúc 10:00, ca chưa có In: không ghi, nhận thẻ notOpen mở lúc 12:00, kể cả có ghi chú', async () => {
    const t = makeTestDeps(at('10:00'));
    for (const a of [action('CHECK_OUT', 'MORNING'), { ...action('CHECK_OUT', 'MORNING'), note: 'Đi khám' }]) {
      const v = await pressOut(t, at('10:00'), a);
      expect(v.state).toEqual({ kind: 'notOpen', opensAt: at('12:00') });
      const read = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_OUT', workDate: D, shift: 'MORNING' }, at('10:00'));
      expect(v).toEqual(expectView(read, 'checkOut').view);
    }
    expect(await recordOf(t, 'TNM001')).toBeNull();
  });

  test('Check-out sáng lúc 13:30: hết hạn', async () => {
    const t = makeTestDeps(at('13:30'));
    const v = await pressOut(t, at('13:30'), action('CHECK_OUT', 'MORNING'));
    expect(v.state).toEqual({ kind: 'expired', outAt: null });
    expect(await recordOf(t, 'TNM001')).toBeNull();
  });

  test('bấm lại Check-out sáng lúc 13:40 khi đã có Out: thẻ đã ghi giờ Out, không ghi lại', async () => {
    const t = makeTestDeps(at('13:40'));
    await seedRecord(t, 'TNM001', { inMorning: at('08:05'), outMorning: at('12:05') });
    const v = await pressOut(t, at('13:40'), action('CHECK_OUT', 'MORNING'));
    expect(v.state).toEqual({ kind: 'done', outAt: at('12:05'), note: null });
    expect((await recordOf(t, 'TNM001'))?.outMorning).toEqual(at('12:05'));
  });

  test('Out sớm kèm ghi chú rồi bấm lại Check-out sau giờ đóng khung Out: đúng thẻ trang Hôm nay đọc, có giờ Out và ghi chú', async () => {
    const t = makeTestDeps(at('11:00'));
    await seedRecord(t, 'TNM001', { inMorning: at('08:05') });
    await press(t, at('11:00'), { ...action('CHECK_OUT', 'MORNING'), note: 'Đi khám' });
    const v = await pressOut(t, at('13:40'), action('CHECK_OUT', 'MORNING'));
    expect(v.state).toEqual({ kind: 'done', outAt: at('11:00'), note: 'Đi khám' });
    const read = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_OUT', workDate: D, shift: 'MORNING' }, at('13:40'));
    expect(v).toEqual(expectView(read, 'checkOut').view);
  });

  test('Check-out chiều 17:45: Out 17:45, LogworkStatus từ logworkStatusOf, ClickUpTasks', async () => {
    const t = makeTestDeps(at('17:45'));
    await addLine(t);
    t.rules.logworkStatus = 'LOGGED';
    await pressOut(t, at('17:45'), action('CHECK_OUT', 'AFTERNOON'));
    const r = await recordOf(t, 'TNM001');
    expect(r?.outAfternoon).toEqual(at('17:45'));
    expect(r?.logworkStatus).toBe('LOGGED');
    expect(r?.clickUpTasks).toBe('[16:20] Dev — Làm API');
    const input = t.rules.callsOf('logworkStatusOf')[0] as LogworkStatusInput;
    expect(input.daily).toEqual({ status: 'LOGGED', lines: [{ addedAt: at('16:20'), project: 'Dev', content: 'Làm API', links: [] }] });
    expect(input.employee.personnelId).toBe('TNM001');
  });

  test('Check-out chiều kèm dòng logwork đang gõ: lưu dòng trước rồi ghi Out, LogworkStatus và ClickUpTasks thấy dòng đó', async () => {
    const t = makeTestDeps(at('17:45'));
    await t.repos.logworkProjects.add('Dev');
    t.rules.logworkStatus = 'LOGGED';
    t.clock.set(at('17:45'));
    const data = {
      ...action('CHECK_OUT', 'AFTERNOON'),
      project: 'Dev',
      content: '  Làm API  ',
      links: 'https://example.com/pr/1\n',
      detail: ' Đã xong ',
    };
    const result = await routeAction(t.deps, { actor: t.employee('TNM001'), verb: 'punch', data });
    expect(expectView(result, 'checkOut').view.state).toEqual({ kind: 'done', outAt: at('17:45'), note: null });
    expect(await t.repos.logworkEntries.listDay('TNM001', D)).toMatchObject([
      { project: 'Dev', content: 'Làm API', links: ['https://example.com/pr/1'], detail: 'Đã xong', addedAt: at('17:45') },
    ]);
    expect(await recordOf(t, 'TNM001')).toMatchObject({
      outAfternoon: at('17:45'),
      logworkStatus: 'LOGGED',
      clickUpTasks: '[17:45] Dev — Làm API\n  https://example.com/pr/1',
    });
    // Lượt đọc logwork của mốc Out (lượt cuối) đã thấy dòng vừa lưu.
    const input = t.rules.callsOf('logworkStatusOf').at(-1) as LogworkStatusInput;
    expect(input.daily.lines).toMatchObject([{ project: 'Dev', content: 'Làm API' }]);
  });

  test('Check-out chiều kèm dòng logwork bị từ chối (dự án không có trong danh sách): báo lỗi, không lưu dòng, không ghi Out', async () => {
    const t = makeTestDeps(at('17:45'));
    await t.repos.logworkProjects.add('Dev');
    t.clock.set(at('17:45'));
    const data = { ...action('CHECK_OUT', 'AFTERNOON'), project: 'Không có', content: 'Làm API', links: '', detail: '' };
    const result = await routeAction(t.deps, { actor: t.employee('TNM001'), verb: 'punch', data });
    expect(messageOf(result)).toBe('Not checked out. Your logwork line was not saved: Choose a project from the list.');
    expect(await t.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);
    expect((await recordOf(t, 'TNM001'))?.outAfternoon ?? null).toBeNull();
  });

  test('LogworkStatus Không: ClickUpTasks giữ trống', async () => {
    const t = makeTestDeps(at('17:45'));
    t.rules.logworkStatus = 'MISSING';
    await press(t, at('17:45'), action('CHECK_OUT', 'AFTERNOON'));
    expect(await recordOf(t, 'TNM001')).toMatchObject({ logworkStatus: 'MISSING', clickUpTasks: null });
  });

  test('Check-out sau 18:00: ghi Out bằng giờ bấm, vẫn đọc dòng logwork', async () => {
    const t = makeTestDeps(at('19:00'));
    await addLine(t);
    t.rules.logworkStatus = 'LOGGED';
    const v = await pressOut(t, at('19:00'), action('CHECK_OUT', 'AFTERNOON'));
    expect(await recordOf(t, 'TNM001')).toMatchObject({
      outAfternoon: at('19:00'),
      logworkStatus: 'LOGGED',
      clickUpTasks: '[16:20] Dev — Làm API',
    });
    expect(t.rules.callsOf('logworkStatusOf')).toHaveLength(1);
    expect(v.state).toEqual({ kind: 'done', outAt: at('19:00'), note: null });
  });

  test('lựa chọn Quên bấm cũ (forgot) không còn: lượt bấm không hợp lệ, không ghi 17:30', async () => {
    const t = makeTestDeps(at('19:00'));
    t.clock.set(at('19:00'));
    const result = await routeAction(t.deps, { actor: t.employee('TNM001'), verb: 'punch', data: { ...action('CHECK_OUT', 'AFTERNOON'), choice: 'forgot' } });
    expect(messageOf(result)).toBe('This card is invalid or no longer usable.');
    expect(await recordOf(t, 'TNM001')).toBeNull();
  });

  test('Check-out chiều lúc 23:58:59: còn trong khung, ghi Out', async () => {
    const last = new Date(at('23:58').getTime() + 59_000);
    const t = makeTestDeps(last);
    await press(t, last, action('CHECK_OUT', 'AFTERNOON'));
    expect((await recordOf(t, 'TNM001'))?.outAfternoon).toEqual(last);
  });

  test('bấm Check-out chiều lúc 23:59:00: Đã hết hạn, không ghi Out', async () => {
    const t = makeTestDeps(at('23:59'));
    const v = await pressOut(t, at('23:59'), action('CHECK_OUT', 'AFTERNOON'));
    expect(v.state).toEqual({ kind: 'expired', outAt: null });
    expect(await recordOf(t, 'TNM001')).toBeNull();
  });

  test('Admin duyệt LATE_GRACE khi Check-out chiều đã đọc đơn Chờ duyệt mà chưa ghi: cột tính toán theo đơn đã duyệt', async () => {
    const t = makeTestDeps(at('17:50'));
    await seedRecord(t, 'TNM001', { inMorning: at('08:20'), outMorning: at('12:00'), inAfternoon: at('13:30') });
    const grace = await t.repos.requests.create(
      newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', shift: 'MORNING', reason: 'Kẹt xe', approver: 'TNM020' }),
    );
    // Domain giả: muộn 20 phút được làm bù khi đơn đã duyệt và Out chiều từ 17:50 (design mục 7).
    t.rules.computeDay = (i: DayInput) => {
      const approved = i.requests.some((r) => r.type === 'LATE_GRACE' && r.status === 'ACCEPTED');
      const madeUp = i.record?.outAfternoon != null && i.record.outAfternoon >= at('17:50');
      return { ...t.rules.dayResult, lateMinutes: 20, shortfallMinutes: approved && madeUp ? 0 : 20, isCompensated: approved && madeUp };
    };
    const gated = new GatedAttendanceRepo(t.repos.attendance);
    t.deps.attendance = gated;

    const punching = handlePunch(t.deps, t.employee('TNM001'), action('CHECK_OUT', 'AFTERNOON'));
    await gated.reached;
    await handleDecision(t.deps, t.employee('TNM020'), {
      verb: 'decide',
      requestId: grace.requestId,
      decision: 'approve',
      note: '',
      from: 'approval',
      version: 0,
    });
    gated.open();
    await punching;

    expect(await recordOf(t, 'TNM001')).toMatchObject({ outAfternoon: at('17:50'), shortfallMinutes: 0, isCompensated: true });
  });

  test('thẻ Check-out chiều hôm qua bấm lúc 00:10: hết hạn', async () => {
    const t = makeTestDeps(at('00:10'));
    const yesterday = parseLocalDate('2026-12-06');
    const v = await pressOut(t, vn('2026-12-07', '00:10'), action('CHECK_OUT', 'AFTERNOON', yesterday));
    expect(v.state).toEqual({ kind: 'expired', outAt: null });
    expect(await recordOf(t, 'TNM001', yesterday)).toBeNull();
  });

  test('bấm lại Check-out khi đã có Out: không ghi, không đọc lại logwork', async () => {
    const t = makeTestDeps(at('17:45'));
    await seedRecord(t, 'TNM001', { outAfternoon: at('17:40') });
    const v = await pressOut(t, at('17:50'), action('CHECK_OUT', 'AFTERNOON'));
    expect((await recordOf(t, 'TNM001'))?.outAfternoon).toEqual(at('17:40'));
    expect(t.rules.callsOf('logworkStatusOf')).toEqual([]);
    expect(v.state).toEqual({ kind: 'done', outAt: at('17:40'), note: null });
  });

  test('tự bấm không ghi log điều chỉnh', async () => {
    const t = makeTestDeps(at('08:05'));
    await press(t, at('08:05'), action('CHECK_IN', 'MORNING'));
    await press(t, at('12:05'), action('CHECK_OUT', 'MORNING'));
    await press(t, at('13:35'), action('CHECK_IN', 'AFTERNOON'));
    await press(t, at('17:35'), action('CHECK_OUT', 'AFTERNOON'));
    expect(await t.repos.logs.listInRange(D, D)).toEqual([]);
  });
});
