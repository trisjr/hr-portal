// Khối các ngày của trang Công của tôi (#377): ngày nào có dòng, mã, mốc và số phút từng ca.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { ADMIN, HEAD, MEMBER } from '../overview/testing.js';
import type { PunchSlot } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { FULL_DAY, myMonthSetup, type MyMonthSetup } from './testing.js';

const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const THU = '2026-12-10';
const SAT = '2026-12-12';

const dates = async (s: MyMonthSetup, month?: string) => (await s.myMonth(month)).days.map((d) => d.date);
const codes = async (s: MyMonthSetup, date: string) => {
  const { MORNING, AFTERNOON } = (await s.day(date)).shifts;
  return [MORNING.code, AFTERNOON.code];
};

describe('ngày nào có dòng', () => {
  test('mới nhất trước, tới hôm nay; không có cuối tuần thường và ngày trước GoLiveDate', async () => {
    const s = myMonthSetup('2026-12-15', '09:00', { goLiveDate: TUE });
    expect(await dates(s)).toEqual(['2026-12-15', '2026-12-14', '2026-12-11', THU, WED, TUE]);
  });

  test('cuối tuần thường có mốc chấm hộ vẫn không có dòng', async () => {
    const s = myMonthSetup('2026-12-14', '09:00', { goLiveDate: THU });
    for (const [slot, t] of Object.entries(FULL_DAY)) await s.proxy(SAT, slot as PunchSlot, t, 'làm thêm');
    expect(await dates(s)).toEqual(['2026-12-14', '2026-12-11', THU]);
  });

  test('không có ngày ngoài thời gian làm việc của người xem', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) =>
      e.personnelId === 'TNM001' ? { ...e, startDate: parseLocalDate(TUE), endDate: parseLocalDate(THU) } : e,
    );
    const s = myMonthSetup('2026-12-15', '09:00', { employees });
    expect(await dates(s)).toEqual([THU, WED, TUE]);
  });

  test('tháng không có công (trước GoLiveDate, chưa tới): không có ngày nào, không lỗi', async () => {
    const s = myMonthSetup('2026-12-15', '09:00');
    expect(await dates(s, '2026-11')).toEqual([]);
    expect(await dates(s, '2027-02')).toEqual([]);
  });

  test('Ngày lễ, ngày nghỉ phép và Ngày làm thay có dòng với mã của nó', async () => {
    const s = myMonthSetup(MON, '08:00');
    s.h.repos.holidays.seed([{ date: parseLocalDate(THU), name: 'Nghỉ bù' }]);
    s.h.repos.swapWorkdays.seed([{ date: parseLocalDate(SAT), name: 'Làm bù' }]);
    s.h.repos.leaves.seed([
      { personnelId: 'TNM001', date: parseLocalDate(TUE), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: parseLocalDate(WED), type: 'Ô', half: 'MORNING' },
    ]);
    await s.h.cache.refresh();
    await s.punchDay(WED, { inAfternoon: '13:30', outAfternoon: '17:30' });
    await s.punchDay(SAT, FULL_DAY);
    await s.jumpTo('2026-12-13', '09:00');
    expect(await dates(s)).toEqual([SAT, '2026-12-11', THU, WED, TUE, MON]);
    expect(await codes(s, TUE)).toEqual(['P', 'P']);
    expect(await codes(s, WED)).toEqual(['Ô', 'X']);
    expect(await codes(s, THU)).toEqual(['L', 'L']);
    expect(await codes(s, SAT)).toEqual(['X', 'X']);
  });

  test('chỉ có ngày của chính người xem, kể cả khi hỏi kèm mã người khác', async () => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { inMorning: '08:05' });
    const res = await s.get('/api/my-month/2026-12?person=TNM001&personnelId=TNM001', HEAD);
    const page = (await res.json()) as Awaited<ReturnType<typeof s.myMonth>>;
    expect(page.days).toHaveLength(1);
    expect(page.days[0]!.shifts.MORNING.in.time).toBeNull();
  });
});

describe('ca chưa có mã', () => {
  test('ca còn mở hôm nay và ca vắng chờ Admin quyết là PENDING', async () => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { inMorning: '08:00', outMorning: '12:00' });
    await s.jumpTo(MON, '14:30');
    expect(await codes(s, MON)).toEqual(['X', 'PENDING']);
    await s.jumpTo(TUE, '09:00');
    expect(await codes(s, MON)).toEqual(['X', 'PENDING']);
    expect(await codes(s, TUE)).toEqual(['PENDING', 'PENDING']);
  });
});

