// Kết quả Admin đã quyết trong từng ngày của trang Công của tôi (#379), quyết qua site như Admin làm.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES } from '../bot/testing/fixtures.js';
import { ADMIN, MEMBER } from '../overview/testing.js';
import type { ShiftName } from '../shared/model/attendance.js';
import type { HrRequest, RequestType } from '../shared/model/request.js';
import { parseLocalDate } from '../shared/time.js';
import { FULL_DAY, myMonthSetup, type DayPunches } from './testing.js';

const MON = '2026-12-07';

function setup() {
  const s = myMonthSetup(MON, '08:00');
  /** Đơn `type` (ca `shift`) ngày MON của `MEMBER`, bản mới nhất. */
  const request = async (type: RequestType, shift: ShiftName | null): Promise<HrRequest> => {
    const day = parseLocalDate(MON);
    const found = (await s.h.repos.requests.listInRange(day, day)).find((r) => r.type === type && r.shift === shift && r.personnelId === 'TNM001');
    if (found === undefined) throw new Error(`không có đơn ${type}`);
    return found;
  };
  /** Admin thao tác trên bản mới nhất của đơn `r`, một phút sau thao tác trước. */
  const adminActs = async (r: HrRequest, body: Record<string, string>) => {
    s.h.clock.advance(60_000);
    const version = String((await request(r.type, r.shift)).version);
    const res = await s.act(ADMIN, { ...body, requestId: r.requestId, version });
    expect(res.kind).toBe('view');
  };
  const decide = (r: HrRequest, decision: 'approve' | 'pending' | 'reject', note = '') =>
    adminActs(r, { verb: 'decide', decision, note, from: 'approval' });
  const reopen = (r: HrRequest) => adminActs(r, { verb: 'reopen', reason: 'Xem lại lần nữa' });
  const decideAbsentShift = (r: HrRequest, decision: 'P' | 'KL' | 'Ro' | 'pending', o: { fullDay?: boolean; ruleBreach?: boolean } = {}) =>
    adminActs(r, { verb: 'decideAbsence', decision, fullDay: String(o.fullDay ?? false), ruleBreach: String(o.ruleBreach ?? false) });
  const codes = async () => {
    const { MORNING, AFTERNOON } = (await s.day(MON)).shifts;
    return [MORNING.code, AFTERNOON.code];
  };
  const decisions = async () => (await s.day(MON)).decisions;
  /** In sáng 08:20 kèm lý do: đơn ân hạn đang chờ. */
  const graceRequest = async (rest: DayPunches = {}) => {
    await s.punchDay(MON, { inMorning: '08:20' });
    await s.act(MEMBER, { verb: 'lateReason', personnelId: 'TNM001', workDate: MON, shift: 'MORNING', reason: 'Kẹt xe' });
    await s.punchDay(MON, rest);
    return request('LATE_GRACE', 'MORNING');
  };
  return { ...s, request, decide, decideAbsentShift, reopen, codes, decisions, graceRequest };
}

test('ngày không có gì để quyết: không có kết quả nào', async () => {
  const s = setup();
  await s.punchDay(MON, FULL_DAY);
  expect(await s.decisions()).toEqual([]);
});

test.each([
  ['approve', 'GRACE_APPROVED'],
  ['pending', 'GRACE_WAITING'],
  ['reject', 'GRACE_REJECTED'],
] as const)('đơn ân hạn chờ Admin, rồi quyết %s: %s', async (decision, result) => {
  const s = setup();
  const grace = await s.graceRequest();
  expect(await s.decisions()).toEqual([{ result: 'GRACE_WAITING', shift: 'MORNING', note: null }]);
  await s.decide(grace, decision);
  expect(await s.decisions()).toEqual([{ result, shift: 'MORNING', note: null }]);
});

