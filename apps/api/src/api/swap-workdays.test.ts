import type { ApiError, HolidayErrorDto, SwapWorkdayAddDto, SwapWorkdayDto, TodayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { punch } from '../jobs/testing/day.js';
import { createHarness } from '../jobs/testing/harness.js';
import { loadCalendar } from '../shared/calendar.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { requestIdOf } from '../shared/model/request.js';
import { addDays, parseLocalDate } from '../shared/time.js';
import { SiteSim } from '../../tests/uat/support.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const MEMBER = 'tnm001@tenomad.test';
const HEAD = 'tnm010@tenomad.test';

/** Thứ 2 07/12/2026 09:00. Thứ 7 12/12 là ngày trong tuần này. */
async function setup(o: { swaps?: { date: string; name: string }[]; now?: Date; goLiveDate?: string } = {}) {
  const h = createHarness({
    now: o.now ?? vn('2026-12-07', '09:00'),
    ownerEmail: OWNER_EMAIL,
    ...(o.goLiveDate === undefined ? {} : { goLiveDate: parseLocalDate(o.goLiveDate) }),
  });
  h.repos.swapWorkdays.seed((o.swaps ?? []).map((x) => ({ date: parseLocalDate(x.date), name: x.name })));
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const send = (path: string, method: string) => async (body: unknown, upn = ADMIN) =>
    app.request(path, {
      method,
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const list = async (query: string, upn = ADMIN) =>
    app.request(`/api/swap-workdays${query}`, { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  const add = send('/api/swap-workdays', 'POST');
  const rename = send('/api/swap-workdays', 'PUT');
  const remove = send('/api/swap-workdays', 'DELETE');
  const addHoliday = send('/api/holidays', 'POST');
  /** Mọi Ngày làm thay trong repo gốc, theo ngày. */
  const stored = async () =>
    (await h.repos.swapWorkdays.listInRange(parseLocalDate('2000-01-01'), parseLocalDate('2099-12-31')))
      .map((x) => [x.date, x.name])
      .sort();
  const today = async (upn: string) =>
    (await (await app.request('/api/today', { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } })).json()) as TodayDto;
  return { h, app, list, add, rename, remove, addHoliday, stored, today };
}

const FORBIDDEN = { error: 'Only owner, Admin and CEO can access this page.' } satisfies ApiError;

describe('quyền', () => {
  test.each([MEMBER, HEAD])('%s (Member, Head): 403 khi xem, thêm, đổi tên, xóa; không ghi gì', async (upn) => {
    const { list, add, rename, remove, stored } = await setup({ swaps: [{ date: '2026-12-26', name: 'Làm bù' }] });
    for (const res of [
      await list('?year=2026', upn),
      await add({ date: '2026-12-19', name: 'Làm bù' }, upn),
      await rename({ date: '2026-12-26', name: 'Khác' }, upn),
      await remove({ date: '2026-12-26' }, upn),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual(FORBIDDEN);
    }
    expect(await stored()).toEqual([['2026-12-26', 'Làm bù']]);
  });

  test.each([ADMIN, CEO, OWNER_EMAIL])('%s (Admin, CEO, owner) thêm rồi xem được', async (upn) => {
    const { list, add } = await setup();
    const res = await add({ date: '2026-12-19', name: '  Làm bù cho 2/1  ' } satisfies SwapWorkdayAddDto, upn);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: '2026-12-19', name: 'Làm bù cho 2/1', editable: true } satisfies SwapWorkdayDto);
    const got = await list('?year=2026', upn);
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual([{ date: '2026-12-19', name: 'Làm bù cho 2/1', editable: true }] satisfies SwapWorkdayDto[]);
  });
});

describe('POST /api/swap-workdays: từ chối, không ghi gì', () => {
  test.each([
    ['Thứ 2', { date: '2026-12-14', name: 'Làm bù' }, { error: 'A swap workday must be a Saturday or Sunday.', field: 'dates' }],
    ['Thứ 6', { date: '2026-12-18', name: 'Làm bù' }, { error: 'A swap workday must be a Saturday or Sunday.', field: 'dates' }],
    ['tên trống', { date: '2026-12-19', name: '   ' }, { error: 'Enter a swap workday name.', field: 'name' }],
    ['tên quá 100 ký tự', { date: '2026-12-19', name: 'x'.repeat(101) }, { error: 'Swap workday name must be at most 100 characters.', field: 'name' }],
    ['thiếu ngày', { name: 'Làm bù' }, { error: 'Pick a date.', field: 'dates' }],
    ['ngày không có thật', { date: '2026-02-30', name: 'Làm bù' }, { error: 'Pick a date.', field: 'dates' }],
    // Thứ 7 31/10 trước ngày 1 tháng trước (01/11), cùng câu lỗi với Ngày lễ.
    ['trước khung sửa được', { date: '2026-10-31', name: 'Làm bù' }, { error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' }],
  ] satisfies [string, unknown, HolidayErrorDto][])('%s: 400', async (_, body, error) => {
    const { add, stored } = await setup();
    const res = await add(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([]);
  });

  test('Chủ nhật được; Thứ 7 đầu khung sửa được (07/11) được', async () => {
    const { add, stored } = await setup();
    expect((await add({ date: '2026-12-20', name: 'Làm bù CN' })).status).toBe(200);
    expect((await add({ date: '2026-11-07', name: 'Làm bù' })).status).toBe(200);
    expect(await stored()).toEqual([
      ['2026-11-07', 'Làm bù'],
      ['2026-12-20', 'Làm bù CN'],
    ]);
  });

  test('ngày đã là Ngày làm thay: 400, giữ tên cũ', async () => {
    const { add, stored } = await setup({ swaps: [{ date: '2026-12-19', name: 'Làm bù' }] });
    const res = await add({ date: '2026-12-19', name: 'Khác' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Already a swap workday: 19/12/2026.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([['2026-12-19', 'Làm bù']]);
  });

  test('ngày đã là Ngày lễ: 400 lỗi trùng, không ghi', async () => {
    const { h, add, stored } = await setup();
    h.repos.holidays.seed([{ date: parseLocalDate('2026-12-19'), name: 'Nghỉ công ty' }]);
    const res = await add({ date: '2026-12-19', name: 'Làm bù' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Already a holiday: 19/12/2026.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await stored()).toEqual([]);
  });

  test('thêm Ngày lễ trùng một Ngày làm thay: 400 lỗi trùng, không ghi ngày nào của khoảng', async () => {
    const { h, addHoliday } = await setup({ swaps: [{ date: '2026-12-19', name: 'Làm bù' }] });
    const res = await addHoliday({ from: '2026-12-18', to: '2026-12-20', name: 'Nghỉ công ty' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Already a swap workday: 19/12/2026.', field: 'dates' } satisfies HolidayErrorDto);
    expect(await h.repos.holidays.listInRange(parseLocalDate('2026-12-01'), parseLocalDate('2026-12-31'))).toEqual([]);
  });

  test('body không phải JSON object: 400', async () => {
    const { add } = await setup();
    expect((await add([])).status).toBe(400);
  });
});

test('GET trả Ngày làm thay của đúng năm, theo ngày; ngày trước khung sửa được thì editable false', async () => {
  const { list } = await setup({
    swaps: [
      { date: '2027-01-09', name: 'Năm sau' },
      { date: '2026-12-26', name: 'Làm bù 2' },
      { date: '2026-10-31', name: 'Cũ' },
      { date: '2026-12-19', name: 'Làm bù 1' },
    ],
  });
  const res = await list('?year=2026');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([
    { date: '2026-10-31', name: 'Cũ', editable: false },
    { date: '2026-12-19', name: 'Làm bù 1', editable: true },
    { date: '2026-12-26', name: 'Làm bù 2', editable: true },
  ] satisfies SwapWorkdayDto[]);
  expect((await list('?year=26')).status).toBe(400);
});

describe('PUT /api/swap-workdays: đổi tên', () => {
  test('đặt tên mới (cắt khoảng trắng), trả ngày đã đổi; danh sách thấy ngay; không tính lại công', async () => {
    const { h, list, rename } = await setup({ swaps: [{ date: '2026-12-05', name: 'Làm bù' }] });
    await h.jobs.rescanLeaves();
    const D = parseLocalDate('2026-12-05');
    const before = await h.repos.attendance.listInRange(D, D);
    expect(before.length).toBeGreaterThan(0);
    // Ghi đè mã ngày: lượt tính lại nào chạy sẽ đổi lại.
    for (const r of before) await h.repos.attendance.mutate(r.recordId, (x) => ({ ...x!, dailyCode: 'Z' }));
    const res = await rename({ date: '2026-12-05', name: '  Làm bù Tết  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: '2026-12-05', name: 'Làm bù Tết', editable: true } satisfies SwapWorkdayDto);
    expect(await (await list('?year=2026')).json()).toEqual([{ date: '2026-12-05', name: 'Làm bù Tết', editable: true }]);
    expect((await h.repos.attendance.listInRange(D, D)).map((r) => r.dailyCode)).toEqual(before.map(() => 'Z'));
  });

  test.each([
    [{ date: '2026-12-19', name: '' }, 400, { error: 'Enter a swap workday name.', field: 'name' }],
    [{ date: '2026-10-31', name: 'Mới' }, 400, { error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' }],
    [{ date: '2026-12-26', name: 'Mới' }, 404, { error: 'Not a swap workday: 26/12/2026.', field: 'dates' }],
  ] satisfies [unknown, number, HolidayErrorDto][])('%j: %i, không đổi', async (body, status, error) => {
    const { rename, stored } = await setup({
      swaps: [
        { date: '2026-10-31', name: 'Cũ' },
        { date: '2026-12-19', name: 'Làm bù' },
      ],
    });
    const res = await rename(body);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([
      ['2026-10-31', 'Cũ'],
      ['2026-12-19', 'Làm bù'],
    ]);
  });
});

describe('DELETE /api/swap-workdays: xóa', () => {
  test('xóa đúng ngày đưa vào, trả ngày đã xóa', async () => {
    const { remove, stored } = await setup({
      swaps: [
        { date: '2026-12-19', name: 'Làm bù 1' },
        { date: '2026-12-26', name: 'Làm bù 2' },
      ],
    });
    const res = await remove({ date: '2026-12-19' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: '2026-12-19' });
    expect(await stored()).toEqual([['2026-12-26', 'Làm bù 2']]);
  });

  test.each([
    [{ date: '2026-10-31' }, 400, { error: 'Days before 01/11/2026 can no longer be changed.', field: 'dates' }],
    [{ date: '2026-12-26' }, 404, { error: 'Not a swap workday: 26/12/2026.', field: 'dates' }],
    [{}, 400, { error: 'Pick a date.', field: 'dates' }],
  ] satisfies [unknown, number, HolidayErrorDto][])('%j: %i, không xóa', async (body, status, error) => {
    const { remove, stored } = await setup({
      swaps: [
        { date: '2026-10-31', name: 'Cũ' },
        { date: '2026-12-19', name: 'Làm bù' },
      ],
    });
    const res = await remove(body);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(error);
    expect(await stored()).toEqual([
      ['2026-10-31', 'Cũ'],
      ['2026-12-19', 'Làm bù'],
    ]);
  });
});

describe('Thứ 7 đã qua (05/12): thêm, xóa tính lại công ngay; không gửi thông báo nào', () => {
  const D = parseLocalDate('2026-12-05');
  /** TNM001 bấm đủ hai ca đúng giờ hôm 05/12; lượt quét đã chạy trước đó. */
  async function punched(swaps: { date: string; name: string }[] = [], before?: (h: ReturnType<typeof createHarness>) => Promise<unknown>) {
    const s = await setup({ swaps });
    await before?.(s.h);
    const tnm001 = s.h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(tnm001, D);
    await s.h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      inMorning: vn(D, '08:00'),
      outMorning: vn(D, '12:00'),
      inAfternoon: vn(D, '13:30'),
      outAfternoon: vn(D, '17:30'),
    }));
    await s.h.jobs.rescanLeaves();
    const record = (pid: string) => s.h.repos.attendance.get(recordIdOf(D, pid));
    return { ...s, record };
  }

  test('thêm: người bấm đủ được X, người không bấm thành Ro', async () => {
    const { h, add, record } = await punched();
    expect((await record('TNM001'))?.dailyCode).toBeNull();
    const sentBefore = h.recorder.sent.length;

    expect((await add({ date: '2026-12-05', name: 'Làm bù' })).status).toBe(200);

    expect((await record('TNM001'))?.dailyCode).toBe('X');
    expect((await record('TNM002'))?.dailyCode).toBe('Ro');
    expect(h.recorder.sent.length).toBe(sentBefore);
  });

  test('xóa: như thêm Ngày lễ lên ngày đã qua, mốc còn lưu nhưng không tính, ca vắng chưa quyết hết tác dụng', async () => {
    // TNM002 vắng cả ngày, ca vắng sáng chưa quyết.
    const { h, remove, record } = await punched([{ date: '2026-12-05', name: 'Làm bù' }], (h) =>
      h.repos.requests.create({
      type: 'ABSENT_SHIFT',
      personnelId: 'TNM002',
      workDate: D,
      shift: 'MORNING',
      reason: '',
      note: null,
      status: 'OPEN',
      approver: null,
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
      }),
    );
    expect((await record('TNM001'))?.dailyCode).toBe('X');
    expect(await record('TNM002')).toMatchObject({ shift1Status: 'Ro' });
    const sentBefore = h.recorder.sent.length;

    expect((await remove({ date: '2026-12-05' })).status).toBe(200);

    expect(await record('TNM001')).toMatchObject({ inMorning: vn(D, '08:00'), outAfternoon: vn(D, '17:30'), dailyCode: null, shift1Status: null });
    expect(await record('TNM002')).toMatchObject({ dailyCode: null, shift1Status: null, shift2Status: null });
    expect(h.recorder.sent.length).toBe(sentBefore);
  });

  test.each([
    ['xóa Ngày làm thay: ngày thiếu logwork chưa quyết hết tác dụng, Admin từ chối sau đó không thành vi phạm', true, []],
    ['giữ Ngày làm thay: Admin từ chối là một vi phạm', false, ['NO_LOGWORK']],
  ])('%s', async (_, deleted, violations) => {
    // TNM001 bấm đủ, không có dòng logwork: ngày thiếu logwork chưa quyết.
    const { h, remove, record } = await punched([{ date: '2026-12-05', name: 'Làm bù' }], (h) =>
      h.repos.requests.create({
        type: 'NO_LOGWORK',
        personnelId: 'TNM001',
        workDate: D,
        shift: null,
        reason: '',
        note: null,
        status: 'OPEN',
        approver: null,
        decidedBy: null,
        decidedAt: null,
        submitDeadline: null,
      }),
    );
    await h.repos.attendance.mutate(recordIdOf(D, 'TNM001'), (r) => ({ ...r!, logworkStatus: 'MISSING' }));
    const requestId = requestIdOf('NO_LOGWORK', D, 'TNM001', null);
    expect(await record('TNM001')).toMatchObject({ dailyCode: 'X', logworkStatus: 'MISSING' });
    expect((await h.repos.requests.get(requestId))?.status).toBe('OPEN');

    if (deleted) expect((await remove({ date: '2026-12-05' })).status).toBe(200);
    await new SiteSim(h).pressDecision('TNM020', requestId, 'reject');

    expect((await h.repos.requests.get(requestId))?.status).toBe('REJECTED');
    const detail = h.rules.describeDay({
      now: h.clock.now(),
      workDate: D,
      goLiveDate: h.config.goLiveDate,
      employee: h.people.find((p) => p.personnelId === 'TNM001')!,
      record: await record('TNM001'),
      leaves: [],
      calendar: await loadCalendar(h.cache, D, addDays(D, 31)),
      requests: (await h.repos.requests.listInRange(D, D)).filter((r) => r.personnelId === 'TNM001'),
      shifts: h.config.shifts,
    });
    expect(detail.dayViolations).toEqual(violations);
  });

  test('đổi tên: không gửi thông báo', async () => {
    const { h, rename } = await punched([{ date: '2026-12-05', name: 'Làm bù' }]);
    const sentBefore = h.recorder.sent.length;
    expect((await rename({ date: '2026-12-05', name: 'Làm bù Tết' })).status).toBe(200);
    expect(h.recorder.sent.length).toBe(sentBefore);
  });
});

describe('Thứ 7 của tháng trước đã chốt (còn trong khung sửa được): công vẫn tính lại ngay', () => {
  // 07/12 09:00, go-live 01/11: tháng 11 đã chốt lúc 10:30 ngày 01/12, nhưng Thứ 7 21/11 vẫn sửa được.
  const D = parseLocalDate('2026-11-21');
  async function punched(swaps: { date: string; name: string }[], dailyCode: string | null) {
    const s = await setup({ swaps, goLiveDate: '2026-11-01' });
    const tnm001 = s.h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(tnm001, D);
    await s.h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      inMorning: vn(D, '08:00'),
      outMorning: vn(D, '12:00'),
      inAfternoon: vn(D, '13:30'),
      outAfternoon: vn(D, '17:30'),
      dailyCode,
    }));
    await s.h.jobs.rescanLeaves();
    const code = async () => (await s.h.repos.attendance.get(recordIdOf(D, 'TNM001')))?.dailyCode;
    return { ...s, code };
  }

  test('thêm: ngày thành ngày làm việc, người bấm đủ được X', async () => {
    const { add, code } = await punched([], null);
    expect(await code()).toBeNull();
    expect((await add({ date: '2026-11-21', name: 'Làm bù' })).status).toBe(200);
    expect(await code()).toBe('X');
  });

  test('xóa: ngày trở về cuối tuần, không tính công', async () => {
    const { remove, code } = await punched([{ date: '2026-11-21', name: 'Làm bù' }], 'X');
    expect((await remove({ date: '2026-11-21' })).status).toBe(200);
    expect(await code()).toBeNull();
  });
});

/** Ca vắng, ngày thiếu logwork của ngày `date`: `[loại, mã NV, ca]`, theo thứ tự. */
async function requestsOn(h: ReturnType<typeof createHarness>, date: string) {
  const d = parseLocalDate(date);
  return (await h.repos.requests.listInRange(d, d)).map((r) => [r.type, r.personnelId, r.shift]).sort();
}

describe('một ngày Thứ 7 qua đồng hồ (nhảy giờ, không tua)', () => {
  const SAT = '2026-12-12';
  /** Người phải chấm công trong fixture, trừ TNM001 (bấm In sáng rồi quên Out) và TNM003 (bấm đủ, không logwork). */
  const OTHERS = ['TNM002', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];

  /**
   * Thứ 7 12/12 từ 07:00 tới 00:05 hôm sau. `swap`: Admin thêm Ngày làm thay qua API lúc 07:00; khi đó TNM001 bấm In
   * sáng rồi không bấm gì nữa, TNM003 bấm đủ 4 mốc đúng giờ và không ghi logwork. Trả Today của TNM001 lúc 08:05 và các ca
   * vắng đã có lúc 08:31.
   */
  async function runSaturday(o: { swap: boolean; leave?: string }) {
    const s = await setup({ now: vn(SAT, '07:00') });
    const { h } = s;
    if (o.leave !== undefined) {
      h.repos.leaves.seed([{ personnelId: o.leave, date: parseLocalDate(SAT), type: 'P', half: 'FULL_DAY' }]);
      await h.cache.refresh();
    }
    if (o.swap) expect((await s.add({ date: SAT, name: 'Làm bù' })).status).toBe(200);
    await h.jobs.bootstrap();
    const at = async (time: string, run?: () => Promise<unknown>) => {
      h.clock.set(vn(SAT, time));
      await run?.();
      await h.jobs.tick();
    };
    // Thứ 7 thường không có khối chấm công trên Today nên không ai bấm.
    const press = (pid: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') =>
      o.swap ? punch(h, pid, card, shift) : Promise.resolve();
    await at('08:05', async () => {
      await press('TNM001', 'CHECK_IN', 'MORNING');
      await press('TNM003', 'CHECK_IN', 'MORNING');
    });
    const today = await s.today('tnm001@tenomad.test');
    await at('08:31');
    const morningAbsent = await requestsOn(h, SAT);
    await at('12:01', () => press('TNM003', 'CHECK_OUT', 'MORNING'));
    await at('13:35', () => press('TNM003', 'CHECK_IN', 'AFTERNOON'));
    await at('14:01');
    await at('17:31', () => press('TNM003', 'CHECK_OUT', 'AFTERNOON'));
    await at('23:59');
    h.clock.set(vn('2026-12-13', '00:05'));
    await h.jobs.tick();
    const record = async (pid: string) => h.repos.attendance.get(recordIdOf(parseLocalDate(SAT), pid));
    return { ...s, today, morningAbsent, record };
  }

  test('có Ngày làm thay: Today mở hai ca, ca vắng 08:30 và 14:00, Ro khi thiếu mốc, ngày thiếu logwork', async () => {
    const { h, today, morningAbsent, record } = await runSaturday({ swap: true });

    expect(today.dayOff).toBeNull();
    expect(today.punches.map((p) => [p.view.kind, 'view' in p.view ? (p.view.view as { shift?: string }).shift : null])).toEqual([
      ['checkIn', 'MORNING'],
      ['checkOut', 'MORNING'],
      ['checkIn', 'AFTERNOON'],
      ['checkOut', 'AFTERNOON'],
    ]);
    expect(morningAbsent).toEqual(OTHERS.map((pid) => ['ABSENT_SHIFT', pid, 'MORNING']));
    expect(await requestsOn(h, SAT)).toEqual(
      [
        ...OTHERS.flatMap((pid) => [
          ['ABSENT_SHIFT', pid, 'AFTERNOON'],
          ['ABSENT_SHIFT', pid, 'MORNING'],
        ]),
        ['ABSENT_SHIFT', 'TNM001', 'AFTERNOON'],
        ['NO_LOGWORK', 'TNM003', null],
      ].sort(),
    );
    expect((await record('TNM001'))?.shift1Status).toBe('Ro');
    expect(await record('TNM003')).toMatchObject({ shift1Status: 'ON_TIME', shift2Status: 'ON_TIME', logworkStatus: 'MISSING' });
  });

  test('không có Ngày làm thay: Today là cuối tuần, không ca vắng, không bản ghi, không ngày thiếu logwork', async () => {
    const { h, today, morningAbsent } = await runSaturday({ swap: false });

    expect(today.dayOff).toEqual({ kind: 'weekend' });
    expect(today.punches).toEqual([]);
    expect(morningAbsent).toEqual([]);
    expect(await requestsOn(h, SAT)).toEqual([]);
    expect(await h.repos.attendance.listInRange(parseLocalDate(SAT), parseLocalDate(SAT))).toEqual([]);
  });

  test('Nghỉ phép import:hr ghi sau khi ngày đã qua, khoảng Thứ 6–Thứ 7: vòng quét 5 phút sau áp mã nghỉ phép cho Thứ 7', async () => {
    const { h, record } = await runSaturday({ swap: true });
    expect((await record('TNM002'))?.dailyCode).not.toBe('P');
    // import:hr không mở rộng khoảng: mỗi ngày một dòng, ghi thẳng repo gốc từ process riêng, service chỉ thấy khi làm mới cache.
    h.repos.leaves.seed(
      ['2026-12-11', SAT].map((date) => ({ personnelId: 'TNM002', date: parseLocalDate(date), type: 'P' as const, half: 'FULL_DAY' as const })),
    );
    h.clock.set(vn('2026-12-13', '00:11'));
    await h.jobs.tick();

    expect(await record('TNM002')).toMatchObject({ shift1Status: 'P', shift2Status: 'P', dailyCode: 'P' });
  });

  test('người có Nghỉ phép hôm đó: mã nghỉ phép, không ca vắng', async () => {
    const { h, record } = await runSaturday({ swap: true, leave: 'TNM002' });

    expect((await requestsOn(h, SAT)).filter(([, pid]) => pid === 'TNM002')).toEqual([]);
    expect(await record('TNM002')).toMatchObject({ shift1Status: 'P', shift2Status: 'P', dailyCode: 'P' });
  });
});
