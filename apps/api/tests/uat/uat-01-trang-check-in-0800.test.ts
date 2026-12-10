/**
 * UAT #1. Spec gốc mục III: "Đúng 08:00 sáng gửi nhắc ca sáng → 100% nhân sự nhận thông báo Check-in sáng trên Teams."
 * Sau khi chuyển sang site: thông báo là item HR_Notifications dẫn tới trang Check-in sáng (trang Hôm nay), người nhận bấm trên site.
 * Design: mục 8 (Thứ 2–Thứ 6, chỉ người AttendanceRequired = Có, bỏ ngày lễ và ca đang nghỉ), mục 6 (người ngoài
 * StartDate–EndDate không tính), mục 5 (nhật ký CARD trong HR_Portal_State, khóa CARD-<ngày>-<loại>-<phân biệt>-<người nhận>),
 * mục 2 (có người không nhận được thông báo mà không ai biết là thất bại). Plan P2 Q2 (nhịp tick 30 giây), Q8 (ADMIN_ALERT gộp),
 * Q10 (người nhận).
 * Spec khác design: "100% nhân sự" hiểu là 100% người phải chấm công đang trong phạm vi; CEO (AttendanceRequired = Không),
 * người đã nghỉ việc và người chưa tới StartDate không nhận (design mục 6). Nghỉ phép: UAT #10.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { runClock, vnAt } from '../../src/jobs/testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL } from '../../src/jobs/testing/harness.js';
import { checkInOf, d, SiteSim } from './support.js';

const DAY = '2026-12-07'; // Thứ 2
/** Người phải chấm công của fixture; CEO TNM030 không phải. */
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];
const base = FIXTURE_EMPLOYEES[0]!;
const EXTRA = [
  { ...base, personnelId: 'TNM050', fullName: 'Hồ Đã Nghỉ', email: 'tnm050@tenomad.test', active: false, endDate: d('2026-12-04') },
  { ...base, personnelId: 'TNM051', fullName: 'Mai Sắp Vào', email: 'tnm051@tenomad.test', startDate: d('2026-12-14') },
];

async function morning() {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: d(DAY), employees: [...FIXTURE_EMPLOYEES, ...EXTRA] });
  await h.jobs.bootstrap();
  return h;
}

const checkIns = (h: ReturnType<typeof createHarness>) => h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN');
const who = (t: { kind: string; personnelId?: string; email?: string }) => t.personnelId ?? t.email;

describe('UAT #1: 08:00 mọi người phải chấm công nhận thông báo trang Check-in sáng', () => {
  it('trước 08:00 chưa có thông báo; đúng 08:00:00 đủ 8 người phải chấm công nhận thông báo Check-in sáng, mỗi người 1 thông báo', async () => {
    const h = await morning();
    await runClock(h, vnAt(DAY, '07:59:30'));
    expect(checkIns(h)).toEqual([]);

    await runClock(h, vnAt(DAY, '08:00:30'));
    const sent = checkIns(h);
    expect(sent.map((s) => who(s.target)).sort()).toEqual(REQUIRED);
    expect(sent.every((s) => s.at.getTime() === vn(DAY, '08:00').getTime())).toBe(true);
    expect(sent.every((s) => s.intent.kind === 'CHECK_IN' && s.intent.shift === 'MORNING' && s.intent.workDate === DAY)).toBe(true);
    // CEO, người đã nghỉ việc, người chưa vào làm: không có thông báo.
    for (const p of ['TNM030', 'TNM050', 'TNM051']) expect(sent.some((s) => who(s.target) === p)).toBe(false);
  });

  it('nhật ký CARD trong HR_Portal_State khớp thông báo đã gửi: đủ 8 khóa CARD-2026-12-07-CHECK_IN-MORNING-<người>, trạng thái Đã gửi', async () => {
    const h = await morning();
    await runClock(h, vnAt(DAY, '08:00:30'));
    const log = (await h.repos.botState.listCards(d(DAY))).filter((c) => c.cardKind === 'CHECK_IN');
    expect(log.map((c) => c.key).sort()).toEqual(REQUIRED.map((p) => `CARD-2026-12-07-CHECK_IN-MORNING-${p}`));
    expect(log.every((c) => c.status === 'SENT')).toBe(true);
  });

  it('trang người nhận thấy cho bấm Check-in; chạy tiếp tới 11:59 không gửi thông báo Check-in sáng lần hai', async () => {
    const h = await morning();
    const sim = new SiteSim(h);
    await runClock(h, vnAt(DAY, '08:00:30'));
    const view = checkInOf(await sim.sentView('TNM001', (i) => i.kind === 'CHECK_IN'));
    expect(view).toEqual({ personnelId: 'TNM001', workDate: DAY, shift: 'MORNING', state: { kind: 'open' } });

    await runClock(h, vn(DAY, '11:59'));
    expect(checkIns(h)).toHaveLength(REQUIRED.length);
  });

  it('gửi cho một người bị lỗi: những người khác vẫn nhận, nhật ký ghi Lỗi, Admin và CEO nhận 1 cảnh báo nêu người đó lúc 08:00', async () => {
    const h = await morning();
    h.faults.failFor({ kind: 'person', personnelId: 'TNM003' }, 'Không gửi được thông báo cho TNM003');
    await runClock(h, vnAt(DAY, '08:00:30'));

    expect(checkIns(h).map((s) => who(s.target)).sort()).toEqual(REQUIRED.filter((p) => p !== 'TNM003'));
    expect((await h.repos.botState.getCard('CARD-2026-12-07-CHECK_IN-MORNING-TNM003'))?.status).toBe('FAILED');
    const alerts = h.recorder.sent.filter((s) => s.intent.kind === 'ADMIN_ALERT');
    // Một cảnh báo tới từng Admin và CEO Active, rồi owner.
    expect(alerts.map((a) => a.target)).toEqual([
      { kind: 'person', personnelId: 'TNM020' },
      { kind: 'person', personnelId: 'TNM021' },
      { kind: 'person', personnelId: 'TNM030' },
      { kind: 'email', email: HARNESS_OWNER_EMAIL },
    ]);
    expect(alerts.every((a) => a.at.getTime() === vn(DAY, '08:00').getTime())).toBe(true);
    expect(alerts.every((a) => a.intent.kind === 'ADMIN_ALERT' && a.intent.message.includes('TNM003'))).toBe(true);
  });

  it.skip('cần E1a: thông báo 08:00 đến Teams thật của mọi người phải chấm công, link mở đúng trang Hôm nay, đối chiếu nhật ký CARD trong HR_Portal_State thật', () => {});
});
