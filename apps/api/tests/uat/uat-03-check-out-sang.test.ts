/**
 * UAT #3. Spec gốc mục III: "Đúng 12:00 gửi thẻ Check-out sáng → Bấm xác nhận → Ghi nhận giờ Out sáng trên SharePoint
 * (0.5 công)."
 * Design: mục 8 (trang Check-out sáng 12:00, bấm được 12:00–13:30; quên bấm thì ca sáng thành Ro, không tự điền Out sáng
 * (ADR 0001); bấm ngoài khung thì trang báo hết hạn), mục 7 (ca có đủ In,
 * Out là ca hợp lệ, 0.5 công; ca còn lại đang mở thì DailyCode ghi 0.5X), mục 6 (log điều chỉnh). Plan P2 Q10 (thông báo
 * Check-out gửi cho mọi người nhận ca đó, kể cả người chưa check-in).
 * Khác spec: thông báo gửi sau giờ hết ca 5 phút (12:05, `CHECK_OUT_REMINDER_DELAY_MINUTES`); khung bấm vẫn mở từ 12:00.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { runClock, vnAt } from '../../src/jobs/testing/day.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, d, SiteSim } from './support.js';

const DAY = '2026-12-07';
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];

async function morning() {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: d(DAY) });
  const sim = new SiteSim(h);
  await h.jobs.bootstrap();
  await runClock(h, vn(DAY, '08:10'), [{ at: vn(DAY, '08:02'), run: () => sim.pressSent('TNM001', 'CHECK_IN', 'MORNING') }]);
  return { h, sim };
}

describe('UAT #3: 12:00 trang Check-out sáng, bấm ghi Out sáng', () => {
  it('đúng 12:05:00 mọi người phải chấm công nhận thông báo Check-out sáng (kể cả người chưa check-in), trước đó thì chưa', async () => {
    const { h } = await morning();
    const outs = () => h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_OUT' && s.intent.shift === 'MORNING');
    await runClock(h, vnAt(DAY, '12:04:30'));
    expect(outs()).toEqual([]);
    await runClock(h, vnAt(DAY, '12:05:30'));
    expect(outs().map((s) => (s.target.kind === 'person' ? s.target.personnelId : '')).sort()).toEqual(REQUIRED);
    expect(outs().every((s) => s.at.getTime() === vn(DAY, '12:05').getTime())).toBe(true);
  });

  it('bấm xác nhận lúc 12:06: ghi Out sáng 12:06, ca sáng Đúng giờ, ngày tạm 0.5X; màn hiện đã check-out', async () => {
    const { h, sim } = await morning();
    await runClock(h, vn(DAY, '12:10'), [{ at: vn(DAY, '12:06'), run: () => sim.pressSent('TNM001', 'CHECK_OUT', 'MORNING') }]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      inMorning: vn(DAY, '08:02'),
      outMorning: vn(DAY, '12:06'),
      shift1Status: 'ON_TIME',
      shift2Status: null,
      dailyCode: '0.5X',
    });
    const view = await sim.sentView('TNM001', (i) => i.kind === 'CHECK_OUT' && i.shift === 'MORNING');
    expect(checkOutOf(view).state).toEqual({ kind: 'done', outAt: vn(DAY, '12:06'), note: null });
  });

  it('bấm lúc 13:30 (khung 12:00–13:30 đã đóng): màn Đã hết hạn, không ghi Out sáng', async () => {
    const { h, sim } = await morning();
    await runClock(h, vn(DAY, '13:29'));
    const shown = await sim.sentView('TNM001', (i) => i.kind === 'CHECK_OUT' && i.shift === 'MORNING');
    sim.at(DAY, '13:30');
    const after = checkOutOf(await sim.pressPunch('TNM001', shown));
    expect(after.state).toEqual({ kind: 'expired', outAt: null });
    expect((await sim.record('TNM001', DAY))?.outMorning).toBeNull();
  });

  it('quên Check-out sáng nhưng tự Check-in chiều 13:35: không tự điền Out sáng, ca sáng Ro, không log (ADR 0001)', async () => {
    const { h, sim } = await morning();
    await runClock(h, vn(DAY, '13:40'), [{ at: vn(DAY, '13:35'), run: () => sim.pressSent('TNM001', 'CHECK_IN', 'AFTERNOON') }]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      outMorning: null,
      inAfternoon: vn(DAY, '13:35'),
      shift1Status: 'Ro',
      flags: [],
    });
    expect(await h.repos.logs.listInRange(d(DAY), d(DAY))).toEqual([]);
  });
});
