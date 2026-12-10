/**
 * UAT #9. Spec gốc mục III: "Check-in muộn không báo trước/ngay sau → Admin từ chối duyệt → Thời gian vắng tính vào Nghỉ
 * không lương (KL)."
 * Design: mục 7 (không được ân hạn: không báo, bị từ chối, ... thì toàn bộ phút muộn vào lũy kế; trừ công cuối tháng theo
 * bảng bậc `round_half_up(lũy kế / 120) × 0.25`, "tính vào KL" và "trừ công lũy kế" là cùng một cơ chế; đơn bị từ chối
 * không tính là đã dùng ân hạn), mục 8 (để trống lý do thì không tạo đơn), mục 9 (Admin từ chối, ghi chú nối vào Note),
 * mục 12 (cột "Công bị trừ" tách khỏi cột KL, chờ E5).
 * Spec khác design: bỏ công thức /480, dùng bảng bậc (design 13 #3); "KL" của spec là số công bị trừ từ lũy kế, không phải
 * ngày nghỉ KL (design 13 #8); cột KL của Excel chỉ đếm ngày nghỉ KL thật, số công bị trừ nằm ở cột riêng (design 12, chờ E5).
 * Không báo trước và không nhập lý do thì không có đơn nào để Admin từ chối (p1-decisions mục E), nên kịch bản chính là
 * "có lý do rồi bị Admin từ chối"; trường hợp không lý do kiểm riêng.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { expectView } from '../../src/bot/testing/views.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { requestIdOf } from '../../src/shared/model/request.js';
import { checkInOf, d, readWorkbook, SiteSim, summaryOf } from './support.js';

const MON = '2026-12-07';
const WED = '2026-12-09';
const THU = '2026-12-10';

function setup() {
  const h = createHarness({ now: vn(MON, '07:55') });
  return { h, sim: new SiteSim(h) };
}

/** TNM001 vào muộn lúc `inAt`, gửi `reason` (chuỗi rỗng = bỏ trống), rồi đủ 3 mốc còn lại. */
async function lateDay(sim: SiteSim, date: string, inAt: string, reason: string, outAfternoon = '17:30') {
  const lateCard = await sim.punch('TNM001', date, 'CHECK_IN', 'MORNING', inAt);
  sim.at(date, inAt);
  const afterReason = await sim.pressLateReason('TNM001', lateCard, reason);
  await sim.punch('TNM001', date, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch('TNM001', date, 'CHECK_IN', 'AFTERNOON', '13:30');
  await sim.punch('TNM001', date, 'CHECK_OUT', 'AFTERNOON', outAfternoon);
  return { lateCard, afterReason };
}

async function adminRejects(sim: SiteSim, date: string, time: string, note: string) {
  sim.at(date, time);
  const requestId = requestIdOf('LATE_GRACE', d(date), 'TNM001', 'MORNING');
  await sim.approvalViewFor('TNM020', requestId);
  return sim.pressDecision('TNM020', requestId, 'reject', { note });
}

describe('UAT #9: muộn bị Admin từ chối ân hạn, thời gian muộn trừ công theo bảng bậc', () => {
  it('có lý do rồi bị từ chối: đơn Từ chối kèm ghi chú, cả 25 phút vào lũy kế dù ở lại tới 17:55, công vẫn X', async () => {
    const { h, sim } = setup();
    await lateDay(sim, MON, '08:25', 'Ngủ quên', '17:55');
    const decided = await adminRejects(sim, MON, '18:30', 'Không chấp nhận lý do');

    expect(expectView(decided, 'approval').view.state).toMatchObject({
      kind: 'decided',
      status: 'REJECTED',
      decidedByName: 'Hoàng Admin 1',
      decidedAt: vn(MON, '18:30'),
    });
    expect(await h.repos.requests.get(requestIdOf('LATE_GRACE', d(MON), 'TNM001', 'MORNING'))).toMatchObject({
      status: 'REJECTED',
      decidedBy: 'TNM020',
      note: 'Rejection note: Không chấp nhận lý do',
    });
    // Không được ân hạn thì không có làm bù: 25 phút giữ nguyên (design mục 7).
    expect(await sim.record('TNM001', MON)).toMatchObject({
      shift1Status: 'LATE',
      dailyCode: 'X',
      lateMinutes: 25,
      shortfallMinutes: 25,
      isCompensated: false,
    });
  });

  it('không báo trước, để trống lý do: không tạo đơn, không có đơn chờ duyệt cho Admin, cả 25 phút vào lũy kế', async () => {
    const { h, sim } = setup();
    const { afterReason } = await lateDay(sim, MON, '08:25', '');
    expect(checkInOf(afterReason).state).toMatchObject({ kind: 'done', late: { kind: 'reasonSkipped', lateMinutes: 25 } });
    expect(await h.repos.requests.listInRange(d(MON), d(MON))).toEqual([]);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'APPROVAL')).toEqual([]);
    expect(await sim.record('TNM001', MON)).toMatchObject({ shortfallMinutes: 25, isCompensated: false, dailyCode: 'X' });
  });

  it('bảng bậc của design mục 7 qua monthlyDeduction: <60 → 0; 60–179 → 0.25; mỗi 120 phút tiếp → +0.25', () => {
    const { h } = setup();
    const table: [number, number][] = [
      [0, 0],
      [59, 0],
      [60, 0.25],
      [179, 0.25],
      [180, 0.5],
      [299, 0.5],
      [300, 0.75],
    ];
    expect(table.map(([minutes]) => [minutes, h.rules.monthlyDeduction(minutes)])).toEqual(table);
  });

  it('cả tháng: 25 (từ chối) + 20 (từ chối) + 16 (không lý do) = 61 phút → trừ 0.25 công; xuất công ghi đúng ở cột Công bị trừ, KL = 0', async () => {
    const { h, sim } = setup();
    await lateDay(sim, MON, '08:25', 'Ngủ quên');
    await adminRejects(sim, MON, '18:00', '');

    // Đơn bị từ chối không tính là đã dùng ân hạn: Thứ 4 vẫn được hỏi lý do.
    const { lateCard } = await lateDay(sim, WED, '08:20', 'Con ốm');
    expect(checkInOf(lateCard).state).toMatchObject({ kind: 'done', late: { kind: 'askReason', lateMinutes: 20 } });
    await adminRejects(sim, WED, '18:00', '');

    const sumAfter = async (dates: string[]) => {
      const records = await Promise.all(dates.map((x) => sim.record('TNM001', x)));
      return records.reduce((s, r) => s + (r?.shortfallMinutes ?? 0), 0);
    };
    expect(await sumAfter([MON, WED])).toBe(45);
    expect(h.rules.monthlyDeduction(45)).toBe(0);

    await lateDay(sim, THU, '08:16', '');
    expect(await sumAfter([MON, WED, THU])).toBe(61);
    expect(h.rules.monthlyDeduction(61)).toBe(0.25);

    sim.at(THU, '20:00');
    // Phần 1: src/jobs chưa cài nên thay quét lại nghỉ phép bằng hàm rỗng; phần 2 dùng rescanLeaves thật.
    h.botDeps.rescanLeaves = () => Promise.resolve();
    expect((await sim.exportMonth('TNM020', '12/2026')).kind).toBe('view');
    const [file] = [...h.exportStore.files.values()];
    const row = summaryOf(await readWorkbook(file!), 'TNM001');
    expect(row).toMatchObject({ shortfallMinutes: 61, deduction: 0.25, kl: 0, lateCount: 3 });
  });

  it.skip('cần E5: cách gộp cột KL và Công bị trừ theo file bảng công HR đang dùng (design mục 12)', () => {});
});
