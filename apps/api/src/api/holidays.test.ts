import type { ApiError, HolidayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';

async function setup(holidays: { date: string; name: string }[] = []) {
  const h = createHarness({ now: vn('2026-12-07', '09:00'), ownerEmail: OWNER_EMAIL });
  h.repos.holidays.seed(holidays.map((x) => ({ date: parseLocalDate(x.date), name: x.name })));
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const list = async (query: string, upn = ADMIN) =>
    app.request(`/api/holidays${query}`, { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  return { h, list };
}

describe('quyền', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'tnm030@tenomad.test'])('%s (Member, Head, CEO) nhận 403', async (upn) => {
    const { list } = await setup([{ date: '2026-12-25', name: 'Lễ thử' }]);
    const res = await list('?year=2026', upn);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Only owner and Admin can access this page.' } satisfies ApiError);
  });

  test('Admin và owner không có hồ sơ xem được', async () => {
    const { list } = await setup();
    expect((await list('?year=2026', ADMIN)).status).toBe(200);
    expect((await list('?year=2026', OWNER_EMAIL)).status).toBe(200);
  });
});

test('GET trả Ngày lễ của đúng năm, theo ngày, mỗi ngày { date, name, editable }', async () => {
  const { list } = await setup([
    { date: '2027-01-01', name: 'Tết Dương lịch' },
    { date: '2026-12-31', name: 'Tất niên' },
    { date: '2026-09-02', name: 'Quốc khánh' },
    { date: '2026-09-01', name: 'Quốc khánh' },
    { date: '2025-12-31', name: 'Tất niên' },
  ]);
  const res = await list('?year=2026');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([
    { date: '2026-09-01', name: 'Quốc khánh', editable: false },
    { date: '2026-09-02', name: 'Quốc khánh', editable: false },
    { date: '2026-12-31', name: 'Tất niên', editable: true },
  ] satisfies HolidayDto[]);
});

test('năm không có Ngày lễ: danh sách rỗng', async () => {
  const { list } = await setup([{ date: '2026-12-31', name: 'Tất niên' }]);
  const res = await list('?year=2028');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([]);
});

test.each(['', '?year=', '?year=2026abc', '?year=26', '?year=0050', '?year=99999'])('năm thiếu hoặc sai (%s): 400', async (query) => {
  const { list } = await setup();
  const res = await list(query);
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'Year must be in YYYY format, e.g. 2026.' } satisfies ApiError);
});

describe('editable: từ ngày 1 tháng trước (giờ VN) trở đi', () => {
  const editable = async (now: Date, dates: string[]) => {
    const { h, list } = await setup(dates.map((date) => ({ date, name: 'Lễ thử' })));
    h.clock.set(now);
    const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
    const out: Record<string, boolean> = {};
    for (const y of years) for (const d of (await (await list(`?year=${y}`)).json()) as HolidayDto[]) out[d.date] = d.editable;
    return out;
  };

  test('00:00 ngày 01/12 giờ VN (vẫn là 30/11 theo UTC): 31/10 khóa, 01/11 sửa được', async () => {
    expect(await editable(vn('2026-12-01', '00:00'), ['2026-10-31', '2026-11-01', '2027-01-01'])).toEqual({
      '2026-10-31': false,
      '2026-11-01': true,
      '2027-01-01': true,
    });
  });

  test('23:59 ngày 30/11 giờ VN: 30/09 khóa, 01/10 sửa được', async () => {
    expect(await editable(vn('2026-11-30', '23:59'), ['2026-09-30', '2026-10-01'])).toEqual({
      '2026-09-30': false,
      '2026-10-01': true,
    });
  });

  test('tháng 1: mốc là 01/12 năm trước', async () => {
    expect(await editable(vn('2027-01-15', '09:00'), ['2026-11-30', '2026-12-01'])).toEqual({
      '2026-11-30': false,
      '2026-12-01': true,
    });
  });
});
