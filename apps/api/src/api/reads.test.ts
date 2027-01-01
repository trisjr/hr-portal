import type {
  AdminEmployeeOptionDto,
  ApprovalListDto,
  ApprovalViewDto,
  LogworkMonthDto,
  LogworkPersonDto,
  ReportDto,
  TodayDto,
  ViewDto,
} from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { LABELS } from '../reports/labels.js';
import { formatDate } from '../shared/format.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import type { HrRequest } from '../shared/model/request.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);
const MEMBER = 'tnm001@tenomad.test';
const MEMBER_C = 'tnm003@tenomad.test';
const HEAD = 'tnm010@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const STRANGER = 'la@tenomad.test';

function setup(at = '09:00', employees = FIXTURE_EMPLOYEES, ownerEmail = OWNER_EMAIL) {
  const h = createHarness({ now: vn(DAY, at), employees, ownerEmail });
  const deps = h.siteDeps;
  const app = createApi(deps);
  const get = async (path: string, upn = MEMBER) =>
    app.request(path, { headers: { Cookie: await sessionCookie(deps, upn) } });
  const seed = (id: string, patch: Partial<AttendanceRecord>) => {
    const base = emptyRecord(h.people.find((p) => p.personnelId === id)!, D);
    return h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
  };
  const seedMissingOut = () =>
    seed('TNM001', { inMorning: vn(DAY, '08:00'), inAfternoon: vn(DAY, '13:30'), outAfternoon: vn(DAY, '17:30') });
  const newRequest = (patch: Partial<Omit<HrRequest, 'requestId' | 'createdAt'>> = {}) =>
    h.repos.requests.create({
      type: 'MISSING_PUNCH',
      personnelId: 'TNM001',
      workDate: D,
      shift: 'MORNING',
      reason: 'Quên bấm',
      note: null,
      status: 'OPEN',
      approver: 'TNM010',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
      ...patch,
    });
  return { h, get, seed, seedMissingOut, newRequest };
}

/** Ảnh chụp các store mà một request GET không được đổi. */
async function stored(h: ReturnType<typeof createHarness>) {
  return {
    attendance: await h.repos.attendance.listInRange(D, D),
    requests: await h.repos.requests.listInRange(D, D),
    logs: await h.repos.logs.listInRange(D, D),
  };
}

const SANG = encodeURIComponent('MORNING');

describe('mọi route đọc yêu cầu phiên', () => {
  test.each([
    '/api/today',
    '/api/approvals',
    '/api/approvals/x',
    `/api/reports/ngay/${DAY}`,
    '/api/logwork/2026-12',
    '/api/logwork-people',
    '/api/admin/employees',
  ])('%s không có phiên: 401', async (path) => {
    const { h } = setup();
    const app = createApi(h.siteDeps);
    expect((await app.request(path)).status).toBe(401);
  });
});

describe('GET /api/logwork/:month', () => {
  test('tháng sai định dạng: 404', async () => {
    const { get } = setup();
    for (const month of ['2026-13', '2026-1', '202612', 'abc']) expect((await get(`/api/logwork/${month}`)).status).toBe(404);
  });

  test('người không nhận ra (owner, UPN lạ): 403', async () => {
    const { get } = setup();
    for (const upn of [OWNER_EMAIL, STRANGER]) expect((await get('/api/logwork/2026-12', upn)).status).toBe(403);
  });

  test('Member đọc logwork người khác: 403; đọc của chính mình qua person: 200', async () => {
    const { get } = setup();
    expect((await get('/api/logwork/2026-12?person=TNM003', MEMBER)).status).toBe(403);
    const own = await get('/api/logwork/2026-12?person=TNM001', MEMBER);
    expect(own.status).toBe(200);
    expect(((await own.json()) as LogworkMonthDto).person).toEqual({ personnelId: 'TNM001', fullName: 'Nguyễn Văn A' });
  });

  test('Head đọc người cùng Unit; người Unit khác hay không có Unit: 403', async () => {
    const { get } = setup();
    const same = await get('/api/logwork/2026-12?person=TNM001', HEAD);
    expect(same.status).toBe(200);
    expect(((await same.json()) as LogworkMonthDto).person.personnelId).toBe('TNM001');
    for (const id of ['TNM003', 'TNM011', 'TNM002', 'TNM020']) {
      const res = await get(`/api/logwork/2026-12?person=${id}`, HEAD);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "You do not have permission to view this person's logwork." });
    }
  });

  test('Admin và CEO đọc bất kỳ ai', async () => {
    const { get } = setup();
    for (const upn of [ADMIN, CEO]) {
      for (const id of ['TNM001', 'TNM003', 'TNM010', 'TNM021']) {
        const res = await get(`/api/logwork/2026-12?person=${id}`, upn);
        expect(res.status).toBe(200);
        expect(((await res.json()) as LogworkMonthDto).person.personnelId).toBe(id);
      }
    }
  });

  test('person không có trong danh sách nhân viên: 404', async () => {
    const { get } = setup();
    expect((await get('/api/logwork/2026-12?person=TNM999', ADMIN)).status).toBe(404);
  });
});

