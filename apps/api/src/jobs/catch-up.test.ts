// D5 (plan P2 mục 5): dừng process giữa khung giờ rồi khởi động lại; thẻ chưa gửi được gửi bù, thẻ đã gửi không
// gửi lại. "Process 2" là `h.restart()`: `createJobs` mới (`ran` rỗng) trên cùng repo và nhật ký thẻ.
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { cardKey, type CardIntent, type CardTarget } from '../shared/ports/card-sender.js';
import { parseLocalDate } from '../shared/time.js';
import { cardLabel, runClock, sentCards, vnAt, vnClock } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

const D = parseLocalDate('2026-12-08');
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];
const person = (personnelId: string): CardTarget => ({ kind: 'person', personnelId });
const checkInAm: CardIntent = { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' };

/** Mỗi cảnh báo đi tới mọi Admin và owner; đếm theo bản của owner để mỗi cảnh báo chỉ tính một lần. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL ? [s.intent.message] : [],
  );
const receivers = (h: Harness, label: string) =>
  sentCards(h).filter(([, , l]) => l === label).map(([, who]) => who);

/** Lượt gửi dở của process 1: đã ghi `SENDING` rồi chết trước khi gửi. */
async function diedWhileSending(h: Harness, personnelId: string) {
  await h.repos.botState.putCard({
    key: `CARD-${D}-CHECK_IN-MORNING-${personnelId}`,
    workDate: D,
    cardKind: 'CHECK_IN',
    status: 'SENDING',
    target: person(personnelId),
    intent: checkInAm,
    conversationId: null,
    activityId: null,
    error: null,
  });
}

describe('D5: gửi bù sau khi khởi động lại', () => {
  test('thẻ đã gửi trước khi chết không gửi lại', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '08:05'));
    h.clock.set(vn(D, '08:20'));
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '09:00'));
    expect(receivers(h, 'CHECK_IN MORNING')).toEqual(REQUIRED);
    expect(alerts(h)).toEqual([]);
  });

  test('chết giữa lượt gửi: người đã nhận không nhận lại, người còn Đang gửi được gửi lại ở bootstrap, người chưa tới lượt được gửi bù', async () => {
    const h = createHarness({ now: vn(D, '08:00'), goLiveDate: D });
    await h.cards.send(person('TNM001'), checkInAm);
    await h.cards.send(person('TNM002'), checkInAm);
    await diedWhileSending(h, 'TNM003');

    h.clock.set(vnAt(D, '08:00:40'));
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '08:10'));

    expect(sentCards(h).filter(([, , l]) => l === 'CHECK_IN MORNING')).toEqual([
      ['08:00:00', 'TNM001', 'CHECK_IN MORNING'],
      ['08:00:00', 'TNM002', 'CHECK_IN MORNING'],
      ...REQUIRED.slice(2).map((p): [string, string, string] => ['08:00:40', p, 'CHECK_IN MORNING']),
    ]);
  });

  test('Đang gửi còn mới khi process chạy tick (không qua bootstrap): chưa gửi lại; đủ 2 phút mới gửi lại', async () => {
    const h = createHarness({ now: vnAt(D, '08:00:01'), goLiveDate: D });
    await diedWhileSending(h, 'TNM003');
    await runClock(h, vn(D, '08:05'));
    const at = sentCards(h).filter(([, who]) => who === 'TNM003').map(([t]) => t);
    expect(at).toEqual(['08:02:01']);
    expect(receivers(h, 'CHECK_IN MORNING').sort()).toEqual(REQUIRED);
  });

  test('chết cả khung Check-in sáng (07:40–12:10, khung bấm In mở 07:45): Admin nhận 1 cảnh báo đã lỡ, thẻ Check-out sáng gửi bù; khởi động lại lần nữa không báo lặp', async () => {
    const h = createHarness({ now: vn(D, '12:10'), goLiveDate: D });
    await h.jobs.bootstrap();
    expect(receivers(h, 'CHECK_IN MORNING')).toEqual([]);
    expect(sentCards(h).filter(([, , l]) => l === 'CHECK_OUT MORNING').map(([t]) => t)).toEqual(REQUIRED.map(() => '12:10:00'));
    expect(alerts(h)).toHaveLength(1);
    expect(alerts(h)[0]).toContain('morning check-in cards');
    expect(alerts(h)[0]).toContain(REQUIRED.join(', '));

    h.clock.set(vn(D, '12:20'));
    h.restart();
    await h.jobs.bootstrap();
    expect(alerts(h)).toHaveLength(1);
  });

  test('slot CHECK_OUT_PM gửi thẻ Check-out chiều', async () => {
    const h = createHarness({ now: vn(D, '17:25'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '17:40'));
    expect(receivers(h, 'CHECK_OUT AFTERNOON')).toEqual(REQUIRED);
  });

  test('khởi động lại lúc 20:00: thông báo báo cáo 18:00 của Admin, owner, Head và CEO vẫn gửi bù; thẻ Check-out chiều vẫn gửi bù', async () => {
    const h = createHarness({ now: vn(D, '20:00'), goLiveDate: D });
    await h.jobs.bootstrap();
    const at = (label: string) => [...new Set(sentCards(h).filter(([, , l]) => l === label).map(([t]) => t))];
    expect(at('REPORT DAILY Admin')).toEqual(['20:00:00']);
    expect(receivers(h, 'REPORT DAILY Admin').sort()).toEqual(['TNM020', 'TNM021', 'TNM030', HARNESS_OWNER_EMAIL].sort());
    expect(at('REPORT DAILY Head')).toEqual(['20:00:00']);
    expect(receivers(h, 'REPORT DAILY Head').sort()).toEqual(['TNM010', 'TNM011', 'TNM012']);
    expect(at('REPORT DAILY CEO')).toEqual([]);
    expect(at('CHECK_OUT AFTERNOON')).toEqual(['20:00:00']);
    expect(alerts(h)).toHaveLength(1);
    expect(alerts(h)[0]).not.toContain('báo cáo');
  });

  test('chết từ chiều tới sáng hôm sau: việc 23:59 chạy bù, ca thiếu mốc thành Ro, không gửi thẻ giải trình nào', async () => {
    const h = createHarness({ now: vn('2026-12-09', '07:00'), goLiveDate: D });
    await h.jobs.bootstrap();
    expect(sentCards(h).filter(([, , l]) => l.startsWith('EXPLANATION'))).toEqual([]);
    const records = await h.repos.attendance.listInRange(D, D);
    expect(records.map((r) => r.personnelId).sort()).toEqual(REQUIRED);
    for (const r of records) expect([r.shift1Status, r.shift2Status]).toEqual(['Ro', 'Ro']);
  });

  test('chết từ 14:00 hôm trước tới 07:50 hôm sau: một cảnh báo liệt kê các khung đã lỡ của hôm trước, không gửi bù; khởi động lại lần nữa không báo lại', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '14:00'));
    const before = h.recorder.sent.length;

    h.clock.set(vn('2026-12-09', '07:50'));
    h.restart();
    await h.jobs.bootstrap();
    expect(alerts(h)).toHaveLength(1);
    const alert = alerts(h)[0]!;
    for (const slot of ['CHECK_OUT_PM:2026-12-08', 'CHAIN_1800:2026-12-08']) {
      expect(alert).toContain(slot);
    }
    for (const slot of ['CHECK_IN_AM', 'CHECK_OUT_AM', 'CHECK_IN_PM', 'END_OF_DAY']) expect(alert).not.toContain(slot);
    // Khung đã đóng: không gửi bù thẻ Check-out chiều hay báo cáo của hôm trước.
    const late = h.recorder.sent.slice(before).filter((s) => s.intent.kind === 'CHECK_OUT' || s.intent.kind === 'REPORT');
    expect(late).toEqual([]);

    h.clock.set(vn('2026-12-09', '07:55'));
    h.restart();
    await h.jobs.bootstrap();
    expect(alerts(h)).toHaveLength(1);
  });

  test('thông báo REPORT của owner còn Đang gửi được gửi lại ở bootstrap, mỗi người nhận đúng một lần', async () => {
    const h = createHarness({ now: vn(D, '18:05'), goLiveDate: D });
    const target = { kind: 'email', email: HARNESS_OWNER_EMAIL } as const;
    const intent: CardIntent = { kind: 'REPORT', workDate: D, period: 'DAILY', audience: { role: 'Admin' } };
    await h.repos.botState.putCard({
      key: cardKey(target, intent),
      workDate: D,
      cardKind: 'REPORT',
      status: 'SENDING',
      target,
      intent,
      conversationId: null,
      activityId: null,
      error: null,
    });
    await h.jobs.bootstrap();

    const resent = h.recorder.sent.filter((s) => s.intent.kind === 'REPORT');
    expect(resent.map((s) => s.target)).toEqual([
      person('TNM020'),
      person('TNM021'),
      person('TNM030'),
      target,
      person('TNM010'),
      person('TNM011'),
      person('TNM012'),
    ]);
    expect((await h.repos.botState.getCard(cardKey(target, intent)))?.status).toBe('SENT');
  });

  test('cảnh báo đã lỡ gửi tới mọi Admin, CEO và owner', async () => {
    const h = createHarness({ now: vn(D, '12:10'), goLiveDate: D });
    await h.jobs.bootstrap();
    const targets = h.recorder.sent.flatMap((s) => (s.intent.kind === 'ADMIN_ALERT' ? [s.target] : []));
    expect(targets).toEqual([person('TNM020'), person('TNM021'), person('TNM030'), { kind: 'email', email: HARNESS_OWNER_EMAIL }]);
  });
});

