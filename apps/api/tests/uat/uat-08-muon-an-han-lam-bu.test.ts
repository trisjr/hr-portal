/**
 * UAT #8. Spec gốc mục III: "Check-in muộn <30p (có lý do, ân hạn 1 lần/tuần, Admin duyệt) → Tính đủ 1.0 công (X) nếu
 * làm bù đủ 8 tiếng; cờ IsCompensated = Yes."
 * Design: mục 7 (ân hạn: muộn dưới 30 phút, lần đầu trong tuần Thứ 2–CN, có lý do, Admin duyệt; làm bù đo bằng phút làm
 * sau giờ kết thúc ca cuối, chỉ bù phần muộn được ân hạn; đơn chờ duyệt tạm tính như không ân hạn, duyệt lúc nào cũng tính
 * lại), mục 8 (trang hỏi lý do sau khi đã ghi In), mục 9 (LATE_GRACE do Admin duyệt; Admin = Admin Active có PersonnelID nhỏ
 * nhất).
 * Spec khác design: "làm bù đủ 8 tiếng" đổi thành "làm bù đủ số phút muộn sau ca cuối" (design 13 #15, roadmap: "làm bù đủ
 * 20 phút sau ca cuối"); ân hạn mang nghĩa "được làm bù" (design 13 #8); đơn đi muộn do Admin duyệt, không phải Head
 * (design 13 #9). Kết quả của UAT #8 không đổi: X và IsCompensated = Yes.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { requestIdOf } from '../../src/shared/model/request.js';
import { checkInOf, d, SiteSim } from './support.js';
import { expectView } from '../../src/bot/testing/views.js';

const MON = '2026-12-07';
const TUE = '2026-12-08';
const GRACE = requestIdOf('LATE_GRACE', d(MON), 'TNM001', 'MORNING');

/** TNM001 vào 08:20 (muộn 20 phút), gửi lý do, rồi Out sáng 12:00 và In chiều `inAfternoon`. */
async function lateWithReason(inAfternoon = '13:30') {
  const h = createHarness({ now: vn(MON, '07:55') });
  const sim = new SiteSim(h);
  const lateCard = await sim.punch('TNM001', MON, 'CHECK_IN', 'MORNING', '08:20');
  sim.at(MON, '08:21');
  const afterReason = await sim.pressLateReason('TNM001', lateCard, 'Kẹt xe trên cầu Sài Gòn');
  await sim.punch('TNM001', MON, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch('TNM001', MON, 'CHECK_IN', 'AFTERNOON', inAfternoon);
  return { h, sim, lateCard, afterReason };
}

async function adminApproves(sim: SiteSim, time: string) {
  sim.at(MON, time);
  await sim.approvalViewFor('TNM020', GRACE);
  return sim.pressDecision('TNM020', GRACE, 'approve');
}

describe('UAT #8: muộn dưới 30 phút, có lý do, Admin duyệt ân hạn, làm bù đủ', () => {
  it('In 08:20: màn ghi In trước rồi hỏi lý do; gửi lý do tạo đơn LATE_GRACE chờ Admin TNM020 và gửi thông báo duyệt cho Admin', async () => {
    const { h, sim, lateCard, afterReason } = await lateWithReason();
    expect(checkInOf(lateCard).state).toMatchObject({ kind: 'done', late: { kind: 'askReason', lateMinutes: 20 } });
    expect((await sim.record('TNM001', MON))?.inMorning).toEqual(vn(MON, '08:20'));
    expect(checkInOf(afterReason).state).toMatchObject({ kind: 'done', late: { kind: 'graceRequested', lateMinutes: 20 } });

    expect(await h.repos.requests.get(GRACE)).toMatchObject({
      type: 'LATE_GRACE',
      shift: 'MORNING',
      status: 'Chờ duyệt',
      approver: 'TNM020',
      reason: 'Kẹt xe trên cầu Sài Gòn',
    });
    const approvals = h.recorder.sent.filter((s) => s.intent.kind === 'APPROVAL');
    expect(approvals.map((s) => s.target)).toEqual([{ kind: 'adminChat' }]);
  });

  it('Admin duyệt lúc 14:00, Out chiều 17:50 (làm bù 20 phút sau 17:30): X, muộn 20, thiếu hụt 0, IsCompensated = Yes', async () => {
    const { h, sim } = await lateWithReason();
    const decided = await adminApproves(sim, '14:00');
    expect(expectView(decided, 'approval').view.state).toEqual({
      kind: 'decided',
      status: 'Đã duyệt',
      decidedByName: 'Hoàng Admin 1',
      decidedAt: vn(MON, '14:00'),
      retry: false,
      canReopen: true,
    });

    await sim.punch('TNM001', MON, 'CHECK_OUT', 'AFTERNOON', '17:50');
    expect(await sim.record('TNM001', MON)).toMatchObject({
      shift1Status: 'Muộn',
      shift2Status: 'Đúng giờ',
      dailyCode: 'X',
      lateMinutes: 20,
      shortfallMinutes: 0,
      isCompensated: true,
    });
    expect(await h.repos.requests.get(GRACE)).toMatchObject({ status: 'Đã duyệt', decidedBy: 'TNM020' });
  });

  it('Admin duyệt sau khi đã check-out (20:00): trước duyệt thiếu hụt 20, sau duyệt tính lại thành 0 và IsCompensated = Yes', async () => {
    const { sim } = await lateWithReason();
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'AFTERNOON', '17:50');
    expect(await sim.record('TNM001', MON)).toMatchObject({ shortfallMinutes: 20, isCompensated: false, dailyCode: 'X' });

    await adminApproves(sim, '20:00');
    expect(await sim.record('TNM001', MON)).toMatchObject({ shortfallMinutes: 0, isCompensated: true, dailyCode: 'X' });
  });

  it('làm bù thiếu (Out 17:40, bù 10/20 phút): phần còn thiếu 10 phút vào lũy kế, IsCompensated = No, công vẫn X', async () => {
    const { sim } = await lateWithReason();
    await adminApproves(sim, '14:00');
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'AFTERNOON', '17:40');
    expect(await sim.record('TNM001', MON)).toMatchObject({ shortfallMinutes: 10, isCompensated: false, dailyCode: 'X' });
  });

  it('ví dụ design mục 7: sáng muộn 20 có ân hạn, chiều In 13:46 (muộn 16, không ân hạn vì tuần đã dùng), Out 17:50: lũy kế 16', async () => {
    const h = createHarness({ now: vn(MON, '07:55') });
    const sim = new SiteSim(h);
    const lateCard = await sim.punch('TNM001', MON, 'CHECK_IN', 'MORNING', '08:20');
    sim.at(MON, '08:21');
    await sim.pressLateReason('TNM001', lateCard, 'Kẹt xe');
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'MORNING', '12:00');
    const pm = await sim.punch('TNM001', MON, 'CHECK_IN', 'AFTERNOON', '13:46');
    expect(checkInOf(pm).state).toMatchObject({ kind: 'done', late: { kind: 'ineligible', lateMinutes: 16, why: 'WEEK_USED' } });
    await adminApproves(sim, '14:00');
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'AFTERNOON', '17:50');
    expect(await sim.record('TNM001', MON)).toMatchObject({ lateMinutes: 36, shortfallMinutes: 16, dailyCode: 'X' });
  });

  it('ân hạn 1 lần/tuần: Thứ 3 vào 08:18 không còn ô lý do, màn nói đã dùng ân hạn, cả 18 phút vào lũy kế', async () => {
    const { sim } = await lateWithReason();
    await adminApproves(sim, '14:00');
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'AFTERNOON', '17:50');

    const tue = await sim.punch('TNM001', TUE, 'CHECK_IN', 'MORNING', '08:18');
    expect(checkInOf(tue).state).toMatchObject({
      kind: 'done',
      inAt: vn(TUE, '08:18'),
      late: { kind: 'ineligible', lateMinutes: 18, why: 'WEEK_USED' },
    });
    await sim.punch('TNM001', TUE, 'CHECK_OUT', 'MORNING', '12:00');
    await sim.punch('TNM001', TUE, 'CHECK_IN', 'AFTERNOON', '13:30');
    await sim.punch('TNM001', TUE, 'CHECK_OUT', 'AFTERNOON', '17:50');
    expect(await sim.record('TNM001', TUE)).toMatchObject({ shortfallMinutes: 18, isCompensated: false, dailyCode: 'X' });
  });
});
