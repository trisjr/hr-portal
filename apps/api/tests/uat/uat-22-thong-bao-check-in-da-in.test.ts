/**
 * UAT #22. Issue #143 (spec #141): thông báo Check-in vẫn gửi lúc bắt đầu ca (08:00 sáng, 13:30 chiều) nhưng bỏ qua người
 * đã có mốc In của ca đó, ví dụ người bấm In lúc 07:50 trong Khung bấm. Lượt gửi bù sau khi khởi động lại cũng bỏ qua họ.
 * Thông báo Check-out gửi sau giờ hết ca 5 phút (12:05, 17:35), bỏ qua người đã có mốc Out của ca, vẫn gồm người chưa In.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { runClock, vnAt } from '../../src/jobs/testing/day.js';
import { createHarness, type Harness } from '../../src/jobs/testing/harness.js';
import type { ShiftName } from '../../src/shared/model/attendance.js';
import { d, SiteSim } from './support.js';

const DAY = '2026-12-07'; // Thứ 2
/** Người phải chấm công của fixture; CEO TNM030 không phải. */
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];

async function setup(time: string) {
  const h = createHarness({ now: vn(DAY, time), goLiveDate: d(DAY) });
  await h.jobs.bootstrap();
  return { h, sim: new SiteSim(h) };
}

/** Bấm mốc của thẻ `card` ca `shift` từ trang Hôm nay vào giờ `time` của clock (dùng trong `runClock`). */
const pressCard = (card: 'CHECK_IN' | 'CHECK_OUT') => (sim: SiteSim, personnelId: string, shift: ShiftName, time: string) => ({
  at: vn(DAY, time),
  run: () => sim.press(personnelId, 'punch', { personnelId, workDate: DAY, card, shift, choice: 'confirm' }),
});
const pressIn = pressCard('CHECK_IN');
const pressOut = pressCard('CHECK_OUT');

/** Người nhận thông báo `kind` ca `shift`, theo thứ tự gửi. */
const receivers = (h: Harness, kind: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === kind && s.intent.shift === shift && s.target.kind === 'person' ? [s.target.personnelId] : [],
  );

describe('UAT #22: thông báo Check-in bỏ qua người đã có mốc In của ca', () => {
  it('08:00: người In lúc 07:50 không nhận thông báo Check-in sáng; mọi người phải chấm công khác nhận đúng 1 thông báo', async () => {
    const { h, sim } = await setup('07:40');
    await runClock(h, vnAt(DAY, '08:00:30'), [pressIn(sim, 'TNM001', 'MORNING', '07:50')]);
    expect(receivers(h, 'CHECK_IN', 'MORNING').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM001'));
  });

  it('08:00: không ai In trước 08:00 thì người nhận thông báo Check-in sáng vẫn đủ mọi người phải chấm công', async () => {
    const { h } = await setup('07:40');
    await runClock(h, vnAt(DAY, '08:00:30'));
    expect(receivers(h, 'CHECK_IN', 'MORNING').sort()).toEqual(REQUIRED);
  });

  it('13:30: người In chiều lúc 13:20 không nhận thông báo Check-in chiều; mọi người phải chấm công khác nhận đúng 1 thông báo', async () => {
    const { h, sim } = await setup('13:10');
    await runClock(h, vnAt(DAY, '13:30:30'), [pressIn(sim, 'TNM002', 'AFTERNOON', '13:20')]);
    expect(receivers(h, 'CHECK_IN', 'AFTERNOON').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM002'));
  });

  it('chết từ 07:55 tới 08:20 nên lỡ 08:00: lượt gửi bù sau khởi động lại vẫn bỏ qua người In lúc 07:50', async () => {
    const { h, sim } = await setup('07:40');
    await runClock(h, vn(DAY, '07:55'), [pressIn(sim, 'TNM001', 'MORNING', '07:50')]);
    expect(receivers(h, 'CHECK_IN', 'MORNING')).toEqual([]);

    h.clock.set(vn(DAY, '08:20'));
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '08:25'));
    expect(receivers(h, 'CHECK_IN', 'MORNING').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM001'));
  });

  it('12:05: người nhận thông báo Check-out sáng gồm cả người In lúc 07:50 và người chưa In', async () => {
    const { h, sim } = await setup('07:40');
    await runClock(h, vnAt(DAY, '12:05:30'), [pressIn(sim, 'TNM001', 'MORNING', '07:50')]);
    expect(receivers(h, 'CHECK_OUT', 'MORNING').sort()).toEqual(REQUIRED);
  });
});

describe('Thông báo Check-out bỏ qua người đã có mốc Out của ca', () => {
  it('12:05: người Out lúc 12:03 không nhận thông báo Check-out sáng; mọi người phải chấm công khác nhận đúng 1 thông báo', async () => {
    const { h, sim } = await setup('11:50');
    await runClock(h, vnAt(DAY, '12:05:30'), [pressOut(sim, 'TNM001', 'MORNING', '12:03')]);
    expect(receivers(h, 'CHECK_OUT', 'MORNING').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM001'));
  });

  it('17:35: người Out chiều lúc 17:31 không nhận; người chỉ có Out sáng vẫn nhận thông báo Check-out chiều', async () => {
    const { h, sim } = await setup('11:50');
    h.clock.set(vn(DAY, '12:03'));
    await pressOut(sim, 'TNM002', 'MORNING', '12:03').run();
    h.clock.set(vn(DAY, '17:29'));
    await runClock(h, vnAt(DAY, '17:35:30'), [pressOut(sim, 'TNM001', 'AFTERNOON', '17:31')]);
    expect(receivers(h, 'CHECK_OUT', 'AFTERNOON').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM001'));
  });

  it('chết từ 12:04 tới 12:20 nên lỡ 12:05: lượt gửi bù sau khởi động lại vẫn bỏ qua người Out lúc 12:03', async () => {
    const { h, sim } = await setup('11:50');
    await runClock(h, vn(DAY, '12:04'), [pressOut(sim, 'TNM001', 'MORNING', '12:03')]);
    expect(receivers(h, 'CHECK_OUT', 'MORNING')).toEqual([]);

    h.clock.set(vn(DAY, '12:20'));
    h.restart();
    await h.jobs.bootstrap();
    expect(receivers(h, 'CHECK_OUT', 'MORNING').sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM001'));
  });
});
