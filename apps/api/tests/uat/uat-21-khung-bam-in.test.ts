/**
 * UAT #21. Issue #142 (spec #141): Khung bấm In mở trước giờ bắt đầu ca 15 phút (07:45 sáng, 13:15 chiều), vẫn đóng lúc hết ca.
 * Bấm In trong 15 phút đó chỉ là đúng giờ: mốc ghi giờ thật, muộn 0, không được cộng phút nào (ADR 0002).
 * Bấm trước giờ mở thì nhận thẻ `notOpen` kèm giờ mở HH:MM, không ghi gì.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { runClock, vnAt } from '../../src/jobs/testing/day.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import type { ShiftName } from '../../src/shared/model/attendance.js';
import { checkInOf, checkOutOf, d, SiteSim } from './support.js';

const DAY = '2026-12-07'; // Thứ 2

function setup(time: string) {
  const h = createHarness({ now: vnAt(DAY, time), goLiveDate: d(DAY) });
  return { h, sim: new SiteSim(h) };
}

/** Bấm thẻ `card` của ca `shift` từ trang Hôm nay đang mở, vào giờ hiện tại của clock. */
function pressCard(sim: SiteSim, personnelId: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName) {
  return sim.press(personnelId, 'punch', { personnelId, workDate: DAY, card, shift, choice: 'confirm' });
}

/** Như `pressCard` nhưng đặt clock về `time` (có thể kèm giây) trước. */
function pressAt(sim: SiteSim, personnelId: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName, time: string) {
  sim.h.clock.set(vnAt(DAY, time));
  return pressCard(sim, personnelId, card, shift);
}

const pressIn = (sim: SiteSim, personnelId: string, shift: ShiftName, time: string) => pressAt(sim, personnelId, 'CHECK_IN', shift, time);

describe('UAT #21: Khung bấm In mở trước giờ bắt đầu ca 15 phút', () => {
  it('In sáng lúc 07:44:59: không ghi gì, nhận thẻ notOpen mở lúc 07:45', async () => {
    const { h, sim } = setup('07:40');
    expect(checkInOf(await pressIn(sim, 'TNM001', 'MORNING', '07:44:59')).state).toEqual({ kind: 'notOpen', opensAt: vn(DAY, '07:45') });
    expect(await h.repos.attendance.listInRange(d(DAY), d(DAY))).toEqual([]);
  });

  it('In chiều lúc 13:14:59: không ghi gì, nhận thẻ notOpen mở lúc 13:15', async () => {
    const { h, sim } = setup('13:10');
    expect(checkInOf(await pressIn(sim, 'TNM001', 'AFTERNOON', '13:14:59')).state).toEqual({ kind: 'notOpen', opensAt: vn(DAY, '13:15') });
    expect(await h.repos.attendance.listInRange(d(DAY), d(DAY))).toEqual([]);
  });

  it('In sáng lúc 07:45: ghi In 07:45, muộn 0, thiếu hụt 0, không hỏi lý do muộn, không có log điều chỉnh, nguồn Tự bấm', async () => {
    const { h, sim } = setup('07:40');
    const after = checkInOf(await pressIn(sim, 'TNM001', 'MORNING', '07:45'));
    expect(after.state).toEqual({ kind: 'done', inAt: vn(DAY, '07:45'), late: { kind: 'none' }, outAt: null, note: null, acceptsNote: false });
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      inMorning: vn(DAY, '07:45'),
      lateMinutes: 0,
      shortfallMinutes: 0,
      sourceAudit: ['SELF'],
    });
    expect(await h.repos.logs.listInRange(d(DAY), d(DAY))).toEqual([]);
  });

  it('cả ngày In 07:50 (Out 12:00, In 13:30, Out 17:30) có công, trạng thái và thiếu hụt như cả ngày In 08:00; không cộng phút nào', async () => {
    const { h, sim } = setup('07:40');
    await h.jobs.bootstrap();
    const day = (pid: string, inMorning: string) => [
      { at: vn(DAY, inMorning), run: () => pressCard(sim, pid, 'CHECK_IN', 'MORNING') },
      { at: vn(DAY, '12:00'), run: () => pressCard(sim, pid, 'CHECK_OUT', 'MORNING') },
      { at: vn(DAY, '13:30'), run: () => pressCard(sim, pid, 'CHECK_IN', 'AFTERNOON') },
      { at: vn(DAY, '17:30'), run: () => pressCard(sim, pid, 'CHECK_OUT', 'AFTERNOON') },
    ];
    await runClock(h, vn('2026-12-08', '00:10'), [...day('TNM001', '07:50'), ...day('TNM002', '08:00')]);

    const outcome = async (pid: string) => {
      const r = (await sim.record(pid, DAY))!;
      return {
        shift1Status: r.shift1Status,
        shift2Status: r.shift2Status,
        dailyCode: r.dailyCode,
        lateMinutes: r.lateMinutes,
        earlyMinutes: r.earlyMinutes,
        shortfallMinutes: r.shortfallMinutes,
        isCompensated: r.isCompensated,
      };
    };
    const inBeforeStart = await outcome('TNM001');
    expect(inBeforeStart).toEqual(await outcome('TNM002'));
    expect(inBeforeStart).toMatchObject({ shift1Status: 'ON_TIME', shift2Status: 'ON_TIME', lateMinutes: 0, earlyMinutes: 0, shortfallMinutes: 0 });
    expect(await sim.record('TNM001', DAY)).toMatchObject({ inMorning: vn(DAY, '07:50') });
  });

  it('In chiều lúc 13:15 khi chưa Out sáng thì được ghi; Out sáng vẫn bấm được lúc 13:29, lúc 13:30 thì hết hạn như cũ', async () => {
    const { sim } = setup('07:55');
    await pressIn(sim, 'TNM001', 'MORNING', '08:00');
    await pressIn(sim, 'TNM002', 'MORNING', '08:00');

    expect(checkInOf(await pressIn(sim, 'TNM001', 'AFTERNOON', '13:15')).state).toMatchObject({ kind: 'done', inAt: vn(DAY, '13:15') });
    expect(await sim.record('TNM001', DAY)).toMatchObject({ inAfternoon: vn(DAY, '13:15'), outMorning: null });

    expect(checkOutOf(await pressAt(sim, 'TNM001', 'CHECK_OUT', 'MORNING', '13:29')).state).toEqual({ kind: 'done', outAt: vn(DAY, '13:29'), note: null });
    expect(await sim.record('TNM001', DAY)).toMatchObject({ outMorning: vn(DAY, '13:29'), inAfternoon: vn(DAY, '13:15') });

    expect(checkOutOf(await pressAt(sim, 'TNM002', 'CHECK_OUT', 'MORNING', '13:30')).state).toEqual({ kind: 'expired', outAt: null });
    expect(await sim.record('TNM002', DAY)).toMatchObject({ outMorning: null });
  });

  it('người In sáng lúc 07:50 không có ca vắng lúc 08:30; người chưa In vẫn có', async () => {
    const { h, sim } = setup('07:40');
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '09:00'), [{ at: vn(DAY, '07:50'), run: () => pressCard(sim, 'TNM001', 'CHECK_IN', 'MORNING') }]);
    const absent = h.recorder.sent.flatMap((s) =>
      s.intent.kind === 'ABSENT_SHIFT' && s.intent.shift === 'MORNING' ? [s.intent.personnelId] : [],
    );
    expect(absent).not.toContain('TNM001');
    expect(absent).toContain('TNM002');
  });
});
