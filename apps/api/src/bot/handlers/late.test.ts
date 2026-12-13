import { describe, expect, test } from 'vitest';
import { requestIdOf } from '../../shared/model/request.js';
import type { GraceCheckInput } from '../../shared/ports/attendance-rules.js';
import { addDays, parseLocalDate } from '../../shared/time.js';
import { D, makeTestDeps, messageOf, newRequest, recordsOn, seedRecord, vn, type TestDeps } from '../testing/fixtures.js';
import { expectView } from '../testing/views.js';
import { viewOfIntent } from '../views.js';
import { assessLate } from '../assess-late.js';
import { handleLateReason } from './late.js';

const at = (t: string) => vn('2026-12-07', t);
const GRACE_ID = requestIdOf('LATE_GRACE', D, 'TNM001', 'MORNING');

function prompt(t: TestDeps) {
  return assessLate(t.deps, { personnelId: 'TNM001', workDate: D, shift: 'MORNING', inAt: at('08:35') });
}

function late(t: TestDeps, minutes: number) {
  t.rules.lateMinutes = () => minutes;
}

const reasonAction = (reason: string | undefined) => ({
  verb: 'lateReason' as const,
  personnelId: 'TNM001',
  workDate: D,
  shift: 'MORNING' as const,
  reason: reason ?? '',
});

describe('assessLate', () => {
  test('đúng giờ: không hỏi gì', async () => {
    const t = makeTestDeps(at('08:10'));
    expect(await prompt(t)).toEqual({ kind: 'none' });
    expect(t.rules.callsOf('shiftLateMinutes')[0]).toMatchObject({ workDate: D, shift: 'MORNING', punchIn: at('08:35') });
  });

  test('assessLate: muộn còn ân hạn trả askReason', async () => {
    const t = makeTestDeps(at('08:35'));
    late(t, 20);
    expect(await prompt(t)).toEqual({ kind: 'askReason', lateMinutes: 20 });
  });

  test('assessLate: quá 30 phút trả ineligible TOO_LATE', async () => {
    const t = makeTestDeps(at('08:35'));
    late(t, 35);
    expect(await prompt(t)).toEqual({ kind: 'ineligible', lateMinutes: 35, why: 'TOO_LATE' });
  });

  test('assessLate: tuần đã dùng ân hạn trả ineligible WEEK_USED', async () => {
    const t = makeTestDeps(at('08:35'));
    late(t, 20);
    t.rules.graceEligible = () => false;
    expect(await prompt(t)).toEqual({ kind: 'ineligible', lateMinutes: 20, why: 'WEEK_USED' });
  });

  test('assessLate: hỏi domain với đơn của chính người đó trong ±6 ngày, không tạo đơn', async () => {
    const t = makeTestDeps(at('08:35'));
    late(t, 20);
    await t.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', workDate: addDays(D, -6), shift: 'MORNING' }));
    await t.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', workDate: addDays(D, -7), shift: 'MORNING' }));
    await t.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM002', workDate: D, shift: 'MORNING' }));

    expect(await prompt(t)).toEqual({ kind: 'askReason', lateMinutes: 20 });
    expect(await t.repos.requests.get(GRACE_ID)).toBeNull();
    expect(t.cards.sent).toEqual([]);

    const input = t.rules.callsOf('isGraceEligible')[0] as GraceCheckInput;
    expect(input).toMatchObject({ workDate: D, lateMinutes: 20, hasReason: true, excludeRequestId: null });
    const seen = input.weekRequests.map((r) => [r.personnelId, r.workDate, r.type]);
    expect(seen).toContainEqual(['TNM001', addDays(D, -6), 'LATE_GRACE']);
    expect(seen.every(([pid]) => pid === 'TNM001')).toBe(true);
    expect(seen).not.toContainEqual(['TNM001', addDays(D, -7), 'LATE_GRACE']);
  });

  test('đã có LATE_GRACE của ca: graceRequested, không hỏi domain về ân hạn', async () => {
    const t = makeTestDeps(at('08:35'));
    late(t, 20);
    await t.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', shift: 'MORNING' }));
    expect(await prompt(t)).toEqual({ kind: 'graceRequested', lateMinutes: 20 });
    expect(t.rules.callsOf('isGraceEligible')).toEqual([]);
  });
});