describe('GET /api/logwork-people', () => {
  const ids = async (res: Response) => ((await res.json()) as LogworkPersonDto[]).map((p) => p.personnelId);

  test('người được đọc và đang làm, kèm chính người xem; sắp theo mã', async () => {
    const { get } = setup('09:00');
    expect(await ids(await get('/api/logwork-people', MEMBER))).toEqual(['TNM001']);
    expect(await ids(await get('/api/logwork-people', HEAD))).toEqual(['TNM001', 'TNM010']);
    const everyone = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021', 'TNM030'];
    expect(await ids(await get('/api/logwork-people', ADMIN))).toEqual(everyone);
    expect(await ids(await get('/api/logwork-people', CEO))).toEqual(everyone);
  });

  test('nhãn có mã, tên và Unit', async () => {
    const { get } = setup('09:00');
    expect(await (await get('/api/logwork-people', HEAD)).json()).toEqual([
      { personnelId: 'TNM001', label: 'TNM001 - Nguyễn Văn A (Ocean)' },
      { personnelId: 'TNM010', label: 'TNM010 - Phạm Head Ocean (Ocean)' },
    ]);
  });

  test('người không nhận ra: 403', async () => {
    const { get } = setup();
    expect((await get('/api/logwork-people', STRANGER)).status).toBe(403);
  });
});

