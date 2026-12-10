/**
 * UAT #10. Spec gốc mục III: "Dữ liệu ngày công có mã Nghỉ phép (P) → Bot nhận diện trạng thái P trên
 * HR_Attendance_Records → Tự động bỏ qua gửi thẻ nhắc điểm danh và tổng hợp vào mục Nghỉ phép trong báo cáo."
 * Design: mục 8 (bỏ qua các ca người đó đang nghỉ; nhập nghỉ phép sau khi thông báo đã gửi thì thông báo vẫn còn nhưng công
 * tính đúng theo nghỉ phép), mục 6 (HR_Leaves: P, Ô, KL; Cả ngày/Sáng/Chiều), mục 7 (ngày lễ > nghỉ phép > mốc giờ; mã ghép
 * 0.5A+0.5B theo thứ tự X, P, Ô, KL, L, Ro), mục 5 (cache làm mới theo vòng 5 phút, quét HR_Leaves và tính lại đúng người,
 * đúng ngày; luôn quét trước chuỗi 18:00), mục 11 (mục Nghỉ phép của báo cáo Admin, Vắng mặt của báo cáo Head).
 * Plan P2 Q10, Q11, D2, D3.
 * Spec khác design: nghỉ phép do HR nhập trên HR_Leaves (design mục 2), bản ghi P là kết quả bot tính từ đó. Thêm Ô và KL
 * (design 13 #5).
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { unitOf } from '../../src/reports/testing/fixtures.js';
import { runClock, type ClockEvent } from '../../src/jobs/testing/day.js';
import { createHarness, type Harness } from '../../src/jobs/testing/harness.js';
import { loadReport } from '../../src/site/reports.js';
import type { ReportAudience } from '../../src/shared/ports/reports.js';
import { d, listOf, reportsSent, SiteSim } from './support.js';

const DAY = '2026-12-07';
const D = d(DAY);

function setup() {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D });
  return { h, sim: new SiteSim(h) };
}

/** Cả 4 mốc, bấm trên trang jobs đã thông báo. */
const fullDay = (sim: SiteSim, who: string[]): ClockEvent[] =>
  who.flatMap((p) => [
    { at: vn(DAY, '08:02'), run: () => sim.pressSent(p, 'CHECK_IN', 'MORNING') },
    { at: vn(DAY, '12:01'), run: () => sim.pressSent(p, 'CHECK_OUT', 'MORNING') },
    { at: vn(DAY, '13:32'), run: () => sim.pressSent(p, 'CHECK_IN', 'AFTERNOON') },
    { at: vn(DAY, '17:35'), run: () => sim.pressSent(p, 'CHECK_OUT', 'AFTERNOON') },
  ]);

const afternoon = (sim: SiteSim, p: string): ClockEvent[] => [
  { at: vn(DAY, '13:32'), run: () => sim.pressSent(p, 'CHECK_IN', 'AFTERNOON') },
  { at: vn(DAY, '17:35'), run: () => sim.pressSent(p, 'CHECK_OUT', 'AFTERNOON') },
];

const cardsOf = (h: Harness, p: string) =>
  h.recorder.sent
    .filter((s) => s.target.kind === 'person' && s.target.personnelId === p)
    .map((s) => (s.intent.kind === 'CHECK_IN' || s.intent.kind === 'CHECK_OUT' ? `${s.intent.kind} ${s.intent.shift}` : s.intent.kind));

/** Báo cáo ngày vai Admin dựng như trang trên site sau khi jobs đã gửi link lúc 18:00; jobs không còn gửi báo cáo Head. */
const reportDoc = (h: Harness, audience: ReportAudience) => {
  if (reportsSent(h, 'DAILY', 'Admin').length === 0) throw new Error('Chưa gửi link báo cáo ngày');
  return loadReport(h.siteDeps, { period: 'DAILY', audience, date: D });
};
const adminLeaves = async (h: Harness) => listOf(await reportDoc(h, { role: 'Admin' }), 'Leave');