describe('D5 trên Ngày làm thay Thứ 7 12/12: khởi động lại vẫn chạy bù việc của ngày đó (ADR 0015)', () => {
  const SAT = parseLocalDate('2026-12-12');
  /** Process khởi động lúc `now` (không chạy trước đó); `swap`: Thứ 7 12/12 là Ngày làm thay. */
  async function bootAt(now: Date, swap: boolean) {
    const h = createHarness({ now, goLiveDate: D });
    if (swap) h.repos.swapWorkdays.seed([{ date: SAT, name: 'Làm bù' }]);
    await h.jobs.bootstrap();
    return h;
  }
  /** Giờ gửi (giờ VN) các thẻ loại `label` của Thứ 7. */
  const satAt = (h: Harness, label: string) => [
    ...new Set(h.recorder.sent.filter((s) => s.intent.workDate === SAT && cardLabel(s.intent) === label).map((s) => vnClock(s.at))),
  ];

  test('khởi động lại lúc 20:00 Thứ 7: báo cáo ngày, báo cáo tuần và thẻ Check-out chiều gửi bù', async () => {
    const h = await bootAt(vn(SAT, '20:00'), true);
    for (const label of ['REPORT DAILY Admin', 'REPORT WEEKLY Admin', 'CHECK_OUT AFTERNOON']) expect(satAt(h, label)).toEqual(['20:00:00']);
    expect(receivers(h, 'CHECK_OUT AFTERNOON')).toEqual(REQUIRED);
  });

  test('Thứ 7 thường, khởi động lại lúc 20:00: không gửi gì ngoài cảnh báo các khung đã lỡ của Thứ 6', async () => {
    const h = await bootAt(vn(SAT, '20:00'), false);
    expect(h.recorder.sent.filter((s) => s.intent.kind !== 'ADMIN_ALERT')).toEqual([]);
  });

  test('chết từ chiều Thứ 7 tới sáng Chủ nhật: việc 23:59 chạy bù, ca thiếu mốc của Thứ 7 thành Ro', async () => {
    const h = await bootAt(vn('2026-12-13', '07:00'), true);
    const records = await h.repos.attendance.listInRange(SAT, SAT);
    expect(records.map((r) => r.personnelId).sort()).toEqual(REQUIRED);
    for (const r of records) expect([r.shift1Status, r.shift2Status]).toEqual(['Ro', 'Ro']);
  });

  test('Thứ 7 thường, khởi động lại sáng Chủ nhật: không có bản ghi nào của Thứ 7', async () => {
    const h = await bootAt(vn('2026-12-13', '07:00'), false);
    expect(await h.repos.attendance.listInRange(SAT, SAT)).toEqual([]);
  });
});
