// Tin nhắc đi muộn hằng tuần (#341, ADR 0019): 18:00 ngày làm việc cuối tuần, mỗi người có ca đi muộn quá khung đúng giờ
// trong tuần nhận một tin Teams với các lần đi muộn của chính họ.
import { describe, expect, test } from 'vitest';
import { LoggingCardSender } from '../bot/logging-card-sender.js';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, newRequest, vn } from '../bot/testing/fixtures.js';
import { notificationCard } from '../notify/notification-card.js';
import { NotificationSender } from '../notify/notification-sender.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import type { RequestStatus } from '../shared/model/request.js';
import { targetLabel } from '../shared/ports/card-sender.js';
import { parseLocalDate } from '../shared/time.js';
import { loadReport } from '../site/reports.js';
import { createJobs } from './index.js';
import { sentCards, vnClock } from './testing/day.js';
import { createHarness, type Harness, type HarnessOptions } from './testing/harness.js';

type Punches = Partial<Record<'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon', string>>;

function setup(now: string, options: Partial<HarnessOptions> = {}) {
  const [date, time] = now.split(' ') as [string, string];
  const h = createHarness({ now: vn(date, time), ...options });
  return {
    h,
    /** Đặt sẵn mốc (giờ VN) của một người một ngày. */
    punch: async (personnelId: string, day: string, punches: Punches) => {
      const patch = Object.fromEntries(Object.entries(punches).map(([slot, t]) => [slot, vn(day, t)])) as Partial<AttendanceRecord>;
      const base = emptyRecord(h.employee(personnelId), parseLocalDate(day));
      await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    },
    /** Tới từng thời điểm `YYYY-MM-DD HH:MM` rồi chạy một `tick`. */
    tickAt: async (...times: string[]) => {
      for (const at of times) {
        const [day, t] = at.split(' ') as [string, string];
        h.clock.set(vn(day, t));
        await h.jobs.tick();
      }
    },
  };
}

/** Tin nhắc đi muộn đã gửi: `[ngày giờ VN, người nhận, các dòng sau tiêu đề thẻ]`. */
const reminders = (h: Harness) =>
  h.recorder.sent.flatMap((s) => {
    if (s.intent.kind !== 'WEEKLY_LATE_REMINDER') return [];
    const [, , ...lines] = notificationCard(s.intent, 'https://hr.example.com').body as { text: string }[];
    return [[`${s.intent.workDate} ${vnClock(s.at)}`, targetLabel(s.target), lines.map((l) => l.text)] as const];
  });
const receivers = (h: Harness) => reminders(h).map(([at, who]) => `${at} ${who}`);

