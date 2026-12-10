// Trang Overview (#203, #204): quyền xem, phạm vi và phần đầu trang. Mỗi khối có file test riêng.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { ADMIN, CEO, DAY, HEAD, MEMBER, OWNER, overviewSetup } from './testing.js';

describe('GET /api/overview: ai xem được', () => {
  test('Member và Head không có Unit nhận 403', async () => {
    const noUnitHead = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM010' ? { ...e, unit: null } : e));
    const s = overviewSetup('09:00', { employees: noUnitHead });
    expect((await s.get('/api/overview', MEMBER)).status).toBe(403);
    expect((await s.get('/api/overview', HEAD)).status).toBe(403);
  });

  test('Admin, CEO và owner không có hồ sơ xem toàn công ty; Head xem Unit mình', async () => {
    const s = overviewSetup('09:00');
    for (const upn of [ADMIN, CEO, OWNER]) {
      expect(await s.overview(upn)).toMatchObject({ date: DAY, unit: null });
    }
    expect(await s.overview(HEAD)).toMatchObject({ date: DAY, unit: 'Ocean' });
  });

  test('luôn là hôm nay theo giờ VN, kèm giờ server dựng dữ liệu', async () => {
    // 23:30 UTC ngày 07/12 là 06:30 sáng 08/12 giờ VN.
    const s = overviewSetup('06:30', { date: '2026-12-08' });
    const o = await s.overview();
    expect(o.date).toBe('2026-12-08');
    expect(o.generatedAt).toBe(vn('2026-12-08', '06:30').toISOString());
  });
});