describe('handleLateReason', () => {
  async function checkedIn(now: string) {
    const t = makeTestDeps(at(now));
    late(t, 20);
    await seedRecord(t, 'TNM001', { inMorning: at('08:20'), sourceAudit: ['SELF'] });
    return t;
  }

  test('gửi lý do: tạo LATE_GRACE, gửi thẻ duyệt vào Nhóm Admin', async () => {
    const t = await checkedIn('08:25');
    const v = expectView(await handleLateReason(t.deps, t.employee('TNM001'), reasonAction('kẹt xe')), 'checkIn').view;
    expect(await t.repos.requests.get(GRACE_ID)).toMatchObject({
      reason: 'kẹt xe',
      approver: 'TNM020',
      shift: 'MORNING',
    });
    expect(t.cards.sent.map((s) => [s.target, s.intent.kind])).toEqual([
      [{ kind: 'adminChat' }, 'APPROVAL'],
    ]);
    expect(v.state).toEqual({
      kind: 'done',
      inAt: at('08:20'),
      late: { kind: 'graceRequested', lateMinutes: 20 },
      outAt: null,
      note: null,
      acceptsNote: false,
    });
  });

  test('lý do để trống: không tạo đơn', async () => {
    const t = await checkedIn('08:25');
    const v = expectView(await handleLateReason(t.deps, t.employee('TNM001'), reasonAction('   ')), 'checkIn').view;
    expect(await t.repos.requests.get(GRACE_ID)).toBeNull();
    expect(t.cards.sent).toEqual([]);
    expect(v.state).toMatchObject({ kind: 'done', late: { kind: 'reasonSkipped', lateMinutes: 20 } });
    const reload = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' }, at('08:25'));
    expect(expectView(reload, 'checkIn').view.state).toMatchObject({ kind: 'done', late: { kind: 'askReason', lateMinutes: 20 } });
  });

  test('gửi lý do sau 12:00: không tạo đơn, thẻ reasonSkipped không còn ô nhập, đúng thẻ trang Hôm nay đọc', async () => {
    const t = await checkedIn('12:00');
    const v = expectView(await handleLateReason(t.deps, t.employee('TNM001'), reasonAction('kẹt xe')), 'checkIn').view;
    expect(v.state).toMatchObject({ kind: 'done', inAt: at('08:20'), late: { kind: 'reasonSkipped', lateMinutes: 20 }, acceptsNote: false });
    expect(await t.repos.requests.get(GRACE_ID)).toBeNull();
    const read = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' }, at('12:00'));
    expect(v).toEqual(expectView(read, 'checkIn').view);
  });

  test('gửi ghi chú In muộn sau 12:00: không ghi ghi chú, thẻ không còn nhận ghi chú', async () => {
    const t = await checkedIn('12:00');
    late(t, 40);
    const v = expectView(await handleLateReason(t.deps, t.employee('TNM001'), reasonAction('xe hỏng')), 'checkIn').view;
    expect(v.state).toEqual({
      kind: 'done',
      inAt: at('08:20'),
      late: { kind: 'ineligible', lateMinutes: 40, why: 'TOO_LATE' },
      outAt: null,
      note: null,
      acceptsNote: false,
    });
  });

  test('chưa có In: báo check-in trước, không tạo đơn', async () => {
    const t = makeTestDeps(at('08:25'));
    late(t, 20);
    expect(messageOf(await handleLateReason(t.deps, t.employee('TNM001'), reasonAction('kẹt xe')))).toContain('check in first');
    expect(await recordsOn(t)).toEqual([]);
    expect(await t.repos.requests.listInRange(D, parseLocalDate('2026-12-07'))).toEqual([]);
  });
});