describe('số phút của ngày', () => {
  const minutes = async (s: MyMonthSetup, date: string) => {
    const { shifts, shortfallMinutes } = await s.day(date);
    const of = (x: (typeof shifts)['MORNING']) => [x.lateMinutes, x.earlyMinutes];
    return { morning: of(shifts.MORNING), afternoon: of(shifts.AFTERNOON), shortfallMinutes };
  };

  test('In 08:15 giữ giờ thật, không có phút muộn; 08:16 là muộn 16 phút', async () => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { ...FULL_DAY, inMorning: '08:15' });
    await s.punchDay(TUE, { ...FULL_DAY, inMorning: '08:16' });
    expect((await s.day(MON)).shifts.MORNING.in.time).toBe(vn(MON, '08:15').toISOString());
    expect(await minutes(s, MON)).toEqual({ morning: [0, 0], afternoon: [0, 0], shortfallMinutes: 0 });
    expect(await minutes(s, TUE)).toEqual({ morning: [16, 0], afternoon: [0, 0], shortfallMinutes: 16 });
  });

  /** In sáng 08:20 được Ân hạn, Out chiều lúc `outAfternoon`. */
  const gracedDay = async (outAfternoon: string) => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { inMorning: '08:20' });
    await s.act(MEMBER, { verb: 'lateReason', personnelId: 'TNM001', workDate: MON, shift: 'MORNING', reason: 'Kẹt xe' });
    const day = parseLocalDate(MON);
    const request = (await s.h.repos.requests.listInRange(day, day)).find((r) => r.type === 'LATE_GRACE')!;
    await s.act(ADMIN, { verb: 'decide', requestId: request.requestId, decision: 'approve', note: '', from: 'approval', version: String(request.version) });
    await s.punchDay(MON, { outMorning: '12:00', inAfternoon: '13:30', outAfternoon });
    return minutes(s, MON);
  };

  test('phút muộn được Ân hạn: Làm bù đủ thì thiếu hụt 0, bù thiếu thì còn phần chưa bù', async () => {
    expect(await gracedDay('17:50')).toEqual({ morning: [20, 0], afternoon: [0, 0], shortfallMinutes: 0 });
    expect(await gracedDay('17:47')).toEqual({ morning: [20, 0], afternoon: [0, 0], shortfallMinutes: 3 });
  });

  test('ca thành Ro vì thiếu Out: vẫn có phút muộn, không vào thiếu hụt', async () => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { inMorning: '08:40', inAfternoon: '13:30', outAfternoon: '17:00' }, { outAfternoon: 'Đi khám' });
    await s.jumpTo(TUE, '09:00');
    expect(await codes(s, MON)).toEqual(['Ro', 'X']);
    expect(await minutes(s, MON)).toEqual({ morning: [40, 0], afternoon: [0, 30], shortfallMinutes: 30 });
  });

  test.each(['P', 'Ô', 'KL'] as const)('ca đã bấm mốc rồi thành nghỉ phép %s: giữ giờ thật, không có phút muộn hay về sớm', async (type) => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { ...FULL_DAY, inMorning: '08:40', outMorning: '11:30' }, { outMorning: 'Mệt' });
    s.h.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate(MON), type, half: 'MORNING' }]);
    await s.h.cache.refresh();
    expect(await codes(s, MON)).toEqual([type, 'X']);
    expect((await s.day(MON)).shifts.MORNING.in.time).toBe(vn(MON, '08:40').toISOString());
    expect(await minutes(s, MON)).toEqual({ morning: [0, 0], afternoon: [0, 0], shortfallMinutes: 0 });
  });
});

describe('mốc', () => {
  test('mốc chấm hộ được đánh dấu, ghi chú đi với đúng mốc của nó', async () => {
    const s = myMonthSetup(MON, '08:00');
    await s.punchDay(MON, { inMorning: '08:00', outMorning: '11:40' }, { outMorning: 'Đón con' });
    await s.proxy(MON, 'inAfternoon', '13:30', 'quên bấm');
    const { MORNING, AFTERNOON } = (await s.day(MON)).shifts;
    expect(MORNING.in).toEqual({ time: vn(MON, '08:00').toISOString(), proxyPunch: false, note: null });
    expect(MORNING.out).toEqual({ time: vn(MON, '11:40').toISOString(), proxyPunch: false, note: 'Đón con' });
    expect(AFTERNOON.in).toEqual({ time: vn(MON, '13:30').toISOString(), proxyPunch: true, note: null });
    expect(AFTERNOON.out).toEqual({ time: null, proxyPunch: false, note: null });
  });

  test('response không có lý do chấm hộ, tên Admin, IP hay thiết bị', async () => {
    const s = myMonthSetup(MON, '08:05');
    const res = await s.app.request(
      '/api/actions',
      {
        method: 'POST',
        headers: {
          Origin: TEST_ORIGIN,
          'Content-Type': 'application/json',
          Cookie: await sessionCookie(s.h.siteDeps, MEMBER),
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1',
        },
        body: JSON.stringify({ verb: 'punch', personnelId: 'TNM001', workDate: MON, card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' }),
      },
      { incoming: { socket: { remoteAddress: '198.51.100.4' } } },
    );
    expect(res.status).toBe(200);
    s.h.clock.set(vn(MON, '13:40'));
    await s.proxy(MON, 'outMorning', '12:00', 'lỗi mạng sáng nay');

    // Admin thấy thiết bị của đúng mốc đó trên Attendance detail.
    const detail = await (await s.get(`/api/attendance-detail/${MON}/TNM001`, ADMIN)).text();
    expect(detail).toContain('198.51.100.4');
    expect(detail).toContain('iPhone');

    const page = await (await s.get('/api/my-month/2026-12', MEMBER)).text();
    const admin = FIXTURE_EMPLOYEES.find((e) => e.personnelId === 'TNM020')!;
    for (const secret of ['198.51.100.4', 'iPhone', 'lỗi mạng sáng nay', admin.fullName, admin.email, admin.personnelId]) {
      expect(page).not.toContain(secret);
    }
  });
});