describe('GET /api/today', () => {
  test('TNM001 lúc 09:00: bốn thẻ chấm công, check-in sáng đang mở', async () => {
    const { get } = setup();
    const res = await get('/api/today');
    expect(res.status).toBe(200);
    const today = (await res.json()) as TodayDto;
    expect(today.punches.map((p) => p.view.kind)).toEqual(['checkIn', 'checkOut', 'checkIn', 'checkOut']);
    const first = today.punches[0]!.view;
    expect(first.kind === 'checkIn' && first.view).toMatchObject({
      personnelId: 'TNM001',
      workDate: DAY,
      shift: 'MORNING',
      state: { kind: 'open' },
    });
    expect(today).not.toHaveProperty('todo');
    expect(today.pending).toEqual([]);
  });

  test('notOpen: khung chưa mở là thẻ notOpen kèm giờ mở, khung đang mở thì không', async () => {
    const opens = async (at: string) => {
      const { get } = setup(at);
      const today = (await (await get('/api/today')).json()) as TodayDto;
      return today.punches.map(({ view: v }) =>
        (v.kind === 'checkIn' || v.kind === 'checkOut') && v.view.state.kind === 'notOpen' ? v.view.state.opensAt : null,
      );
    };
    // 07:44: Check-in sáng chưa mở (Khung bấm In mở 07:45); Check-in chiều mở 13:15; các khung Out mở lúc hết ca.
    expect(await opens('07:44')).toEqual([
      vn(DAY, '07:45').toISOString(),
      vn(DAY, '12:00').toISOString(),
      vn(DAY, '13:15').toISOString(),
      vn(DAY, '17:30').toISOString(),
    ]);
    // Từ 07:45: Check-in sáng đã mở -> không còn notOpen; các khung sau vẫn chưa mở.
    expect(await opens('07:45')).toEqual([
      null,
      vn(DAY, '12:00').toISOString(),
      vn(DAY, '13:15').toISOString(),
      vn(DAY, '17:30').toISOString(),
    ]);
    // 08:05: như 07:45.
    expect(await opens('08:05')).toEqual([
      null,
      vn(DAY, '12:00').toISOString(),
      vn(DAY, '13:15').toISOString(),
      vn(DAY, '17:30').toISOString(),
    ]);
    // 09:00: như 08:05.
    expect((await opens('09:00'))[0]).toBeNull();
  });

  test('mỗi thẻ chỉ có view, kể cả thẻ notOpen', async () => {
    const { get } = setup('07:44');
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.punches).toHaveLength(4);
    for (const p of today.punches) expect(Object.keys(p)).toEqual(['view']);
  });

  test('ca sáng đã có In, trước 12:00: thẻ Check-out sáng là Out sớm (early, hết ca 12:00), không phải notOpen', async () => {
    const { get, seed } = setup('10:00');
    await seed('TNM001', { inMorning: vn(DAY, '08:00') });
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.punches[1]).toEqual({
      view: {
        kind: 'checkOut',
        view: {
          personnelId: 'TNM001',
          workDate: DAY,
          shift: 'MORNING',
          logworkEditor: null,
          state: { kind: 'early', endsAt: vn(DAY, '12:00').toISOString() },
        },
      },
    });
  });

  const pendingOf = async (get: ReturnType<typeof setup>['get'], upn?: string) =>
    ((await (await get('/api/today', upn)).json()) as TodayDto).pending;

  test('Head và Member: pending luôn rỗng, kể cả đơn cũ còn giao cho họ; CEO thấy mọi đơn còn mở như Admin', async () => {
    const { get, newRequest } = setup();
    await newRequest({ approver: 'TNM011' });
    await newRequest({ personnelId: 'TNM020', type: 'NO_LOGWORK', shift: null, approver: 'TNM030' });
    for (const upn of [HEAD, MEMBER]) expect(await pendingOf(get, upn)).toEqual([]);
    expect((await pendingOf(get, CEO)).map((p) => p.requesterName).sort()).toEqual(['Hoàng Admin 1', 'Nguyễn Văn A']);
  });

  test('pending xếp đơn chờ lâu nhất trước', async () => {
    const { h, get, newRequest } = setup();
    // Thứ tự tạo và ngày công cùng chiều, thời điểm nộp thì ngược lại.
    h.clock.set(vn(DAY, '09:30'));
    const later = await newRequest({ workDate: parseLocalDate('2026-12-04') });
    h.clock.set(vn(DAY, '09:00'));
    const earlier = await newRequest();
    expect((await pendingOf(get, ADMIN)).map((p) => p.requestId)).toEqual([earlier.requestId, later.requestId]);
  });

  test('pending: người nộp không có trong danh sách nhân viên thì tên là mã nhân viên', async () => {
    const { get, newRequest } = setup();
    const request = await newRequest({ personnelId: 'TNM999' });
    expect(await pendingOf(get, ADMIN)).toEqual([
      { requestId: request.requestId, requesterName: 'TNM999', type: 'MISSING_PUNCH', date: DAY, shift: 'MORNING' },
    ]);
  });

  test('người không nhận ra (owner, UPN lạ): trang trống, không lỗi', async () => {
    const { get } = setup();
    for (const upn of [OWNER_EMAIL, STRANGER]) {
      const res = await get('/api/today', upn);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ punches: [], pending: [] });
    }
  });

  test('shifts theo cấu hình ca, now là giờ server', async () => {
    const { get } = setup('13:40');
    for (const upn of [MEMBER, OWNER_EMAIL]) {
      const today = (await (await get('/api/today', upn)).json()) as TodayDto;
      expect(today.shifts).toEqual({ morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } });
      expect(today.now).toBe(vn(DAY, '13:40').toISOString());
    }
  });

  test('không lộ trường nhân viên ngoài hợp đồng', async () => {
    const { get } = setup();
    const text = await (await get('/api/today')).text();
    expect(text).not.toContain('@tenomad.test');
    expect(text).not.toContain('clickUp');
  });

  test('GET không ghi dữ liệu', async () => {
    const { h, get } = setup('08:05');
    await get('/api/today');
    expect(await stored(h)).toEqual({ attendance: [], requests: [], logs: [] });
  });

  test('17:35 Check-out chiều đang mở, chưa có dòng logwork: state open, form logwork rỗng', async () => {
    const { get } = setup('17:35');
    const today = (await (await get('/api/today')).json()) as TodayDto;
    const last = today.punches[3]!.view;
    expect(last.kind === 'checkOut' && last.view).toMatchObject({ shift: 'AFTERNOON', logworkEditor: { entries: [] }, state: { kind: 'open' } });
  });

  test('nghỉ phép ca Sáng: chỉ có khối ca chiều', async () => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'MORNING' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.punches.map((p) => p.view.kind === 'checkIn' || p.view.kind === 'checkOut' ? p.view.view.shift : null)).toEqual([
      'AFTERNOON',
      'AFTERNOON',
    ]);
  });

  test('nghỉ cả ngày hoặc cuối tuần: không có thẻ chấm công', async () => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' }]);
    await h.cache.refresh();
    expect(((await (await get('/api/today')).json()) as TodayDto).punches).toEqual([]);
    const weekend = createHarness({ now: vn('2026-12-06', '09:00'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
    const res = await createApi(weekend.siteDeps).request('/api/today', {
      headers: { Cookie: await sessionCookie(weekend.siteDeps, MEMBER) },
    });
    expect(((await res.json()) as TodayDto).punches).toEqual([]);
  });

  test('ngày lễ: dayOff là ngày lễ kèm tên, không có thẻ chấm công', async () => {
    const { h, get } = setup('08:05');
    h.repos.holidays.seed([{ date: D, name: 'Giỗ Tổ' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toEqual({ kind: 'holiday', name: 'Giỗ Tổ' });
    expect(today.shiftsOnLeave).toEqual([]);
    expect(today.punches).toEqual([]);
  });

  test('ngày làm việc bình thường: dayOff null, không ca nào nghỉ', async () => {
    const { get } = setup('08:05');
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toBeNull();
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test('Chủ nhật: dayOff là cuối tuần', async () => {
    const weekend = createHarness({ now: vn('2026-12-06', '09:00'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
    const res = await createApi(weekend.siteDeps).request('/api/today', {
      headers: { Cookie: await sessionCookie(weekend.siteDeps, MEMBER) },
    });
    const today = (await res.json()) as TodayDto;
    expect(today.dayOff).toEqual({ kind: 'weekend' });
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test.each(['P', 'Ô', 'KL'] as const)('nghỉ cả ngày loại %s: dayOff là nghỉ phép kèm loại', async (type) => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type, half: 'FULL_DAY' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toEqual({ kind: 'leave', type });
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test.each([
    ['P', 'MORNING'],
    ['Ô', 'AFTERNOON'],
    ['KL', 'MORNING'],
  ] as const)('nghỉ nửa ngày loại %s ca %s: shiftsOnLeave có ca đó, dayOff null', async (type, shift) => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type, half: shift }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toBeNull();
    expect(today.shiftsOnLeave).toEqual([{ shift, type }]);
  });

  test('nghỉ hai nửa ngày khác loại: cả hai ca trong shiftsOnLeave, theo thứ tự ca', async () => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([
      { personnelId: 'TNM001', date: D, type: 'KL', half: 'AFTERNOON' },
      { personnelId: 'TNM001', date: D, type: 'P', half: 'MORNING' },
    ]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.shiftsOnLeave).toEqual([
      { shift: 'MORNING', type: 'P' },
      { shift: 'AFTERNOON', type: 'KL' },
    ]);
    expect(today.punches).toEqual([]);
  });

  test('nghỉ phép của người khác không tính cho người xem', async () => {
    const { h, get } = setup('08:05');
    h.repos.leaves.seed([
      { personnelId: 'TNM003', date: D, type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM003', date: D, type: 'Ô', half: 'MORNING' },
    ]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toBeNull();
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test('ngày lễ trùng nghỉ phép: ngày lễ thắng', async () => {
    const { h, get } = setup('08:05');
    h.repos.holidays.seed([{ date: D, name: 'Giỗ Tổ' }]);
    h.repos.leaves.seed([
      { personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: D, type: 'Ô', half: 'MORNING' },
    ]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toEqual({ kind: 'holiday', name: 'Giỗ Tổ' });
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test('không phải chấm công hôm nay: dayOff null kể cả ngày lễ và nghỉ phép', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, attendanceRequired: false } : e));
    const { h, get } = setup('08:05', employees);
    h.repos.holidays.seed([{ date: D, name: 'Giỗ Tổ' }]);
    h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'Ô', half: 'MORNING' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.dayOff).toBeNull();
    expect(today.shiftsOnLeave).toEqual([]);
  });

  test('không phải chấm công hôm nay: không có đợt nghỉ, vẫn có Ngày lễ sắp tới', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, attendanceRequired: false } : e));
    const { h, get } = setup('08:05', employees);
    h.repos.holidays.seed([{ date: parseLocalDate('2026-12-31'), name: 'Tất niên' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.timeOff).toBeNull();
    expect(today.holidays).toEqual([{ date: '2026-12-31', name: 'Tất niên' }]);
  });

  test('ngày lễ Thứ 2: đợt nghỉ gồm cuối tuần liền trước và giờ vào ca Thứ 3; Ngày lễ từ hôm nay, xếp theo ngày', async () => {
    const { h, get } = setup('08:05');
    h.repos.holidays.seed([
      { date: parseLocalDate('2027-02-05'), name: 'Tết Nguyên Đán' },
      { date: D, name: 'Giỗ Tổ' },
      { date: parseLocalDate('2026-12-02'), name: 'Đã qua' },
    ]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.timeOff).toEqual({
      from: '2026-12-05',
      to: DAY,
      ahead: [{ from: DAY, to: DAY, reason: { kind: 'holiday', name: 'Giỗ Tổ' } }],
      next: {
        startsAt: vn('2026-12-08', '08:00').toISOString(),
        checkInOpensAt: vn('2026-12-08', '07:45').toISOString(),
        shifts: ['MORNING', 'AFTERNOON'],
      },
    });
    expect(today.holidays).toEqual([
      { date: DAY, name: 'Giỗ Tổ' },
      { date: '2027-02-05', name: 'Tết Nguyên Đán' },
    ]);
  });

  test('đợt nghỉ: các đoạn cùng lý do từ hôm nay (ngày lễ, nghỉ phép, cuối tuần), ngày đi làm lại chỉ còn ca chiều', async () => {
    const { h, get } = setup('08:05');
    const day = (dd: string) => parseLocalDate(`2026-12-${dd}`);
    h.repos.holidays.seed([
      { date: D, name: 'Giỗ Tổ' },
      { date: day('08'), name: 'Giỗ Tổ' },
    ]);
    h.repos.leaves.seed([
      { personnelId: 'TNM001', date: day('09'), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: day('10'), type: 'P', half: 'MORNING' },
      { personnelId: 'TNM001', date: day('10'), type: 'KL', half: 'AFTERNOON' },
      { personnelId: 'TNM001', date: day('11'), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: day('14'), type: 'P', half: 'MORNING' },
    ]);
    await h.cache.refresh();
    const { timeOff } = (await (await get('/api/today')).json()) as TodayDto;
    expect(timeOff!.ahead).toEqual([
      { from: DAY, to: '2026-12-08', reason: { kind: 'holiday', name: 'Giỗ Tổ' } },
      { from: '2026-12-09', to: '2026-12-09', reason: { kind: 'leave', types: ['P'] } },
      { from: '2026-12-10', to: '2026-12-10', reason: { kind: 'leave', types: ['P', 'KL'] } },
      { from: '2026-12-11', to: '2026-12-11', reason: { kind: 'leave', types: ['P'] } },
      { from: '2026-12-12', to: '2026-12-13', reason: { kind: 'weekend' } },
    ]);
    expect(timeOff!.next).toEqual({
      startsAt: vn('2026-12-14', '13:30').toISOString(),
      checkInOpensAt: vn('2026-12-14', '13:15').toISOString(),
      shifts: ['AFTERNOON'],
    });
  });

  test('ngày có ca: không gửi đợt nghỉ và Ngày lễ sắp tới', async () => {
    const { h, get } = setup('08:05');
    h.repos.holidays.seed([{ date: parseLocalDate('2026-12-31'), name: 'Tất niên' }]);
    await h.cache.refresh();
    const today = (await (await get('/api/today')).json()) as TodayDto;
    expect(today.timeOff).toBeNull();
    expect(today.holidays).toEqual([]);
  });

  test('Admin: pending có mọi đơn còn mở (cả Tạm hoãn) của người khác, kể cả Admin kia; không có đơn của chính mình', async () => {
    const { h, get, newRequest } = setup();
    const grace = await newRequest({ type: 'LATE_GRACE', approver: 'TNM020' });
    const head = await newRequest({ personnelId: 'TNM010', approver: 'TNM021' });
    const otherAdmin = await newRequest({ personnelId: 'TNM021', approver: 'TNM030' });
    await newRequest({ personnelId: 'TNM020', type: 'NO_LOGWORK', shift: null });
    await h.repos.requests.mutate(head.requestId, (r) => ({ ...r, status: 'PENDING', decidedBy: 'TNM021', decidedAt: vn(DAY, '09:00') }));
    expect((await pendingOf(get, ADMIN)).map((p) => [p.requestId, p.requesterName])).toEqual([
      [grace.requestId, 'Nguyễn Văn A'],
      [head.requestId, 'Phạm Head Ocean'],
      [otherAdmin.requestId, 'Bùi Admin 2'],
    ]);
  });
});

describe('GET /api/explanations: đã gỡ', () => {
  test('trang giải trình không còn: 404', async () => {
    const { get } = setup('18:05');
    for (const path of [`/api/explanations/${DAY}/MISSING_PUNCH/${SANG}`, `/api/explanations/${DAY}/NO_LOGWORK`]) {
      expect((await get(path)).status, path).toBe(404);
    }
  });
});

describe('GET /api/approvals', () => {
  test('Admin thấy đơn, đúng các trường hợp đồng, không lộ email', async () => {
    const { get, newRequest } = setup();
    const request = await newRequest();
    const res = await get('/api/approvals', ADMIN);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApprovalListDto;
    expect(body).toEqual({
      items: [
        { requestId: request.requestId, requesterName: 'Nguyễn Văn A', type: 'MISSING_PUNCH', date: DAY, shift: 'MORNING' },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('@');
  });

  test('Admin và CEO thấy mọi đơn; Head và Member rỗng', async () => {
    const { get, newRequest } = setup();
    await newRequest();
    await newRequest({ personnelId: 'TNM003', approver: 'TNM011' });
    expect(await (await get('/api/approvals', HEAD)).json()).toEqual({ items: [] });
    for (const upn of [ADMIN, CEO]) {
      const list = (await (await get('/api/approvals', upn)).json()) as ApprovalListDto;
      expect(list.items.map((i) => i.requesterName).sort()).toEqual(['Lê Văn C', 'Nguyễn Văn A']);
    }
    expect(await (await get('/api/approvals')).json()).toEqual({ items: [] });
  });

  test('người không nhận ra: danh sách rỗng', async () => {
    const { get } = setup();
    expect(await (await get('/api/approvals', STRANGER)).json()).toEqual({ items: [] });
  });

  test('Admin không thấy đơn của chính mình', async () => {
    const { get, newRequest } = setup();
    await newRequest({ personnelId: 'TNM020', approver: 'TNM021' });
    expect(await (await get('/api/approvals', ADMIN)).json()).toEqual({ items: [] });
  });
});

describe('GET /api/approvals/:id', () => {
  test('Admin quyết được: view approval pending, requester chỉ 3 trường', async () => {
    const { get, newRequest } = setup();
    const request = await newRequest();
    const res = await get(`/api/approvals/${encodeURIComponent(request.requestId)}`, ADMIN);
    expect(res.status).toBe(200);
    const dto = (await res.json()) as ViewDto;
    expect(dto.kind).toBe('approval');
    const view = (dto as { view: ApprovalViewDto }).view;
    expect(view.state.kind).toBe('pending');
    expect(view.request.requestId).toBe(request.requestId);
    expect(view.requester).toEqual({ personnelId: 'TNM001', fullName: 'Nguyễn Văn A', unit: 'Ocean' });
    expect(JSON.stringify(dto)).not.toContain('@tenomad.test');
  });

  test('người nộp tự xem đơn đang chờ: forbidden (không có nút duyệt)', async () => {
    const { get, newRequest } = setup();
    const request = await newRequest();
    const dto = (await (await get(`/api/approvals/${encodeURIComponent(request.requestId)}`)).json()) as ViewDto;
    expect(dto.kind === 'approval' && dto.view.state).toEqual({ kind: 'forbidden' });
  });

  test('id không tồn tại: 404 JSON', async () => {
    const { get } = setup();
    const res = await get('/api/approvals/khong-co', ADMIN);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: expect.any(String) as string });
  });

  test('người không phải Admin, CEO lẫn người nộp, hoặc không nhận ra: 404 (kể cả Head của Unit)', async () => {
    const { get, newRequest } = setup();
    const request = await newRequest();
    const path = `/api/approvals/${encodeURIComponent(request.requestId)}`;
    expect((await get(path, MEMBER_C)).status).toBe(404);
    expect((await get(path, STRANGER)).status).toBe(404);
    expect((await get(path, HEAD)).status).toBe(404);
    expect((await get(path, CEO)).status).toBe(200);
  });

  test('GET không ghi dữ liệu: đơn vẫn Chờ duyệt', async () => {
    const { h, get, newRequest } = setup();
    const request = await newRequest();
    const before = await stored(h);
    expect((await get(`/api/approvals/${encodeURIComponent(request.requestId)}`, ADMIN)).status).toBe(200);
    expect(await stored(h)).toEqual(before);
    expect((await h.repos.requests.get(request.requestId))?.status).toBe('OPEN');
  });

  test('tuần đã dùng ân hạn: LATE_GRACE đang chờ có approveBlocked WEEK_USED', async () => {
    const { get, newRequest } = setup();
    await newRequest({ type: 'LATE_GRACE', approver: 'TNM020', workDate: parseLocalDate('2026-12-08'), status: 'ACCEPTED', decidedBy: 'TNM020', decidedAt: vn(DAY, '09:00') });
    const pending = await newRequest({ type: 'LATE_GRACE', approver: 'TNM020' });
    const dto = (await (await get(`/api/approvals/${encodeURIComponent(pending.requestId)}`, ADMIN)).json()) as ViewDto;
    expect(dto.kind === 'approval' && dto.view.state).toEqual({ kind: 'pending', approveBlocked: 'WEEK_USED', heldBy: null });
  });
});

describe('GET /api/reports/:period/:date', () => {
  test('Admin: báo cáo ngày và tuần có title và sections', async () => {
    const { get } = setup('18:05');
    for (const path of [`/api/reports/ngay/${DAY}`, `/api/reports/tuan/${DAY}`]) {
      const res = await get(path, ADMIN);
      expect(res.status, path).toBe(200);
      const report = (await res.json()) as ReportDto;
      expect(report.title).toEqual(expect.any(String));
      expect(report.sections.length).toBeGreaterThan(0);
    }
  });

  test('Head và CEO xem được; owner xem như Admin', async () => {
    const { get } = setup('18:05');
    for (const upn of [HEAD, CEO, OWNER_EMAIL]) {
      expect((await get(`/api/reports/ngay/${DAY}`, upn)).status, upn).toBe(200);
    }
  });

  test('Member, người lạ: 403 JSON', async () => {
    const { get } = setup('18:05');
    for (const upn of [MEMBER, STRANGER]) {
      const res = await get(`/api/reports/ngay/${DAY}`, upn);
      expect(res.status, upn).toBe(403);
      expect(await res.json()).toEqual({ error: 'You do not have permission to view this report.' });
    }
    expect((await get(`/api/reports/tuan/${DAY}`)).status).toBe(403);
  });

  describe('nội dung theo vai (audienceFor)', () => {
    const date = formatDate(D);
    const headings = (r: ReportDto) => r.sections.map((s) => s.heading);
    const kinds = (r: ReportDto) => new Set(r.sections.map((s) => s.kind));
    const load = async (get: ReturnType<typeof setup>['get'], period: 'ngay' | 'tuan', upn: string) => {
      const res = await get(`/api/reports/${period}/${DAY}`, upn);
      expect(res.status, `${period} ${upn}`).toBe(200);
      return (await res.json()) as ReportDto;
    };

    test('Admin: báo cáo toàn công ty, có mục chỉ Admin thấy', async () => {
      const { get } = setup('18:05');
      const daily = await load(get, 'ngay', ADMIN);
      expect(daily.title).toBe(LABELS.adminDaily.title(date));
      expect(headings(daily)).toEqual(expect.arrayContaining([LABELS.adminDaily.headings.notifications, LABELS.adminDaily.headings.pending]));
      const weekly = await load(get, 'tuan', ADMIN);
      expect(weekly.title).toContain('Weekly attendance report');
      expect(headings(weekly)).toContain(LABELS.adminWeekly.headings.personnel);
      expect(kinds(daily)).toEqual(new Set(['metrics', 'breakdown', 'ranking', 'list']));
      expect(kinds(weekly)).toEqual(new Set(['metrics', 'breakdown', 'ranking', 'matrix', 'list']));
    });

    test('owner (không có trong employees) nhận đúng báo cáo vai Admin, ngày và tuần', async () => {
      const { get } = setup('18:05');
      const daily = await load(get, 'ngay', OWNER_EMAIL);
      expect(daily.title).toBe(LABELS.adminDaily.title(date));
      expect(headings(daily)).toContain(LABELS.adminDaily.headings.notifications);
      const weekly = await load(get, 'tuan', OWNER_EMAIL);
      expect(weekly.title).toContain('Weekly attendance report');
      expect(headings(weekly)).toContain(LABELS.adminWeekly.headings.personnel);
    });

    test('Head có Unit: chỉ số liệu Unit mình, không có mục của Admin hay CEO', async () => {
      const { get, seed } = setup('18:05');
      const late = { inMorning: vn(DAY, '08:20'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30'), outAfternoon: vn(DAY, '17:30') };
      await seed('TNM001', late); // Ocean
      await seed('TNM003', late); // Pixel
      const daily = await load(get, 'ngay', HEAD);
      expect(daily.title).toBe(LABELS.headDaily.title('Ocean', date));
      expect(headings(daily)).toContain(LABELS.headDaily.headings.members);
      expect(headings(daily)).not.toContain(LABELS.adminDaily.headings.notifications);
      expect(headings(daily)).not.toContain(LABELS.ceoDaily.headings.kpi);
      const text = JSON.stringify(daily);
      expect(text).toContain('Nguyễn Văn A');
      expect(text).not.toContain('Lê Văn C');
      expect(text).not.toContain('Pixel');
      const weekly = await load(get, 'tuan', HEAD);
      expect(weekly.title).toContain('Unit Ocean');
      expect(headings(weekly)).toContain(LABELS.headWeekly.headings.compliance);
      expect(JSON.stringify(weekly)).not.toContain('Pixel');
      expect(kinds(daily)).toEqual(new Set(['metrics', 'breakdown', 'ranking', 'list']));
      expect(kinds(weekly)).toEqual(new Set(['metrics', 'breakdown', 'ranking', 'matrix', 'list']));
    });

    test('Head của Unit khác thấy Unit của họ, không lẫn Unit Ocean', async () => {
      const { get } = setup('18:05');
      const daily = await load(get, 'ngay', 'tnm011@tenomad.test');
      expect(daily.title).toBe(LABELS.headDaily.title('Pixel', date));
      expect(JSON.stringify(daily)).not.toContain('Ocean');
    });

    test('Head không có Unit: 403 như Member', async () => {
      const noUnit = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM010' ? { ...e, unit: null } : e));
      const { get } = setup('18:05', noUnit);
      for (const period of ['ngay', 'tuan']) {
        const res = await get(`/api/reports/${period}/${DAY}`, HEAD);
        expect(res.status, period).toBe(403);
        expect(await res.json()).toEqual({ error: 'You do not have permission to view this report.' });
      }
    });

    test('CEO: xem báo cáo vai Admin như Admin (ADR 0012)', async () => {
      const { get } = setup('18:05');
      const daily = await load(get, 'ngay', CEO);
      expect(daily.title).toBe(LABELS.adminDaily.title(date));
      expect(headings(daily)).toContain(LABELS.adminDaily.headings.notifications);
      const weekly = await load(get, 'tuan', CEO);
      expect(weekly.title).toContain('Weekly attendance report');
      expect(headings(weekly)).toContain(LABELS.adminWeekly.headings.personnel);
    });
  });

  describe('owner thắng vai nhân viên (audienceFor)', () => {
    const titleOf = async (get: ReturnType<typeof setup>['get'], upn: string, period: 'ngay' | 'tuan') =>
      ((await (await get(`/api/reports/${period}/${DAY}`, upn)).json()) as ReportDto).title;

    test('owner có hồ sơ Member: xem báo cáo Admin thay vì 403', async () => {
      const { get } = setup('18:05', FIXTURE_EMPLOYEES, MEMBER);
      const res = await get(`/api/reports/ngay/${DAY}`, MEMBER);
      expect(res.status).toBe(200);
      expect(((await res.json()) as ReportDto).title).toBe(LABELS.adminDaily.title(formatDate(D)));
      expect(await titleOf(get, MEMBER, 'tuan')).toContain('Weekly attendance report');
    });

    test('owner có hồ sơ Head: báo cáo Admin toàn công ty, không phải báo cáo Unit', async () => {
      const { get } = setup('18:05', FIXTURE_EMPLOYEES, HEAD);
      expect(await titleOf(get, HEAD, 'ngay')).toBe(LABELS.adminDaily.title(formatDate(D)));
      expect(await titleOf(get, HEAD, 'tuan')).toContain('Weekly attendance report');
    });

    test('owner có hồ sơ CEO: vẫn báo cáo Admin', async () => {
      const { get } = setup('18:05', FIXTURE_EMPLOYEES, CEO);
      expect(await titleOf(get, CEO, 'ngay')).toBe(LABELS.adminDaily.title(formatDate(D)));
    });
  });

  test('GET không ghi dữ liệu (kể cả khi có đơn chờ trong báo cáo)', async () => {
    const { h, get, seedMissingOut, newRequest } = setup('18:05');
    await seedMissingOut();
    await newRequest();
    const before = await stored(h);
    for (const upn of [ADMIN, HEAD, CEO]) {
      for (const period of ['ngay', 'tuan']) expect((await get(`/api/reports/${period}/${DAY}`, upn)).status).toBe(200);
    }
    expect(await stored(h)).toEqual(before);
  });

  test('đơn chờ trong báo cáo Admin mang requestId để FE dựng link /duyet/<id>', async () => {
    const { get, newRequest } = setup('18:05');
    const request = await newRequest();
    const daily = (await (await get(`/api/reports/ngay/${DAY}`, ADMIN)).json()) as ReportDto;
    expect(JSON.stringify(daily)).toContain(`"approvalRequestId":${JSON.stringify(request.requestId)}`);
  });

  test('ngày sai định dạng hoặc period lạ: 404', async () => {
    const { get } = setup('18:05');
    for (const path of ['/api/reports/ngay/2026-13-40', '/api/reports/ngay/hom-nay', `/api/reports/thang/${DAY}`]) {
      const res = await get(path, ADMIN);
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
  });

  test('404 đứng trước 403: Member gọi ngày sai vẫn 404', async () => {
    const { get } = setup('18:05');
    expect((await get('/api/reports/ngay/2026-13-40')).status).toBe(404);
  });
});

describe('GET /api/admin/employees', () => {
  test('Admin: danh sách chấm hộ, chỉ personnelId và label, sắp theo mã, bỏ người không chấm công', async () => {
    const { get } = setup();
    const res = await get('/api/admin/employees', ADMIN);
    expect(res.status).toBe(200);
    const list = (await res.json()) as AdminEmployeeOptionDto[];
    expect(list.map((e) => e.personnelId)).toEqual([
      'TNM001',
      'TNM002',
      'TNM003',
      'TNM010',
      'TNM011',
      'TNM012',
      'TNM020',
      'TNM021',
    ]);
    expect(list[0]).toEqual({ personnelId: 'TNM001', label: 'TNM001 - Nguyễn Văn A (Ocean)' });
    expect(list[1]).toEqual({ personnelId: 'TNM002', label: 'TNM002 - Trần Thị B' });
    for (const e of list) expect(Object.keys(e).sort()).toEqual(['label', 'personnelId']);
    expect(JSON.stringify(list)).not.toContain('@');
  });

  test('CEO: cùng danh sách chấm hộ như Admin', async () => {
    const { get } = setup();
    const ceo = await get('/api/admin/employees', CEO);
    expect(ceo.status).toBe(200);
    expect(await ceo.json()).toEqual(await (await get('/api/admin/employees', ADMIN)).json());
  });

  test('Member, Head, owner, người lạ: 403 JSON', async () => {
    const { get } = setup();
    for (const upn of [MEMBER, HEAD, OWNER_EMAIL, STRANGER]) {
      const res = await get('/api/admin/employees', upn);
      expect(res.status, upn).toBe(403);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
  });
});

describe('GET /api/today: sources', () => {
  const post = async (h: ReturnType<typeof setup>['h'], upn: string, body: unknown) =>
    createApi(h.siteDeps).request('/api/actions', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) },
      body: JSON.stringify(body),
    });
  const punch = (card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') =>
    ({ verb: 'punch', personnelId: 'TNM001', workDate: DAY, card, shift, choice: 'confirm' });
  const sourcesOf = async (get: ReturnType<typeof setup>['get']) => ((await (await get('/api/today')).json()) as TodayDto).sources;

  test('quên Out sáng, bấm In chiều: không có nguồn tự điền', async () => {
    const { h, get } = setup('08:05');
    expect((await post(h, MEMBER, punch('CHECK_IN', 'MORNING'))).status).toBe(200);
    h.clock.set(vn(DAY, '13:35'));
    expect((await post(h, MEMBER, punch('CHECK_IN', 'AFTERNOON'))).status).toBe(200);
    expect(await sourcesOf(get)).toEqual({ hasProxyPunch: false });
  });

  test('Admin chấm hộ một mốc: hasProxyPunch true', async () => {
    const { h, get } = setup('15:00');
    const proxy = { verb: 'proxy', mode: 'one', personnelId: 'TNM001', slot: 'inMorning', workDate: DAY, time: '08:00', reason: 'lỗi mạng sáng nay' };
    expect((await post(h, ADMIN, proxy)).status).toBe(200);
    expect(await sourcesOf(get)).toEqual({ hasProxyPunch: true });
  });

  test('chưa có bản ghi, hoặc chỉ tự bấm: false', async () => {
    const { h, get } = setup('08:05');
    expect(await sourcesOf(get)).toEqual({ hasProxyPunch: false });
    expect((await post(h, MEMBER, punch('CHECK_IN', 'MORNING'))).status).toBe(200);
    expect(await sourcesOf(get)).toEqual({ hasProxyPunch: false });
  });

  test('người không nhận ra: false', async () => {
    const { get } = setup();
    const today = (await (await get('/api/today', OWNER_EMAIL)).json()) as TodayDto;
    expect(today.sources).toEqual({ hasProxyPunch: false });
  });
});

describe('GET /api/today: nextChangeAt', () => {
  const nextOf = async (get: ReturnType<typeof setup>['get'], upn = MEMBER) =>
    ((await (await get('/api/today', upn)).json()) as TodayDto).nextChangeAt;

  test('trước giờ mở khung Check-in sáng: lúc khung mở (07:45)', async () => {
    const { get } = setup('07:00');
    expect(await nextOf(get)).toBe(vn(DAY, '07:45').toISOString());
  });

  test('khung Check-in sáng chưa mở (07:30): lúc khung mở (07:45)', async () => {
    const { get } = setup('07:30');
    expect(await nextOf(get)).toBe(vn(DAY, '07:45').toISOString());
  });

  test('đúng giờ mở khung Check-in sáng (07:45), chưa Check-in: lúc ca sáng thành ca vắng (08:30)', async () => {
    const { get } = setup('07:45');
    expect(await nextOf(get)).toBe(vn(DAY, '08:30').toISOString());
  });

  test('In sáng chấm hộ trước giờ mở khung: bỏ qua khung In sáng, lúc khung Check-out sáng mở (12:00)', async () => {
    const { get, seed } = setup('07:30');
    await seed('TNM001', { inMorning: vn(DAY, '07:20') });
    expect(await nextOf(get)).toBe(vn(DAY, '12:00').toISOString());
  });

  test('khung sáng đang mở, chưa Check-in: lúc ca sáng thành ca vắng (08:30)', async () => {
    const { get } = setup('08:10');
    expect(await nextOf(get)).toBe(vn(DAY, '08:30').toISOString());
  });

  test('khung chiều đang mở, chưa Check-in: lúc ca chiều thành ca vắng (14:00)', async () => {
    const { get, seed } = setup('13:40');
    await seed('TNM001', { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00') });
    expect(await nextOf(get)).toBe(vn(DAY, '14:00').toISOString());
  });

  test('đã Check-in sáng: bỏ qua giờ ca vắng, lúc khung Check-out sáng mở', async () => {
    const { get, seed } = setup('08:10');
    await seed('TNM001', { inMorning: vn(DAY, '08:05') });
    expect(await nextOf(get)).toBe(vn(DAY, '12:00').toISOString());
  });

  test('khung Check-in sáng đã đóng (Expired): lúc khung kế tiếp đóng hoặc mở (Check-in chiều mở 13:15)', async () => {
    const { get } = setup('12:30');
    expect(await nextOf(get)).toBe(vn(DAY, '13:15').toISOString());
  });

  test('chiều thiếu Out sau 17:30: lúc khung Check-out chiều đóng (23:59)', async () => {
    const { get, seed } = setup('18:00');
    await seed('TNM001', { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30') });
    expect(await nextOf(get)).toBe(vn(DAY, '23:59').toISOString());
  });

  test('cuối ngày (23:59) hoặc đã đủ mốc: null', async () => {
    const late = setup('23:59');
    expect(await nextOf(late.get)).toBeNull();
    const { get, seed } = setup('18:00');
    await seed('TNM001', {
      inMorning: vn(DAY, '08:00'),
      outMorning: vn(DAY, '12:00'),
      inAfternoon: vn(DAY, '13:30'),
      outAfternoon: vn(DAY, '17:30'),
    });
    expect(await nextOf(get)).toBeNull();
  });

  test('ngày nghỉ cả ngày (ngày lễ, nghỉ phép, cuối tuần): lúc sang ngày mới', async () => {
    const midnight = vn('2026-12-08', '00:00').toISOString();
    const holiday = setup('07:00');
    holiday.h.repos.holidays.seed([{ date: D, name: 'Giỗ Tổ' }]);
    await holiday.h.cache.refresh();
    expect(await nextOf(holiday.get)).toBe(midnight);

    const leave = setup('07:00');
    leave.h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' }]);
    await leave.h.cache.refresh();
    expect(await nextOf(leave.get)).toBe(midnight);

    const weekend = createHarness({ now: vn('2026-12-06', '07:00'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
    const res = await createApi(weekend.siteDeps).request('/api/today', {
      headers: { Cookie: await sessionCookie(weekend.siteDeps, MEMBER) },
    });
    expect(((await res.json()) as TodayDto).nextChangeAt).toBe(vn(DAY, '00:00').toISOString());
  });

  test('người xem không quen: null', async () => {
    expect(await nextOf(setup('07:00').get, STRANGER)).toBeNull();
  });
});
