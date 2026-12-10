// Tuần 07–11/12/2026 (W50, tuần đầu sau GoLiveDate 07/12) cho UAT #15: cả 8 người phải chấm công bấm đủ 4 mốc mỗi
// ngày qua trang jobs đã thông báo; Nguyễn Văn A (Ocean) muộn không lý do Thứ 3 (20 phút) và Thứ 5 (25 phút). Logwork
// nhập trên site: Nguyễn Văn A có 3 dòng Thứ 2 và 2 dòng giống hệt nhau Thứ 5.
import { vn } from '../../src/bot/testing/fixtures.js';
import { runClock, type ClockEvent } from '../../src/jobs/testing/day.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { d, SiteSim } from './support.js';

export const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
export const FRIDAY = '2026-12-11';
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];
const LATE: Record<string, string> = { 'TNM001 2026-12-08': '08:20', 'TNM001 2026-12-10': '08:25' };

export async function reportWeek() {
  const h = createHarness({ now: vn(WEEK[0]!, '07:55'), goLiveDate: d(WEEK[0]!) });
  const sim = new SiteSim(h);
  await h.repos.logworkCategories.add('Dev');
  const line = (day: string, content: string): ClockEvent => ({
    at: vn(day, '17:40'),
    run: () => sim.addLogworkOn('TNM001', day, { category: 'Dev', content }),
  });
  const events: ClockEvent[] = [
    ...WEEK.flatMap((day) =>
      REQUIRED.flatMap((p): ClockEvent[] => [
        { at: vn(day, LATE[`${p} ${day}`] ?? '08:02'), run: () => sim.pressSent(p, 'CHECK_IN', 'MORNING') },
        { at: vn(day, '12:01'), run: () => sim.pressSent(p, 'CHECK_OUT', 'MORNING') },
        { at: vn(day, '13:32'), run: () => sim.pressSent(p, 'CHECK_IN', 'AFTERNOON') },
        { at: vn(day, '17:35'), run: () => sim.pressSent(p, 'CHECK_OUT', 'AFTERNOON') },
      ]),
    ),
    ...['Làm API', 'Viết test', 'Review PR'].map((c) => line(WEEK[0]!, c)),
    line(WEEK[3]!, 'Làm API'),
    line(WEEK[3]!, 'Làm API'),
  ];
  await h.jobs.bootstrap();
  await runClock(h, vn(FRIDAY, '18:16'), events);
  return { h, sim };
}
