// Kịch bản 2 ngày dùng chung cho UAT #12, #13, #14: báo cáo ngày 08/12/2026 (Thứ 3) có đủ các tình huống của spec gốc
// mục 2.2. Ngày 07/12 chỉ để có ngày trước có ca thiếu mốc (thành Ro, không có giải trình, ADR 0001). Mọi lượt bấm đi qua
// trang jobs đã thông báo và handler thật; nghỉ phép, nhân viên đọc qua cache thật.
//
// Ngày 08/12 (fixture + TNM040):
// - TNM001 (Ocean): In 08:20 có lý do (LATE_GRACE chờ Admin), đủ 3 mốc còn lại.
// - TNM002 (không Unit): đủ 4 mốc đúng giờ.
// - TNM003 (Pixel): nghỉ P cả ngày.
// - TNM010 (Head Ocean): In 08:05, Out sáng 12:01, không In chiều, Out chiều 17:40.
// - TNM011 (Head Pixel): In 08:03, Out 12:02, In 13:31, chưa Out chiều lúc 18:00.
// - TNM012 (Head Pixel): không bấm gì.
// - TNM020 (Admin): In sáng do Admin TNM021 chấm hộ 08:00 (lúc 09:00), các mốc còn lại tự bấm.
// - TNM021 (Admin): đủ 4 mốc.
// - TNM040 (Ocean, mới thêm vào HR_Employees): mọi thông báo gửi lỗi, không bấm gì; HR_Notifications có 1 thông báo Lỗi
//   và 1 thông báo QUEUED quá 15 phút.
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { runClock, type ClockEvent } from '../../src/jobs/testing/day.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { requestIdOf } from '../../src/shared/model/request.js';
import { d, SiteSim } from './support.js';

export const DAY1 = '2026-12-07';
export const DAY2 = '2026-12-08';
export const UNREACHED = 'TNM040';
export const UNREACHED_NAME = 'Đặng Văn E';
export const GRACE_REQUEST = requestIdOf('LATE_GRACE', d(DAY2), 'TNM001', 'MORNING');

export async function reportDay() {
  const h = createHarness({ now: vn(DAY1, '07:55'), goLiveDate: d(DAY1) });
  const sim = new SiteSim(h);
  h.repos.employees.seed([
    {
      ...FIXTURE_EMPLOYEES[0]!,
      personnelId: UNREACHED,
      fullName: UNREACHED_NAME,
      email: 'tnm040@tenomad.test',
      logworkRequired: false,
    },
  ]);
  h.faults.failFor({ kind: 'person', personnelId: UNREACHED }, `Không gửi được thông báo cho ${UNREACHED}`);
  // Thông báo của TNM040 trong `HR_Notifications` (harness gửi qua `LoggingCardSender`, không qua `NotificationSender`):
  // một cái flow ghi FAILED, một cái còn QUEUED từ đầu tuần.
  const note = { recipient: 'tnm040@tenomad.test', target: 'user' as const, workDate: d(DAY2), card: {} };
  await h.repos.notifications.enqueue({ ...note, key: `NOTI-${DAY2}-IN`, kind: 'CHECK_IN' });
  h.repos.notifications.markFailed(`NOTI-${DAY2}-IN`, 'Teams 502');
  await h.repos.notifications.enqueue({ ...note, key: `NOTI-${DAY2}-OUT`, kind: 'CHECK_OUT' });
  h.repos.leaves.seed([{ personnelId: 'TNM003', date: d(DAY2), type: 'P', half: 'FULL_DAY' }]);
  // Ngày 07/12 ai phải logwork và có làm đều có dòng: job cuối ngày không tạo ngày thiếu logwork. Ngày 08/12 chỉ TNM001 có.
  const logged: [string, string][] = [
    ...['TNM001', 'TNM002', 'TNM010', 'TNM011', 'TNM012'].map((p): [string, string] => [p, DAY1]),
    ['TNM001', DAY2],
  ];
  for (const [personnelId, day] of logged) {
    await h.repos.logworkEntries.add({ personnelId, workDate: d(day), addedAt: h.clock.now(), category: 'Dev', content: 'Làm API', links: [], detail: null });
  }

  const at = (date: string, time: string, run: () => Promise<unknown>): ClockEvent => ({ at: vn(date, time), run });
  const press = (date: string, time: string, p: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') =>
    at(date, time, () => sim.pressSent(p, card, shift));
  const full = (date: string, p: string) => [
    press(date, '08:02', p, 'CHECK_IN', 'MORNING'),
    press(date, '12:01', p, 'CHECK_OUT', 'MORNING'),
    press(date, '13:32', p, 'CHECK_IN', 'AFTERNOON'),
    press(date, '17:35', p, 'CHECK_OUT', 'AFTERNOON'),
  ];
  const day1: ClockEvent[] = [
    ...['TNM002', 'TNM011', 'TNM012', 'TNM020', 'TNM021'].flatMap((p) => full(DAY1, p)),
    // TNM001 quên Out chiều ngày 07/12.
    ...full(DAY1, 'TNM001').slice(0, 3),
    press(DAY1, '08:05', 'TNM010', 'CHECK_IN', 'MORNING'),
    press(DAY1, '12:01', 'TNM010', 'CHECK_OUT', 'MORNING'),
    press(DAY1, '17:40', 'TNM010', 'CHECK_OUT', 'AFTERNOON'),
  ];
  const day2: ClockEvent[] = [
    at(DAY2, '08:20', async () => {
      const late = await sim.pressSent('TNM001', 'CHECK_IN', 'MORNING');
      return sim.pressLateReason('TNM001', late, 'Kẹt xe');
    }),
    press(DAY2, '12:01', 'TNM001', 'CHECK_OUT', 'MORNING'),
    press(DAY2, '13:32', 'TNM001', 'CHECK_IN', 'AFTERNOON'),
    press(DAY2, '17:35', 'TNM001', 'CHECK_OUT', 'AFTERNOON'),
    ...full(DAY2, 'TNM002'),
    ...full(DAY2, 'TNM021'),
    at(DAY2, '09:00', () =>
      sim.press('TNM021', 'proxy', {
        mode: 'one',
        personnelId: 'TNM020',
        slot: 'inMorning',
        workDate: DAY2,
        time: '08:00',
        reason: 'Quên điện thoại, Admin xác nhận',
      }),
    ),
    press(DAY2, '08:05', 'TNM010', 'CHECK_IN', 'MORNING'),
    press(DAY2, '12:01', 'TNM010', 'CHECK_OUT', 'MORNING'),
    press(DAY2, '17:40', 'TNM010', 'CHECK_OUT', 'AFTERNOON'),
    press(DAY2, '08:03', 'TNM011', 'CHECK_IN', 'MORNING'),
    press(DAY2, '12:02', 'TNM011', 'CHECK_OUT', 'MORNING'),
    press(DAY2, '13:31', 'TNM011', 'CHECK_IN', 'AFTERNOON'),
    press(DAY2, '12:01', 'TNM020', 'CHECK_OUT', 'MORNING'),
    press(DAY2, '13:32', 'TNM020', 'CHECK_IN', 'AFTERNOON'),
    press(DAY2, '17:35', 'TNM020', 'CHECK_OUT', 'AFTERNOON'),
  ];

  await h.jobs.bootstrap();
  await runClock(h, vn(DAY2, '18:16'), [...day1, ...day2]);
  return { h, sim };
}