describe('ca vắng', () => {
  /** Không bấm gì cả ngày, hai ca thành ca vắng lúc 08:30 và 14:00; Admin quyết ca sáng lúc 09:00 và xem lại hôm sau. */
  const absentDay = async (code: 'P' | 'KL' | 'Ro' | 'pending', o: { fullDay?: boolean; ruleBreach?: boolean } = {}) => {
    const s = setup();
    await s.jumpTo(MON, '09:00');
    await s.decideAbsentShift(await s.request('ABSENT_SHIFT', 'MORNING'), code, o);
    await s.jumpTo(MON, '14:00');
    await s.jumpTo('2026-12-08', '09:00');
    return s;
  };

  test('quyết Ro: vắng không phép, khác với ca thiếu mốc cũng ra Ro', async () => {
    const absent = await absentDay('Ro');
    expect(await absent.codes()).toEqual(['Ro', 'Pending']);
    expect(await absent.decisions()).toEqual([{ result: 'ABSENT_UNEXCUSED', shift: 'MORNING', note: null }]);

    const missing = setup();
    await missing.punchDay(MON, { ...FULL_DAY, outMorning: undefined });
    await missing.jumpTo('2026-12-08', '09:00');
    expect(await missing.codes()).toEqual(['Ro', 'X']);
    expect(await missing.decisions()).toEqual([]);
  });

  test('quyết Ro cả ngày: một lần vắng không phép của cả ngày, không phải hai', async () => {
    const s = await absentDay('Ro', { fullDay: true });
    expect(await s.codes()).toEqual(['Ro', 'Ro']);
    expect(await s.decisions()).toEqual([{ result: 'ABSENT_UNEXCUSED', shift: null, note: null }]);
  });

  test('hai ca vắng quyết riêng, kể cả khi ca sáng quyết cả ngày sau khi đã có ca vắng chiều: mỗi ca một kết quả', async () => {
    const s = setup();
    await s.jumpTo(MON, '08:30');
    await s.jumpTo(MON, '14:00');
    await s.decideAbsentShift(await s.request('ABSENT_SHIFT', 'MORNING'), 'Ro', { fullDay: true });
    await s.decideAbsentShift(await s.request('ABSENT_SHIFT', 'AFTERNOON'), 'P');
    expect(await s.codes()).toEqual(['Ro', 'P']);
    expect(await s.decisions()).toEqual([
      { result: 'ABSENT_UNEXCUSED', shift: 'MORNING', note: null },
      { result: 'LEAVE_P', shift: 'AFTERNOON', note: null },
    ]);
  });

  test.each([
    ['P', 'LEAVE_P'],
    ['KL', 'LEAVE_KL'],
  ] as const)('quyết %s: nghỉ phép với mã của nó', async (code, result) => {
    const s = await absentDay(code, { fullDay: true });
    expect(await s.codes()).toEqual([code, code]);
    expect(await s.decisions()).toEqual([{ result, shift: null, note: null }]);
  });

  test.each(['P', 'KL'] as const)('Admin đánh dấu vi phạm nội quy thời gian khi quyết %s: thêm một kết quả', async (code) => {
    const s = await absentDay(code, { ruleBreach: true });
    expect(await s.decisions()).toEqual([
      { result: `LEAVE_${code}`, shift: 'MORNING', note: null },
      { result: 'TIME_RULE_BREACH', shift: 'MORNING', note: null },
    ]);
  });

  test('quyết định Ro có kèm vi phạm nội quy thời gian: thấy cả hai', async () => {
    const s = await absentDay('pending');
    // Site hiện không gửi được cặp này, nhưng mô hình lưu và tính được.
    await s.h.repos.requests.mutate((await s.request('ABSENT_SHIFT', 'MORNING')).requestId, (r) => ({
      ...r,
      status: 'ACCEPTED',
      absence: { code: 'Ro', fullDay: true, ruleBreach: true },
    }));
    expect((await s.decisions()).map((d) => d.result)).toContain('TIME_RULE_BREACH');
  });

  test('chưa quyết, để Pending, hoặc mở lại: chưa có kết quả nào', async () => {
    const s = await absentDay('pending');
    expect(await s.codes()).toEqual(['Pending', 'Pending']);
    expect(await s.decisions()).toEqual([]);
    const absent = await s.request('ABSENT_SHIFT', 'MORNING');
    await s.decideAbsentShift(absent, 'Ro', { fullDay: true });
    expect(await s.decisions()).toHaveLength(1);
    await s.reopen(absent);
    expect(await s.decisions()).toEqual([]);
  });

  test('quyết cả ngày từ sáng mà chiều người đó vẫn bấm In: kết quả chỉ còn của ca sáng', async () => {
    const s = setup();
    await s.jumpTo(MON, '08:30');
    await s.decideAbsentShift(await s.request('ABSENT_SHIFT', 'MORNING'), 'Ro', { fullDay: true });
    await s.punchDay(MON, { inAfternoon: '13:30', outAfternoon: '17:30' });
    expect(await s.codes()).toEqual(['Ro', 'X']);
    expect(await s.decisions()).toEqual([{ result: 'ABSENT_UNEXCUSED', shift: 'MORNING', note: null }]);
  });

  test('mốc In đến sau hủy ca vắng: không còn kết quả nào', async () => {
    const s = await absentDay('Ro');
    await s.proxy(MON, 'inMorning', '08:00', 'quên bấm');
    await s.proxy(MON, 'outMorning', '12:00', 'quên bấm');
    expect(await s.codes()).toEqual(['X', 'Pending']);
    expect(await s.decisions()).toEqual([]);
  });
});

