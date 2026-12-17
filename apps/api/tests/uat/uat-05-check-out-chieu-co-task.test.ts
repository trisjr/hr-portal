/**
 * UAT #5. Spec gốc mục III: "Đúng 17:30 gửi thẻ Check-out chiều (Có task) → Thẻ hiển thị task ClickUp hôm nay → Bấm xác
 * nhận hoàn thành 1.0 công."
 * Design: mục 8 (trang Check-out chiều 17:30), mục 10 (đặt LogworkStatus lúc Check-out chiều, cột ClickUpTasks), mục 7
 * (đủ 2 ca hợp lệ là X); ADR 0003 (logwork là các dòng nhập trên site, hiện trên màn Check-out chiều).
 * Spec khác design: task ClickUp được thay bằng các dòng logwork nhập trên site (issue #63 bỏ ClickUp). Thông báo 17:30
 * do jobs gửi (phần 2); ở đây dựng trang từ đúng `CardIntent` jobs sẽ gửi.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, d, SiteSim } from './support.js';

const DAY = '2026-12-07';
const LINES = [
  { category: 'HR Portal', content: 'Viết test UAT', links: ['https://github.com/tenomad/hr-portal/pull/1118'] },
  { category: 'HR Portal', content: 'Soát design', links: [] },
];
const ADDED = ['16:05', '17:10'];

async function morningAndAfternoonIn() {
  const h = createHarness({ now: vn(DAY, '07:55') });
  const sim = new SiteSim(h);
  for (const [i, line] of LINES.entries()) {
    await h.repos.logworkEntries.add({ personnelId: 'TNM001', workDate: d(DAY), addedAt: vn(DAY, ADDED[i]!), detail: null, ...line });
  }
  await sim.punch('TNM001', DAY, 'CHECK_IN', 'MORNING', '08:00');
  await sim.punch('TNM001', DAY, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch('TNM001', DAY, 'CHECK_IN', 'AFTERNOON', '13:30');
  const sent = await sim.punchView('TNM001', DAY, 'CHECK_OUT', 'AFTERNOON');
  return { h, sim, sent };
}

describe('UAT #5: màn Check-out chiều 17:30 khi có logwork', () => {
  it('màn 17:30 mang các dòng logwork hôm nay, cho bấm Xác nhận check-out', async () => {
    const { sent } = await morningAndAfternoonIn();
    const view = checkOutOf(sent);
    expect(view.state).toEqual({ kind: 'open' });
    expect(view.logworkEditor?.entries.map(({ category, content, links }) => ({ category, content, links }))).toEqual(LINES);
  });

  it('bấm xác nhận lúc 17:35: ghi Out chiều, ngày đủ 1.0 công (X), LogworkStatus Có, ClickUpTasks lưu các dòng logwork', async () => {
    const { sim, sent } = await morningAndAfternoonIn();
    sim.at(DAY, '17:35');
    const after = await sim.pressPunch('TNM001', sent);

    expect(checkOutOf(after).state).toEqual({ kind: 'done', outAt: vn(DAY, '17:35'), note: null });
    const r = await sim.record('TNM001', DAY);
    expect(r).toMatchObject({
      inMorning: vn(DAY, '08:00'),
      outMorning: vn(DAY, '12:00'),
      inAfternoon: vn(DAY, '13:30'),
      outAfternoon: vn(DAY, '17:35'),
      shift1Status: 'ON_TIME',
      shift2Status: 'ON_TIME',
      dailyCode: 'X',
      lateMinutes: 0,
      earlyMinutes: 0,
      shortfallMinutes: 0,
      logworkStatus: 'LOGGED',
      clickUpTasks: '[16:05] HR Portal — Viết test UAT\n  https://github.com/tenomad/hr-portal/pull/1118\n[17:10] HR Portal — Soát design',
    });
  });
});
