// D4 (plan P2 mục 5): gửi thẻ lỗi thì Admin được báo. Kèm luật nhật ký Q5; thẻ `FAILED` không gửi lại.
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import type { CardLogEntry } from '../shared/model/bot-state.js';
import type { CardIntent, CardTarget } from '../shared/ports/card-sender.js';
import { parseLocalDate } from '../shared/time.js';
import { shouldSend } from './send.js';
import { runClock, sentCards, vnAt } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

const D = parseLocalDate('2026-12-08');
const OWNER = { kind: 'email', email: HARNESS_OWNER_EMAIL } as const;
const person = (personnelId: string): CardTarget => ({ kind: 'person', personnelId });

/** Mỗi cảnh báo đi tới mọi Admin và owner; đếm theo bản của owner để mỗi cảnh báo chỉ tính một lần. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL ? [s.intent.message] : [],
  );
/** Người nhận của mọi bản của cảnh báo đầu tiên. */
const alertTargets = (h: Harness) => h.recorder.sent.flatMap((s) => (s.intent.kind === 'ADMIN_ALERT' ? [s.target] : []));
const cardsOf = (h: Harness, p: string) => sentCards(h).filter(([, who]) => who === p).map(([t, , label]) => `${t} ${label}`);

async function morning(h: Harness, until = '08:01') {
  await h.jobs.bootstrap();
  await runClock(h, vn(D, until));
}

describe('D4: gửi thẻ lỗi thì Admin được báo', () => {
  test('một người lỗi: người khác vẫn nhận thẻ, nhật ký ghi Lỗi, Admin và CEO nhận 1 cảnh báo nêu người đó', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    h.faults.failFor(person('TNM003'), 'không gửi được');
    await morning(h);

    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN')).toHaveLength(7);
    const log = await h.repos.botState.listCards(D);
    expect(log.find((e) => e.target.kind === 'person' && e.target.personnelId === 'TNM003')?.status).toBe('FAILED');
    expect(alerts(h)).toHaveLength(1);
    expect(alerts(h)[0]).toContain('TNM003: CHECK_IN');
    expect(alerts(h)[0]).toContain('Failed to send');
    expect(alertTargets(h)).toEqual([person('TNM020'), person('TNM021'), person('TNM030'), OWNER]);
  });

  test('nhiều người lỗi trong một lượt: một cảnh báo gộp (Q8)', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    for (const p of ['TNM001', 'TNM003', 'TNM010']) h.faults.failFor(person(p));
    await morning(h);

    expect(alerts(h)).toHaveLength(1);
    expect(alerts(h)[0]).toMatch(/Failed to send 3 cards/);
    for (const p of ['TNM001', 'TNM003', 'TNM010']) expect(alerts(h)[0]).toContain(`${p}: CHECK_IN`);
  });

  test('lượt sau có lỗi mới thì có cảnh báo mới (khóa cảnh báo có băm danh sách lỗi)', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    h.faults.failFor(person('TNM003'));
    await morning(h, '12:01');
    expect(alerts(h)).toHaveLength(2);
    expect(alerts(h)[1]).toContain('TNM003: CHECK_OUT');
  });

  test('gửi cảnh báo tới owner cũng lỗi: chỉ ghi log, Admin và CEO còn lại vẫn nhận, slot vẫn xong, không thử lại', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    h.faults.failFor(person('TNM003'));
    h.faults.failFor(OWNER, 'owner lỗi');
    await morning(h, '08:10');

    expect(alerts(h)).toEqual([]);
    expect(alertTargets(h)).toEqual([person('TNM020'), person('TNM021'), person('TNM030')]);
    expect(h.logger.lines.filter((l) => l.startsWith('ERROR Không gửi được ADMIN_ALERT'))).toHaveLength(1);
    expect(h.logger.lines.some((l) => l.includes('Slot lỗi'))).toBe(false);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN')).toHaveLength(7);
  });

  test('khởi động lại: không báo lặp cùng một lỗi, không gửi lại thẻ Lỗi dù người đó đã nhận được lại', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    h.faults.failFor(person('TNM003'));
    await morning(h);
    h.faults.heal(person('TNM003'));

    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '08:30'));
    expect(alerts(h)).toHaveLength(1);
    expect(cardsOf(h, 'TNM003')).toEqual([]);
  });
});

describe('shouldSend (Q5)', () => {
  const now = vn(D, '08:00');
  const intent: CardIntent = { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' };
  const entry = (status: CardLogEntry['status'], updatedAt: Date, target = person('TNM001')): CardLogEntry => ({
    key: 'k',
    workDate: D,
    cardKind: 'CHECK_IN',
    status,
    target,
    intent,
    conversationId: null,
    activityId: null,
    error: null,
    updatedAt,
  });
  const tick = { mode: 'tick' as const, now };
  const boot = { mode: 'bootstrap' as const, now };

  test.each([
    ['chưa có nhật ký: gửi', undefined, tick, true],
    ['Đã gửi: bỏ qua', entry('SENT', vn(D, '07:00')), boot, false],
    ['Đang gửi mới (< 2 phút) trong tick: chưa gửi lại', entry('SENDING', vnAt(D, '07:58:30')), tick, false],
    ['Đang gửi mới lúc bootstrap: gửi lại', entry('SENDING', vnAt(D, '07:59:30')), boot, true],
    ['Đang gửi đã 2 phút trong tick: gửi lại', entry('SENDING', vn(D, '07:58')), tick, true],
  ] as const)('%s', (_, e, run, expected) => {
    expect(shouldSend(e, run)).toBe(expected);
  });

  test('Lỗi: không bao giờ gửi lại, cả tick lẫn bootstrap, cả khi lỗi đã cũ', () => {
    expect(shouldSend(entry('FAILED', vn(D, '07:00')), tick)).toBe(false);
    expect(shouldSend(entry('FAILED', vn(D, '07:00')), boot)).toBe(false);
    expect(shouldSend(entry('FAILED', vn(D, '07:59')), tick)).toBe(false);
    expect(shouldSend(entry('FAILED', vn(D, '07:00'), OWNER), boot)).toBe(false);
  });
});

test('Đang gửi mới do lượt gửi khác để lại: slot hoãn thẻ đó, gửi lại khi đã quá 2 phút, không trùng', async () => {
  const h = createHarness({ now: vnAt(D, '07:59:50'), goLiveDate: D });
  const target = person('TNM001');
  const intent: CardIntent = { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' };
  await h.repos.botState.putCard({
    key: `CARD-${D}-CHECK_IN-MORNING-TNM001`,
    workDate: D,
    cardKind: 'CHECK_IN',
    status: 'SENDING',
    target,
    intent,
    conversationId: null,
    activityId: null,
    error: null,
  });
  // Tick theo nhịp 30 giây từ 07:59:50: 08:00:20 gửi cho người khác, 08:01:50 đủ 2 phút thì gửi TNM001.
  await runClock(h, vn(D, '08:05'));

  expect(cardsOf(h, 'TNM001')).toEqual(['08:01:50 CHECK_IN MORNING']);
  expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN')).toHaveLength(8);
});