describe('ngày thiếu logwork', () => {
  /** Bấm đủ 4 mốc, không có dòng logwork nào: cuối ngày thành ngày thiếu logwork. */
  const missedDay = async () => {
    const s = setup();
    await s.h.repos.logworkProjects.add('HR Portal');
    await s.punchDay(MON, FULL_DAY);
    await s.jumpTo(MON, '23:59');
    await s.jumpTo('2026-12-08', '09:00');
    return { s, missing: await s.request('NO_LOGWORK', null) };
  };

  test('bị từ chối: là kết quả của cả ngày, kèm ghi chú; mở lại thì không còn', async () => {
    const { s, missing } = await missedDay();
    expect(await s.decisions()).toEqual([]);
    await s.decide(missing, 'reject', 'Đã nhắc hai lần');
    expect(await s.decisions()).toEqual([{ result: 'NO_LOGWORK', shift: null, note: 'Đã nhắc hai lần' }]);
    await s.reopen(missing);
    expect(await s.decisions()).toEqual([]);
  });

  test('được chấp nhận, hoặc xong vì người đó thêm dòng logwork: không có gì', async () => {
    const accepted = await missedDay();
    await accepted.s.decide(accepted.missing, 'approve');
    expect(await accepted.s.decisions()).toEqual([]);

    const { s } = await missedDay();
    const line = { project: 'HR Portal', content: 'Sửa lỗi', links: '', detail: '' };
    await s.act(MEMBER, { verb: 'addLogwork', personnelId: 'TNM001', workDate: MON, ...line });
    expect((await s.request('NO_LOGWORK', null)).status).toBe('HAS_LOGWORK');
    expect(await s.decisions()).toEqual([]);
  });
});

test('nhiều việc trong một ngày: theo ca, ngày thiếu logwork ở cuối', async () => {
  const s = setup();
  await s.jumpTo(MON, '08:30');
  await s.decideAbsentShift(await s.request('ABSENT_SHIFT', 'MORNING'), 'Ro');
  await s.punchDay(MON, { inAfternoon: '13:50' });
  await s.act(MEMBER, { verb: 'lateReason', personnelId: 'TNM001', workDate: MON, shift: 'AFTERNOON', reason: 'Kẹt xe' });
  await s.punchDay(MON, { outAfternoon: '17:30' });
  await s.jumpTo(MON, '23:59');
  await s.decide(await s.request('NO_LOGWORK', null), 'reject');
  expect(await s.decisions()).toEqual([
    { result: 'ABSENT_UNEXCUSED', shift: 'MORNING', note: null },
    { result: 'GRACE_WAITING', shift: 'AFTERNOON', note: null },
    { result: 'NO_LOGWORK', shift: null, note: null },
  ]);
});

test('response không có tên Admin đã quyết, lý do mở lại hay ghi chú của lần từ chối cũ', async () => {
  const s = setup();
  const r = await s.graceRequest();
  await s.decide(r, 'reject', 'Ghi chú lần đầu');
  await s.reopen(r);
  await s.decide(r, 'reject', 'Ghi chú lần hai');
  const page = await (await s.get('/api/my-month/2026-12', MEMBER)).text();
  expect(page).toContain('Ghi chú lần hai');
  const admin = FIXTURE_EMPLOYEES.find((e) => e.email === ADMIN)!;
  for (const secret of ['Ghi chú lần đầu', 'Xem lại lần nữa', admin.fullName, admin.email, admin.personnelId]) {
    expect(page).not.toContain(secret);
  }
});

describe('ghi chú từ chối', () => {
  const grace = (result: string, note: string | null = null) => [{ result, shift: 'MORNING', note }];

  test('chỉ là ghi chú của lần từ chối đang có hiệu lực, nguyên văn', async () => {
    const s = setup();
    const r = await s.graceRequest();
    await s.decide(r, 'reject', '  Xe hỏng thì báo trước 8 giờ.\nLần sau nhớ nhé. ');
    expect(await s.decisions()).toEqual(grace('GRACE_REJECTED', 'Xe hỏng thì báo trước 8 giờ.\nLần sau nhớ nhé.'));

    await s.reopen(r);
    expect(await s.decisions()).toEqual(grace('GRACE_WAITING'));
    await s.decide(r, 'reject');
    expect(await s.decisions()).toEqual(grace('GRACE_REJECTED'));

    await s.reopen(r);
    await s.decide(r, 'reject', 'Lý do chưa rõ');
    expect(await s.decisions()).toEqual(grace('GRACE_REJECTED', 'Lý do chưa rõ'));
  });

  test('từ chối có ghi chú, mở lại rồi chấp nhận: không còn ghi chú', async () => {
    const s = setup();
    const r = await s.graceRequest();
    await s.decide(r, 'reject', 'Không chấp nhận lý do');
    await s.reopen(r);
    await s.decide(r, 'approve');
    expect(await s.decisions()).toEqual(grace('GRACE_APPROVED'));
  });
});
