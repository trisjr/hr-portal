/**
 * UAT #11. Spec gốc mục III: "Admin thực hiện /chamcongho → Chọn nhân sự / All → Thao tác thành công và lưu vết vào
 * HR_Adjustment_Logs."
 * Design: mục 9 (/chamcongho chỉ Admin; mỗi lần chọn 1 trong 4 mốc; "1 nhân viên" được ghi đè; "Toàn bộ công ty" chỉ điền
 * mốc trống, chỉ người Active có AttendanceRequired = Có, bỏ ca đang nghỉ, từ chối ngày lễ và cuối tuần; lý do bắt buộc;
 * từ chối ngày tương lai; SourceAudit = ADMIN_PROXY, mỗi mốc bị đổi một dòng log kèm giá trị cũ), mục 6 (cột của
 * HR_Adjustment_Logs).
 * Spec khác design: mỗi lần chấm hộ ghi 1 trong 4 mốc, thay cho ô "Check-in/Check-out" của spec mục 1.5 (design 13 #17);
 * SourceAudit là multi-choice nên bản ghi giữ cả "Tự bấm Teams" lẫn "ADMIN_PROXY" (design 13 #10).
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { expectView } from '../../src/bot/testing/views.js';
import { recordIdOf } from '../../src/shared/model/attendance.js';
import { d, messageIn, SiteSim } from './support.js';

const MON = '2026-12-07';
const SAT = '2026-12-12';

function setup() {
  const h = createHarness({ now: vn(MON, '07:55') });
  return { h, sim: new SiteSim(h) };
}

/** Dữ liệu một lượt chấm hộ như trang chấm hộ gửi lên. */
const proxyData = (patch: Record<string, string>) => ({
  mode: 'one',
  personnelId: 'TNM001',
  slot: 'inMorning',
  workDate: MON,
  time: '08:00',
  reason: 'x',
  ...patch,
});

const iso = (date: string, time: string) => vn(date, time).toISOString();

describe('UAT #11: Admin chấm công hộ và lưu vết vào HR_Adjustment_Logs', () => {
  it('Member và Head bị từ chối khi chấm hộ, không ghi gì', async () => {
    const { h, sim } = setup();
    sim.at(MON, '10:00');
    for (const who of ['TNM001', 'TNM010']) {
      expect(messageIn(await sim.press(who, 'proxy', proxyData({})))).toBe('Only Admin and CEO can access the Proxy punch page.');
    }
    expect(await h.repos.attendance.listInRange(d(MON), d(MON))).toEqual([]);
    expect(await h.repos.logs.listInRange(d(MON), d(MON))).toEqual([]);
  });

  it('chế độ 1 nhân viên: ghi đè In sáng 08:20 thành 08:00, SourceAudit thêm ADMIN_PROXY, 1 dòng log kèm giá trị cũ', async () => {
    const { h, sim } = setup();
    await sim.punch('TNM001', MON, 'CHECK_IN', 'MORNING', '08:20');
    sim.at(MON, '10:00');
    const reason = 'Lỗi mạng lúc 08:00, Head xác nhận';
    const result = expectView(await sim.press('TNM020', 'proxy', proxyData({ reason })), 'notice');

    expect(result.lines).toEqual(['Recorded Morning In at 08:00 on 07/12/2026 for Nguyễn Văn A (TNM001).']);
    expect(await sim.record('TNM001', MON)).toMatchObject({
      inMorning: vn(MON, '08:00'),
      lateMinutes: 0,
      sourceAudit: ['Tự bấm Teams', 'ADMIN_PROXY'],
    });
    const logs = await h.repos.logs.listInRange(d(MON), d(MON));
    expect(logs).toEqual([
      {
        id: expect.any(String) as string,
        at: vn(MON, '10:00'),
        actor: 'TNM020',
        subject: 'TNM001',
        source: 'ADMIN_PROXY',
        recordId: recordIdOf(d(MON), 'TNM001'),
        field: 'InMorning',
        oldValue: iso(MON, '08:20'),
        newValue: iso(MON, '08:00'),
        reason,
      },
    ]);
  });

  it('chế độ toàn bộ công ty: chỉ điền mốc trống cho người phải chấm công, bỏ người nghỉ, mỗi người 1 dòng log', async () => {
    const { h, sim } = setup();
    h.repos.leaves.seed([{ personnelId: 'TNM003', date: d(MON), type: 'P', half: 'FULL_DAY' }]);
    await sim.punch('TNM001', MON, 'CHECK_IN', 'MORNING', '08:00');
    await sim.punch('TNM001', MON, 'CHECK_OUT', 'MORNING', '12:05');

    sim.at(MON, '12:30');
    const reason = 'Mất điện toàn công ty';
    const result = expectView(
      await sim.press('TNM020', 'proxy', proxyData({ mode: 'all', personnelId: '', slot: 'outMorning', time: '12:00', reason })),
      'notice',
    );

    expect(result.lines).toContain('Recorded: 6 people.');
    expect(result.lines).toContain('Skipped (already punched): 1 people.');
    expect(result.lines).toContain('Skipped (on leave): 1 people.');

    const written = ['TNM002', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];
    const logs = await h.repos.logs.listInRange(d(MON), d(MON));
    expect(logs.map((l) => l.subject).sort()).toEqual(written);
    for (const l of logs) {
      expect(l).toMatchObject({
        actor: 'TNM020',
        source: 'ADMIN_PROXY',
        field: 'OutMorning',
        oldValue: null,
        newValue: iso(MON, '12:00'),
        reason,
        recordId: recordIdOf(d(MON), l.subject),
      });
    }
    for (const pid of written) {
      expect(await sim.record(pid, MON)).toMatchObject({ outMorning: vn(MON, '12:00'), sourceAudit: ['ADMIN_PROXY'] });
    }
    expect((await sim.record('TNM001', MON))?.outMorning).toEqual(vn(MON, '12:05'));
    expect(await sim.record('TNM003', MON)).toBeNull();
    expect(await sim.record('TNM030', MON)).toBeNull();
  });

  it('thiếu lý do, ngày tương lai, chế độ toàn công ty vào Thứ 7: bị từ chối, không ghi bản ghi hay log', async () => {
    const { h, sim } = setup();
    sim.at(MON, '10:00');

    expect(messageIn(await sim.press('TNM020', 'proxy', proxyData({ reason: '  ' })))).toBe('Reason is required.');
    expect(messageIn(await sim.press('TNM020', 'proxy', proxyData({ workDate: '2026-12-08' })))).toBe(
      'Cannot record a proxy punch for a future date.',
    );
    sim.at('2026-12-14', '09:00');
    expect(messageIn(await sim.press('TNM020', 'proxy', proxyData({ mode: 'all', personnelId: '', workDate: SAT })))).toBe(
      'Company-wide mode does not apply to holidays or weekends.',
    );

    expect(await h.repos.attendance.listInRange(d(MON), d('2026-12-14'))).toEqual([]);
    expect(await h.repos.logs.listInRange(d(MON), d('2026-12-14'))).toEqual([]);
  });
});
