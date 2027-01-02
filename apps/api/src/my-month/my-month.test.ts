// Trang Công của tôi (#377): ai xem được, tháng nào xem được. Mỗi khối của trang có file test riêng.
import { MY_MONTH_FORBIDDEN, type MeDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { ADMIN, CEO, HEAD, MEMBER, OWNER } from '../overview/testing.js';
import { parseLocalDate } from '../shared/time.js';
import { myMonthSetup, type MyMonthSetup } from './testing.js';

const canSee = async (s: MyMonthSetup, upn: string) => ((await (await s.get('/api/me', upn)).json()) as MeDto).can.seeMyMonth;

describe('GET /api/my-month/:month: ai xem được', () => {
  test('Member, Head và Admin phải chấm công đều có tháng của chính mình, /api/me báo đúng như route', async () => {
    const s = myMonthSetup('2026-12-07', '09:00');
    for (const upn of [MEMBER, HEAD, ADMIN]) {
      expect(await s.myMonth('2026-12', upn)).toMatchObject({ month: '2026-12' });
      expect(await canSee(s, upn)).toBe(true);
    }
  });

  test('người không phải chấm công và owner không có hồ sơ nhận 403, /api/me báo đúng như route', async () => {
    const s = myMonthSetup('2026-12-07', '09:00');
    for (const upn of [CEO, OWNER]) {
      const res = await s.get('/api/my-month/2026-12', upn);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: MY_MONTH_FORBIDDEN });
      expect(await canSee(s, upn)).toBe(false);
    }
  });
});

describe('GET /api/my-month/:month: tháng', () => {
  test('tháng sai dạng hoặc năm ngoài 2000–2099: 404, Logwork cũng vậy', async () => {
    const s = myMonthSetup('2026-12-07', '09:00');
    for (const month of ['2026-13', '2026-1', '12-2026', 'abc', '0000-05', '1999-12', '2100-01', '9999-12']) {
      expect((await s.get(`/api/my-month/${month}`, MEMBER)).status).toBe(404);
      expect((await s.get(`/api/logwork/${month}`, MEMBER)).status).toBe(404);
    }
    for (const month of ['2000-01', '2099-12']) expect((await s.myMonth(month)).days).toEqual([]);
  });

  test('tháng đầu xem được là tháng muộn hơn giữa GoLiveDate và ngày bắt đầu làm việc', async () => {
    const startsIn = (startDate: string) =>
      FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, startDate: parseLocalDate(startDate) } : e));
    const old = myMonthSetup('2026-12-07', '09:00', { goLiveDate: '2026-10-19', employees: startsIn('2026-01-01') });
    expect((await old.myMonth()).firstMonth).toBe('2026-10');
    const recent = myMonthSetup('2026-12-07', '09:00', { goLiveDate: '2026-10-19', employees: startsIn('2026-11-16') });
    expect((await recent.myMonth()).firstMonth).toBe('2026-11');
  });

  test('hôm nay tính theo giờ VN: 01/01/2027 lúc 06:30 (UTC còn 31/12) tháng 1 đã có ngày đầu', async () => {
    const s = myMonthSetup('2027-01-01', '06:30');
    expect((await s.myMonth('2027-01')).days.map((d) => d.date)).toEqual(['2027-01-01']);
  });

  test('10:29 ngày 1 tháng trước chưa chốt, 10:30 thì đã chốt', async () => {
    const s = myMonthSetup('2027-01-01', '10:29');
    const closesAt = '2027-01-01T03:30:00.000Z';
    expect(await s.myMonth('2026-12')).toMatchObject({ closed: false, closesAt });
    s.h.clock.set(vn('2027-01-01', '10:30'));
    expect(await s.myMonth('2026-12')).toMatchObject({ closed: true, closesAt });
  });
});
