import type { ApiError, HolidayAddDto, HolidayDeleteDto, HolidayDto, HolidayErrorDto, HolidayRenameDto, TodayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';

async function setup(holidays: { date: string; name: string }[] = [], goLiveDate?: string) {
  const h = createHarness({
    now: vn('2026-12-07', '09:00'),
    ownerEmail: OWNER_EMAIL,
    ...(goLiveDate === undefined ? {} : { goLiveDate: parseLocalDate(goLiveDate) }),
  });
  h.repos.holidays.seed(holidays.map((x) => ({ date: parseLocalDate(x.date), name: x.name })));
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const list = async (query: string, upn = ADMIN) =>
    app.request(`/api/holidays${query}`, { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  const add = async (body: unknown, upn = ADMIN) =>
    app.request('/api/holidays', {
      method: 'POST',
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const write = (method: 'PUT' | 'DELETE') => async (body: unknown, upn = ADMIN) =>
    app.request('/api/holidays', {
      method,
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const rename = write('PUT');
  const remove = write('DELETE');
  const today = async (upn: string) => app.request('/api/today', { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  /** Mọi Ngày lễ trong repo gốc, theo ngày. */
  const stored = async () =>
    (await h.repos.holidays.listInRange(parseLocalDate('2000-01-01'), parseLocalDate('2099-12-31')))
      .map((x) => [x.date, x.name])
      .sort();
  return { h, app, list, add, rename, remove, today, stored };
}

describe('quyền', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'tnm030@tenomad.test'])('%s (Member, Head, CEO) nhận 403', async (upn) => {
    const { list } = await setup([{ date: '2026-12-25', name: 'Lễ thử' }]);
    const res = await list('?year=2026', upn);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Only owner and Admin can access this page.' } satisfies ApiError);
  });

  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'tnm030@tenomad.test'])('%s (Member, Head, CEO) thêm Ngày lễ: 403, không ghi', async (upn) => {
    const { add, stored } = await setup();
    const res = await add({ from: '2026-12-25', to: '2026-12-25', name: 'Lễ thử' } satisfies HolidayAddDto, upn);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Only owner and Admin can access this page.' } satisfies ApiError);
    expect(await stored()).toEqual([]);
  });

  test('owner không có hồ sơ thêm được', async () => {
    const { add, stored } = await setup();
    expect((await add({ from: '2026-12-25', to: '2026-12-25', name: 'Lễ thử' }, OWNER_EMAIL)).status).toBe(200);
    expect(await stored()).toEqual([['2026-12-25', 'Lễ thử']]);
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

describe('POST /api/holidays: thêm Ngày lễ theo khoảng ngày', () => {
  test('mỗi ngày trong khoảng thành một Ngày lễ, kể cả thứ Bảy và Chủ nhật; trả các ngày vừa thêm', async () => {
    const { add, stored } = await setup();
    // 15/02/2027 thứ Hai tới 21/02/2027 Chủ nhật.
    const res = await add({ from: '2027-02-15', to: '2027-02-21', name: '  Tết Nguyên đán  ' } satisfies HolidayAddDto);
    expect(res.status).toBe(200);
    const days = ['2027-02-15', '2027-02-16', '2027-02-17', '2027-02-18', '2027-02-19', '2027-02-20', '2027-02-21'];
    expect(await res.json()).toEqual(days.map((date) => ({ date, name: 'Tết Nguyên đán', editable: true })) satisfies HolidayDto[]);
    expect(await stored()).toEqual(days.map((date) => [date, 'Tết Nguyên đán']));
  });

  test('from = to thêm một ngày; ngày tương lai xa không bị giới hạn', async () => {
    const { add, stored } = await setup();
    expect((await add({ from: '2035-09-02', to: '2035-09-02', name: 'Quốc khánh' })).status).toBe(200);
    expect(await stored()).toEqual([['2035-09-02', 'Quốc khánh']]);
  });

  test('khoảng 31 ngày được; 32 ngày bị từ chối', async () => {
    const { add, stored } = await setup();
    expect((await add({ from: '2027-01-01', to: '2027-01-31', name: 'Nghỉ dài' })).status).toBe(200);
    expect(await stored()).toHaveLength(31);
    const res = await add({ from: '2027-03-01', to: '2027-04-01', name: 'Nghỉ dài' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'A holiday can span at most 31 days.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toHaveLength(31);
  });

  test.each([
    [{ from: '2027-01-01', to: '2027-01-01', name: '   ' }, { error: 'Enter a holiday name.', field: 'name' }],
    [{ from: '2027-01-01', to: '2027-01-01' }, { error: 'Enter a holiday name.', field: 'name' }],
    [{ from: '2027-01-01', to: '2027-01-01', name: 'x'.repeat(101) }, { error: 'Holiday name must be at most 100 characters.', field: 'name' }],
    [{ from: '', to: '2027-01-01', name: 'Lễ' }, { error: 'Pick a start date and an end date.', field: 'dates' }],
    [{ from: '2027-02-30', to: '2027-03-01', name: 'Lễ' }, { error: 'Pick a start date and an end date.', field: 'dates' }],
    [{ from: '2027-01-01', to: 20270102, name: 'Lễ' }, { error: 'Pick a start date and an end date.', field: 'dates' }],
    [{ from: '2027-01-02', to: '2027-01-01', name: 'Lễ' }, { error: 'The end date must be on or after the start date.', field: 'dates' }],
  ] satisfies [unknown, HolidayErrorDto][])('body %j: 400 %j, không ghi', async (body, error) => {
    const { add, stored } = await setup();
    const res = await add(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([]);
  });

  test('tên đúng 100 ký tự sau khi cắt khoảng trắng: được', async () => {
    const { add } = await setup();
    expect((await add({ from: '2027-01-01', to: '2027-01-01', name: ` ${'x'.repeat(100)} ` })).status).toBe(200);
  });

  test('có ngày đã là Ngày lễ: từ chối cả khoảng, liệt kê các ngày trùng, không ghi gì', async () => {
    const { add, stored } = await setup([
      { date: '2027-02-17', name: 'Nghỉ bù' },
      { date: '2027-02-19', name: 'Nghỉ công ty' },
    ]);
    const res = await add({ from: '2027-02-15', to: '2027-02-21', name: 'Tết' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Already a holiday: 17/02/2027, 19/02/2027.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([
      ['2027-02-17', 'Nghỉ bù'],
      ['2027-02-19', 'Nghỉ công ty'],
    ]);
  });

  test('khoảng có ngày trước ngày 1 tháng trước (giờ VN): từ chối cả khoảng; bắt đầu đúng ngày 1 tháng trước thì được', async () => {
    const { add, stored } = await setup();
    const res = await add({ from: '2026-10-31', to: '2026-11-02', name: 'Lễ cũ' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([]);
    expect((await add({ from: '2026-11-01', to: '2026-11-02', name: 'Lễ cũ' })).status).toBe(200);
    expect(await stored()).toEqual([
      ['2026-11-01', 'Lễ cũ'],
      ['2026-11-02', 'Lễ cũ'],
    ]);
  });

  test('body không phải JSON object: 400', async () => {
    const { add } = await setup();
    const res = await add([1, 2]);
    expect(res.status).toBe(400);
  });

  test('ngày đã qua trong khung: tính lại công ngay, L cho mọi người kể cả người đã bấm; không gửi thông báo nào', async () => {
    const { h, add } = await setup();
    const D = parseLocalDate('2026-12-03');
    // Người đã bấm đủ hai ca hôm 03/12.
    const tnm001 = h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(tnm001, D);
    await h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      inMorning: vn(D, '08:00'),
      outMorning: vn(D, '12:00'),
      inAfternoon: vn(D, '13:30'),
      outAfternoon: vn(D, '17:30'),
    }));
    // Lượt quét đã chạy trước đó: lượt sau phải tìm ra ngày lễ mới qua so sánh, không phải tính lại toàn bộ.
    await h.jobs.rescanLeaves();
    const code = async (pid: string) => (await h.repos.attendance.get(recordIdOf(D, pid)))?.dailyCode ?? null;
    expect(await code('TNM001')).not.toBe('L');
    const sentBefore = h.recorder.sent.length;

    expect((await add({ from: '2026-12-03', to: '2026-12-03', name: 'Nghỉ công ty' })).status).toBe(200);

    for (const p of h.people.filter((x) => x.active && x.attendanceRequired)) expect([p.personnelId, await code(p.personnelId)]).toEqual([p.personnelId, 'L']);
    expect(h.recorder.sent.length).toBe(sentBefore);
  });

  test('thêm hôm nay: trang Today hiện Ngày lễ ngay', async () => {
    const { add, today } = await setup();
    expect((await add({ from: '2026-12-07', to: '2026-12-08', name: 'Nghỉ công ty' })).status).toBe(200);
    const page = (await (await today('tnm001@tenomad.test')).json()) as TodayDto;
    expect(page.dayOff).toEqual({ kind: 'holiday', name: 'Nghỉ công ty' });
  });
});

describe('PUT /api/holidays: đổi tên Ngày lễ', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'tnm030@tenomad.test'])('%s (Member, Head, CEO): 403, không đổi', async (upn) => {
    const { rename, stored } = await setup([{ date: '2026-12-31', name: 'Tất niên' }]);
    const res = await rename({ dates: ['2026-12-31'], name: 'Cuối năm' } satisfies HolidayRenameDto, upn);
    expect(res.status).toBe(403);
    expect(await stored()).toEqual([['2026-12-31', 'Tất niên']]);
  });

  test('đặt tên mới (cắt khoảng trắng) cho mọi ngày đưa vào; trả các ngày đã đổi; ngày khác giữ tên', async () => {
    const { rename, stored } = await setup([
      { date: '2027-02-16', name: 'Tet' },
      { date: '2027-02-17', name: 'Tet' },
      { date: '2027-02-18', name: 'Tet' },
    ]);
    const res = await rename({ dates: ['2027-02-17', '2027-02-16'], name: '  Tết  ' } satisfies HolidayRenameDto);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { date: '2027-02-16', name: 'Tết', editable: true },
      { date: '2027-02-17', name: 'Tết', editable: true },
    ] satisfies HolidayDto[]);
    expect(await stored()).toEqual([
      ['2027-02-16', 'Tết'],
      ['2027-02-17', 'Tết'],
      ['2027-02-18', 'Tet'],
    ]);
  });

  test('đổi tên ngày đã qua không tính lại công', async () => {
    const { h, add, rename } = await setup();
    await h.jobs.rescanLeaves();
    expect((await add({ from: '2026-12-03', to: '2026-12-03', name: 'Nghỉ công ty' })).status).toBe(200);
    const D = parseLocalDate('2026-12-03');
    const before = await h.repos.attendance.listInRange(D, D);
    expect(before.length).toBeGreaterThan(0);
    // Ghi đè mã ngày: lượt tính lại nào chạy sẽ đưa về L.
    for (const r of before) await h.repos.attendance.mutate(r.recordId, (x) => ({ ...x!, dailyCode: 'X' }));
    expect((await rename({ dates: ['2026-12-03'], name: 'Nghỉ bù' })).status).toBe(200);
    expect((await h.repos.attendance.listInRange(D, D)).map((r) => r.dailyCode)).toEqual(before.map(() => 'X'));
  });

  test.each([
    [{ dates: ['2027-01-01'], name: '  ' }, { error: 'Enter a holiday name.', field: 'name' }],
    [{ dates: ['2027-01-01'], name: 'x'.repeat(101) }, { error: 'Holiday name must be at most 100 characters.', field: 'name' }],
    [{ dates: [], name: 'Lễ' }, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{ dates: '2027-01-01', name: 'Lễ' }, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{ dates: ['2027-01-01', '2027-02-30'], name: 'Lễ' }, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{ dates: ['2026-10-31', '2027-01-01'], name: 'Lễ' }, { error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' }],
  ] satisfies [unknown, HolidayErrorDto][])('body %j: 400 %j, không đổi', async (body, error) => {
    const { rename, stored } = await setup([
      { date: '2026-10-31', name: 'Lễ cũ' },
      { date: '2027-01-01', name: 'Tết Dương lịch' },
    ]);
    const res = await rename(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([
      ['2026-10-31', 'Lễ cũ'],
      ['2027-01-01', 'Tết Dương lịch'],
    ]);
  });

  test('có ngày không phải Ngày lễ: 404 liệt kê các ngày đó, không đổi ngày nào', async () => {
    const { rename, stored } = await setup([{ date: '2027-01-01', name: 'Tết Dương lịch' }]);
    const res = await rename({ dates: ['2027-01-01', '2027-01-03', '2027-01-02'], name: 'Năm mới' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not a holiday: 02/01/2027, 03/01/2027.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([['2027-01-01', 'Tết Dương lịch']]);
  });
});

describe('DELETE /api/holidays: xóa Ngày lễ', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'tnm030@tenomad.test'])('%s (Member, Head, CEO): 403, không xóa', async (upn) => {
    const { remove, stored } = await setup([{ date: '2026-12-31', name: 'Tất niên' }]);
    const res = await remove({ dates: ['2026-12-31'] } satisfies HolidayDeleteDto, upn);
    expect(res.status).toBe(403);
    expect(await stored()).toEqual([['2026-12-31', 'Tất niên']]);
  });

  test('xóa đúng các ngày đưa vào, trả các ngày đã xóa; ngày khác còn nguyên', async () => {
    const { remove, stored } = await setup([
      { date: '2027-02-16', name: 'Tết' },
      { date: '2027-02-17', name: 'Tết' },
      { date: '2027-02-18', name: 'Tết' },
    ]);
    const res = await remove({ dates: ['2027-02-17'] } satisfies HolidayDeleteDto);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ dates: ['2027-02-17'] } satisfies HolidayDeleteDto);
    expect(await stored()).toEqual([
      ['2027-02-16', 'Tết'],
      ['2027-02-18', 'Tết'],
    ]);
  });

  test.each([
    [{ dates: [] }, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{}, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{ dates: ['2027-01-01', 20270102] }, { error: 'Pick at least one holiday.', field: 'dates' }],
    [{ dates: ['2026-10-31', '2027-01-01'] }, { error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' }],
  ] satisfies [unknown, HolidayErrorDto][])('body %j: 400 %j, không xóa', async (body, error) => {
    const { remove, stored } = await setup([
      { date: '2026-10-31', name: 'Lễ cũ' },
      { date: '2027-01-01', name: 'Tết Dương lịch' },
    ]);
    const res = await remove(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([
      ['2026-10-31', 'Lễ cũ'],
      ['2027-01-01', 'Tết Dương lịch'],
    ]);
  });

  test('có ngày không phải Ngày lễ: 404 liệt kê các ngày đó, không xóa ngày nào', async () => {
    const { remove, stored } = await setup([{ date: '2027-01-01', name: 'Tết Dương lịch' }]);
    const res = await remove({ dates: ['2027-01-02', '2027-01-01'] });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not a holiday: 02/01/2027.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([['2027-01-01', 'Tết Dương lịch']]);
  });

  test('ngày đã qua trong khung: tính lại công ngay, ngày trở về cách tính thường; không gửi thông báo nào', async () => {
    const { h, add, remove } = await setup();
    const D = parseLocalDate('2026-12-03');
    // TNM001 bấm đủ hai ca đúng giờ hôm 03/12.
    const tnm001 = h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(tnm001, D);
    await h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      inMorning: vn(D, '08:00'),
      outMorning: vn(D, '12:00'),
      inAfternoon: vn(D, '13:30'),
      outAfternoon: vn(D, '17:30'),
    }));
    await h.jobs.rescanLeaves();
    const code = async (pid: string) => (await h.repos.attendance.get(recordIdOf(D, pid)))?.dailyCode ?? null;
    expect((await add({ from: '2026-12-03', to: '2026-12-03', name: 'Nghỉ công ty' })).status).toBe(200);
    expect(await code('TNM001')).toBe('L');
    const sentBefore = h.recorder.sent.length;

    expect((await remove({ dates: ['2026-12-03'] })).status).toBe(200);

    expect(await code('TNM001')).toBe('X');
    expect(h.recorder.sent.length).toBe(sentBefore);
  });
});

describe('ngày của tháng trước đã chốt (còn trong khung sửa được): công vẫn tính lại ngay', () => {
  // 07/12 09:00, go-live 01/11: tháng 11 đã chốt lúc 10:30 ngày 01/12, nhưng 20/11 (thứ Sáu) vẫn sửa được.
  const D = parseLocalDate('2026-11-20');
  const punched = async (h: Awaited<ReturnType<typeof setup>>['h'], dailyCode?: string) => {
    const tnm001 = h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(tnm001, D);
    await h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      inMorning: vn(D, '08:00'),
      outMorning: vn(D, '12:00'),
      inAfternoon: vn(D, '13:30'),
      outAfternoon: vn(D, '17:30'),
      ...(dailyCode === undefined ? {} : { dailyCode }),
    }));
  };

  test('thêm: ngày thành L', async () => {
    const { h, add } = await setup([], '2026-11-01');
    await punched(h);
    await h.jobs.rescanLeaves();
    expect((await add({ from: '2026-11-20', to: '2026-11-20', name: 'Nghỉ công ty' })).status).toBe(200);
    expect((await h.repos.attendance.get(recordIdOf(D, 'TNM001')))?.dailyCode).toBe('L');
  });

  test('xóa: ngày trở về cách tính thường', async () => {
    const { h, remove } = await setup([{ date: '2026-11-20', name: 'Nghỉ công ty' }], '2026-11-01');
    await punched(h, 'L');
    await h.jobs.rescanLeaves();
    expect((await remove({ dates: ['2026-11-20'] })).status).toBe(200);
    expect((await h.repos.attendance.get(recordIdOf(D, 'TNM001')))?.dailyCode).toBe('X');
  });
});