describe('UAT #10: nghỉ phép không nhận thông báo, vào mục Nghỉ phép của báo cáo', () => {
  it('nghỉ P cả ngày: không nhận thông báo nào; bản ghi P; báo cáo Admin mục Nghỉ phép, báo cáo Head Ocean mục Vắng mặt', async () => {
    const { h, sim } = setup();
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '18:01'), fullDay(sim, ['TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']));

    expect(cardsOf(h, 'TNM001')).toEqual([]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      shift1Status: 'Nghỉ phép (P)',
      shift2Status: 'Nghỉ phép (P)',
      dailyCode: 'P',
    });
    expect(await adminLeaves(h)).toEqual(['Nguyễn Văn A: Annual leave (P) (full day)']);
    const ocean = await reportDoc(h, { role: 'Head', unit: unitOf('Ocean') });
    expect(listOf(ocean, 'Absent')).toEqual(['Nguyễn Văn A: Annual leave (P), full day']);
  });

  it('nghỉ ốm buổi sáng: không nhận 2 thông báo ca sáng, vẫn nhận 2 thông báo ca chiều; bản ghi 0.5X+0.5Ô', async () => {
    const { h, sim } = setup();
    h.repos.leaves.seed([{ personnelId: 'TNM002', date: D, type: 'Ô', half: 'MORNING' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '18:01'), afternoon(sim, 'TNM002'));

    expect(cardsOf(h, 'TNM002')).toEqual(['CHECK_IN AFTERNOON', 'CHECK_OUT AFTERNOON']);
    expect(await sim.record('TNM002', DAY)).toMatchObject({
      shift1Status: 'Nghỉ ốm (Ô)',
      shift2Status: 'Đúng giờ',
      dailyCode: '0.5X+0.5Ô',
    });
    expect(await adminLeaves(h)).toEqual(['Trần Thị B: Sick leave (Ô) (morning shift)']);
  });

  it('HR thêm nghỉ P cả ngày lúc 10:00, sau khi thông báo 08:00 đã gửi: bản ghi thành P, không còn thông báo nào sau đó, báo cáo 18:00 có tên', async () => {
    const { h, sim } = setup();
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '10:00'));
    expect(cardsOf(h, 'TNM003')).toEqual(['CHECK_IN MORNING']);

    h.repos.leaves.seed([{ personnelId: 'TNM003', date: D, type: 'P', half: 'FULL_DAY' }]);
    await runClock(h, vn(DAY, '10:06'));
    expect(await sim.record('TNM003', DAY)).toMatchObject({ shift1Status: 'Nghỉ phép (P)', shift2Status: 'Nghỉ phép (P)', dailyCode: 'P' });

    await runClock(h, vn(DAY, '18:01'));
    // Thông báo 08:00 vẫn còn (design mục 8); không có thông báo Check-out, Check-in chiều hay giải trình.
    expect(cardsOf(h, 'TNM003')).toEqual(['CHECK_IN MORNING']);
    expect(await adminLeaves(h)).toEqual(['Lê Văn C: Annual leave (P) (full day)']);
  });

  it('HR sửa nghỉ cả ngày thành nghỉ sáng lúc 12:30: 13:30 nhận thông báo Check-in chiều, bấm được; bản ghi 0.5X+0.5P', async () => {
    const { h, sim } = setup();
    const [leave] = h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '18:01'), [
      { at: vn(DAY, '12:30'), run: () => Promise.resolve(h.repos.leaves.update(leave!.id, { half: 'MORNING' })) },
      ...afternoon(sim, 'TNM001'),
    ]);

    expect(cardsOf(h, 'TNM001')).toEqual(['CHECK_IN AFTERNOON', 'CHECK_OUT AFTERNOON']);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      shift1Status: 'Nghỉ phép (P)',
      shift2Status: 'Đúng giờ',
      dailyCode: '0.5X+0.5P',
    });
    expect(await adminLeaves(h)).toEqual(['Nguyễn Văn A: Annual leave (P) (morning shift)']);
  });

  it('HR đổi loại P thành KL lúc 14:00: bản ghi và báo cáo 18:00 theo KL', async () => {
    const { h, sim } = setup();
    const [leave] = h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '18:01'), [
      { at: vn(DAY, '14:00'), run: () => Promise.resolve(h.repos.leaves.update(leave!.id, { type: 'KL' })) },
    ]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      shift1Status: 'Nghỉ không lương (KL)',
      shift2Status: 'Nghỉ không lương (KL)',
      dailyCode: 'KL',
    });
    expect(await adminLeaves(h)).toEqual(['Nguyễn Văn A: Unpaid leave (KL) (full day)']);
  });

  it('HR xóa nghỉ sáng lúc 10:00: ca sáng không còn là nghỉ, thành Ro sau 12:00, báo cáo 18:00 ở mục Thiếu dữ liệu', async () => {
    const { h, sim } = setup();
    const [leave] = h.repos.leaves.seed([{ personnelId: 'TNM002', date: D, type: 'P', half: 'MORNING' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '18:01'), [
      { at: vn(DAY, '10:00'), run: () => Promise.resolve(h.repos.leaves.remove(leave!.id)) },
      ...afternoon(sim, 'TNM002'),
    ]);

    expect(await sim.record('TNM002', DAY)).toMatchObject({ shift1Status: 'Vắng (Ro)', shift2Status: 'Đúng giờ' });
    const report = await reportDoc(h, { role: 'Admin' });
    expect(listOf(report, 'Leave')).toEqual([]);
    expect(listOf(report, 'Missing Data').some((t) => t.startsWith('Trần Thị B: missing morning Check-in'))).toBe(true);
    expect(cardsOf(h, 'TNM002')).not.toContain('EXPLANATION');
  });
});