describe('ai nhận và nội dung', () => {
  test('18:00 Thứ 6: người có ca muộn quá 15 phút nhận mọi lần muộn từ 1 phút trong tuần, chỉ của mình; người khác không nhận', async () => {
    const s = setup('2026-12-11 17:59');
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00', inAfternoon: '13:31', outAfternoon: '17:30' });
    await s.punch('TNM001', '2026-12-11', { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:35' });
    await s.punch('TNM002', '2026-12-08', { inMorning: '08:15' });
    await s.punch('TNM003', '2026-12-09', { inAfternoon: '13:46' });

    await s.tickAt('2026-12-11 17:59');
    expect(reminders(s.h)).toEqual([]);
    await s.tickAt('2026-12-11 18:00');

    expect(reminders(s.h)).toEqual([
      [
        '2026-12-11 18:00:00',
        'TNM001',
        [
          'You checked in late in the week of 07/12/2026 to 13/12/2026:',
          '- 07/12/2026, morning shift: 08:20, 20 minutes late',
          '- 07/12/2026, afternoon shift: 13:31, 1 minute late',
          '- 11/12/2026, afternoon shift: 13:35, 5 minutes late',
        ],
      ],
      [
        '2026-12-11 18:00:00',
        'TNM003',
        ['You checked in late in the week of 07/12/2026 to 13/12/2026:', '- 09/12/2026, afternoon shift: 13:46, 16 minutes late'],
      ],
    ]);
  });

  test('ân hạn đã duyệt ghi grace approved, đang chờ ghi grace pending, bị từ chối không ghi gì', async () => {
    const s = setup('2026-12-11 17:59');
    const days: [string, RequestStatus][] = [
      ['2026-12-07', 'ACCEPTED'],
      ['2026-12-08', 'OPEN'],
      ['2026-12-09', 'PENDING'],
      ['2026-12-10', 'REJECTED'],
    ];
    for (const [day, status] of days) {
      await s.punch('TNM001', day, { inMorning: '08:20', outMorning: '12:00' });
      await s.h.repos.requests.create(
        newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', workDate: parseLocalDate(day), shift: 'MORNING', status }),
      );
    }
    await s.tickAt('2026-12-11 18:00');

    expect(reminders(s.h)[0]![2].slice(1)).toEqual([
      '- 07/12/2026, morning shift: 08:20, 20 minutes late, grace approved',
      '- 08/12/2026, morning shift: 08:20, 20 minutes late, grace pending',
      '- 09/12/2026, morning shift: 08:20, 20 minutes late, grace pending',
      '- 10/12/2026, morning shift: 08:20, 20 minutes late',
    ]);
  });
});

describe('tuần nào, gửi lúc nào', () => {
  test('muộn 20 phút tuần 1 và 5 phút tuần 3: chỉ tuần 1 có tin', async () => {
    const s = setup('2026-12-04 17:59');
    await s.punch('TNM001', '2026-12-01', { inMorning: '08:20', outMorning: '12:00' });
    await s.punch('TNM001', '2026-12-15', { inMorning: '08:05', outMorning: '12:00' });
    await s.tickAt('2026-12-04 18:00', '2026-12-11 18:00', '2026-12-18 18:00');

    expect(receivers(s.h)).toEqual(['2026-12-04 18:00:00 TNM001']);
  });

  test('tuần nằm giữa hai tháng tính từ Thứ 2 đến CN, không lấy ngày của tuần liền kề', async () => {
    const s = setup('2026-12-31 17:59');
    s.h.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
    s.h.repos.swapWorkdays.seed([{ date: parseLocalDate('2027-01-02'), name: 'Làm thay' }]);
    await s.punch('TNM001', '2026-12-25', { inMorning: '08:40', outMorning: '12:00' });
    await s.punch('TNM001', '2026-12-28', { inMorning: '08:20', outMorning: '12:00' });
    await s.punch('TNM001', '2027-01-02', { inMorning: '08:03', outMorning: '12:00' });
    await s.punch('TNM001', '2027-01-04', { inMorning: '08:40', outMorning: '12:00' });
    await s.tickAt('2026-12-31 18:00', '2027-01-01 18:00', '2027-01-02 18:00', '2027-01-03 18:00');

    expect(reminders(s.h)).toEqual([
      [
        '2027-01-02 18:00:00',
        'TNM001',
        [
          'You checked in late in the week of 28/12/2026 to 03/01/2027:',
          '- 28/12/2026, morning shift: 08:20, 20 minutes late',
          '- 02/01/2027, morning shift: 08:03, 3 minutes late',
        ],
      ],
    ]);
  });

  test('Thứ 6 là Ngày lễ: gửi 18:00 Thứ 5, không gửi các ngày khác', async () => {
    const s = setup('2026-12-07 17:59');
    s.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-11'), name: 'Lễ thử' }]);
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.tickAt(...['07', '08', '09', '10', '11', '12', '13'].map((day) => `2026-12-${day} 18:00`));

    expect(receivers(s.h)).toEqual(['2026-12-10 18:00:00 TNM001']);
  });

  test('tuần không có ngày làm việc nào: không gửi gì', async () => {
    const s = setup('2026-12-07 17:59');
    const week = ['07', '08', '09', '10', '11'].map((day) => `2026-12-${day}`);
    s.h.repos.holidays.seed(week.map((date) => ({ date: parseLocalDate(date), name: 'Nghỉ cả tuần' })));
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.tickAt(...[...week, '2026-12-12', '2026-12-13'].map((day) => `${day} 18:00`));

    expect(receivers(s.h)).toEqual([]);
  });
});

describe('mỗi người một tin mỗi tuần', () => {
  test('khởi động lại trong tối đó không gửi lần hai, kể cả khi số liệu của người đã nhận đổi', async () => {
    const s = setup('2026-12-11 17:59');
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.tickAt('2026-12-11 18:00');
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:30', outMorning: '12:00' });

    s.h.clock.set(vn('2026-12-11', '20:00'));
    s.h.restart();
    await s.h.jobs.bootstrap();
    await s.tickAt('2026-12-11 20:01');

    expect(receivers(s.h)).toEqual(['2026-12-11 18:00:00 TNM001']);
  });

  test('service tắt lúc 18:00, khởi động lại 20:00: gửi bù một lần', async () => {
    const s = setup('2026-12-11 20:00');
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.h.jobs.bootstrap();
    await s.tickAt('2026-12-11 20:01');

    expect(receivers(s.h)).toEqual(['2026-12-11 20:00:00 TNM001']);
  });

  test('Thứ 7 thành Ngày làm thay sau khi đã gửi Thứ 6: người đã nhận không nhận lại, người muộn Thứ 7 vẫn nhận', async () => {
    const s = setup('2026-12-11 17:59');
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.tickAt('2026-12-11 18:00');
    s.h.repos.swapWorkdays.seed([{ date: parseLocalDate('2026-12-12'), name: 'Làm thay' }]);
    await s.h.cache.refresh();
    await s.punch('TNM002', '2026-12-12', { inMorning: '08:30', outMorning: '12:00' });
    await s.tickAt('2026-12-12 18:00');

    expect(receivers(s.h)).toEqual(['2026-12-11 18:00:00 TNM001', '2026-12-12 18:00:00 TNM002']);
  });

  test('chấm hộ sau 18:00 làm một người đủ điều kiện, khởi động lại sáng Thứ 7: không báo Admin là lỡ khung', async () => {
    const s = setup('2026-12-11 07:55', { goLiveDate: parseLocalDate('2026-12-11') });
    await s.h.jobs.bootstrap();
    await s.tickAt('2026-12-11 08:00', '2026-12-11 12:05', '2026-12-11 13:30', '2026-12-11 17:35', '2026-12-11 18:00');
    await s.punch('TNM001', '2026-12-11', { inMorning: '08:20', outMorning: '12:00' });
    s.h.clock.set(vn('2026-12-12', '07:00'));
    s.h.restart();
    await s.h.jobs.bootstrap();

    expect(s.h.recorder.sent.filter((x) => x.intent.kind === 'ADMIN_ALERT')).toEqual([]);
  });

  test('service tắt cả tối Thứ 6: không gửi bù ngày hôm sau, cảnh báo lỡ khung của Admin có nêu tin nhắc đi muộn', async () => {
    const s = setup('2026-12-12 07:00');
    await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
    await s.h.jobs.bootstrap();

    expect(receivers(s.h)).toEqual([]);
    const alerts = s.h.recorder.sent.flatMap((x) => (x.intent.kind === 'ADMIN_ALERT' ? [x.intent.message] : []));
    expect(alerts[0]).toContain('18:00 reports (and weekly late reminders) (CHAIN_1800:2026-12-11)');
  });
});

test('Head không nhận gì thêm về người của mình; Head đi muộn nhận tin của chính mình; báo cáo ngày và tuần vẫn như cũ', async () => {
  const reportsOf = async (late: boolean) => {
    const s = setup('2026-12-11 17:59');
    // TNM010 là Head của Ocean, TNM001 ở Ocean.
    if (late) {
      await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
      await s.punch('TNM010', '2026-12-08', { inMorning: '08:30', outMorning: '12:00' });
    }
    await s.tickAt('2026-12-11 18:00');
    return { h: s.h, reports: sentCards(s.h).filter(([, , label]) => label.startsWith('REPORT')) };
  };
  const [late, nobodyLate] = [await reportsOf(true), await reportsOf(false)];

  expect(reminders(late.h).map(([, who, lines]) => [who, lines.slice(1)])).toEqual([
    ['TNM001', ['- 07/12/2026, morning shift: 08:20, 20 minutes late']],
    ['TNM010', ['- 08/12/2026, morning shift: 08:30, 30 minutes late']],
  ]);
  expect(reminders(nobodyLate.h)).toEqual([]);
  // Báo cáo ngày và tuần: 2 Admin, CEO, owner và 3 Head.
  expect(late.reports).toHaveLength(14);
  expect(late.reports).toEqual(nobodyLate.reports);
});

test('qua NotificationSender thật: mỗi người một dòng trong hàng đợi tới email của mình; flow lỗi thì có ở mục thông báo gửi lỗi', async () => {
  const s = setup('2026-12-11 17:59', {
    employees: FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, fullName: 'Người Đi Muộn' } : e)),
  });
  await s.punch('TNM001', '2026-12-07', { inMorning: '08:20', outMorning: '12:00' });
  const cards = new LoggingCardSender(
    new NotificationSender({ employees: s.h.jobDeps.employees, notifications: s.h.repos.notifications, baseUrl: 'https://hr.example.com', adminChatId: null }),
    s.h.repos.botState,
  );
  s.h.jobs = createJobs({ ...s.h.jobDeps, cards });
  await s.tickAt('2026-12-11 18:00');

  const friday = parseLocalDate('2026-12-11');
  const items = (await s.h.repos.notifications.listInRange(friday, friday)).filter((i) => i.kind === 'WEEKLY_LATE_REMINDER');
  expect(items).toMatchObject([
    { key: 'CARD-2026-12-11-WEEKLY_LATE_REMINDER-TNM001', target: 'user', recipient: 'tnm001@tenomad.test', status: 'QUEUED' },
  ]);

  s.h.repos.notifications.markFailed(items[0]!.key, 'Flow trả 502');
  const report = await loadReport(s.h.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: friday });
  const failed = report.sections.find((x) => x.heading === 'Failed Notifications');
  expect(JSON.stringify(failed)).toContain('Weekly late reminder');
  expect(JSON.stringify(failed)).toContain('Flow trả 502');
});
