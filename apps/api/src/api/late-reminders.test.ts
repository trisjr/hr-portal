// Trang Late reminders (#335): `GET /api/admin/late-reminders/:month`, ai đi muộn trong tháng và ai được CC.
import type { LateReminderMonthDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { newRequest, vn } from '../bot/testing/fixtures.js';
import { emptyRecord } from '../bot/punches.js';
import { buildMonthRows } from '../export/month-rows.js';
import { createHarness, type HarnessOptions } from '../jobs/testing/harness.js';
import { latePeople } from '../late-reminder/late-people.js';
import { buildFacts } from '../reports/facts.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { RequestStatus } from '../shared/model/request.js';
import type { Unit } from '../shared/model/unit.js';
import { newEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { addDays, parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const MEMBER = 'tnm001@tenomad.test';
const HEAD = 'tnm010@tenomad.test';

type Punches = Partial<Record<'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon', string>>;

async function setup(options: Partial<HarnessOptions> = {}) {
  const h = createHarness({ now: vn('2026-12-31', '18:00'), ...options });
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const get = async (month: string, upn = ADMIN) =>
    app.request(`/api/admin/late-reminders/${month}`, { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  return {
    h,
    get,
    list: async (month = '2026-12') => (await (await get(month)).json()) as LateReminderMonthDto,
    /** Đặt sẵn mốc (giờ VN) của một người một ngày. */
    punch: async (personnelId: string, date: string, punches: Punches) => {
      const patch = Object.fromEntries(Object.entries(punches).map(([slot, time]) => [slot, vn(date, time)])) as Partial<AttendanceRecord>;
      const base = emptyRecord(h.employee(personnelId), parseLocalDate(date));
      await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    },
  };
}

/** Mỗi dòng gọn thành `[ngày, ca, phút muộn]`. */
const minutesOf = (dto: LateReminderMonthDto, personnelId = 'TNM001') =>
  dto.people.find((p) => p.personnelId === personnelId)?.lines.map((l) => [l.date, l.shift, l.lateMinutes]);

describe('ai có trong danh sách', () => {
  test('muộn 5, 10 và 22 phút: có đủ ba dòng, kèm ngày, ca, giờ In và phút muộn', async () => {
    const s = await setup();
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:05', outMorning: '12:00' });
    await s.punch('TNM001', '2026-12-09', { inMorning: '08:10', outMorning: '12:00', inAfternoon: '13:52', outAfternoon: '17:30' });

    const dto = await s.list();

    expect(dto.month).toBe('2026-12');
    expect(dto.people.map((p) => p.personnelId)).toEqual(['TNM001']);
    expect(dto.people[0]!.lines).toEqual([
      { date: '2026-12-08', shift: 'MORNING', checkIn: vn('2026-12-08', '08:05').toISOString(), lateMinutes: 5, grace: 'none' },
      { date: '2026-12-09', shift: 'MORNING', checkIn: vn('2026-12-09', '08:10').toISOString(), lateMinutes: 10, grace: 'none' },
      { date: '2026-12-09', shift: 'AFTERNOON', checkIn: vn('2026-12-09', '13:52').toISOString(), lateMinutes: 22, grace: 'none' },
    ]);
  });

  test('chỉ muộn 5 và 10 phút, hoặc đúng 15 phút: không có trong danh sách; 16 phút thì có', async () => {
    const s = await setup();
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:05', inAfternoon: '13:40' });
    await s.punch('TNM002', '2026-12-08', { inMorning: '08:15' });
    await s.punch('TNM003', '2026-12-08', { inMorning: '08:16' });

    const dto = await s.list();

    expect(dto.people.map((p) => p.personnelId)).toEqual(['TNM003']);
    expect(minutesOf(dto, 'TNM003')).toEqual([['2026-12-08', 'MORNING', 16]]);
  });

  test('phút muộn làm tròn xuống: chưa trọn 1 phút thì không phải đi muộn, 15 phút 59 giây vẫn là 15', async () => {
    const s = await setup();
    const seconds = (date: string, time: string, sec: number) => new Date(vn(date, time).getTime() + sec * 1000);
    const set = async (personnelId: string, date: string, inMorning: Date) => {
      const base = emptyRecord(s.h.employee(personnelId), parseLocalDate(date));
      await s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, inMorning }));
    };
    await set('TNM001', '2026-12-08', seconds('2026-12-08', '08:00', 59));
    await set('TNM001', '2026-12-09', seconds('2026-12-09', '08:01', 0));
    await set('TNM001', '2026-12-10', seconds('2026-12-10', '08:16', 59));
    await set('TNM002', '2026-12-08', seconds('2026-12-08', '08:15', 59));

    const dto = await s.list();

    expect(dto.people.map((p) => p.personnelId)).toEqual(['TNM001']);
    expect(minutesOf(dto)).toEqual([
      ['2026-12-09', 'MORNING', 1],
      ['2026-12-10', 'MORNING', 16],
    ]);
  });

  test('ngưỡng lấy từ khung đúng giờ theo cấu hình', async () => {
    const s = await setup({ shifts: { ...SHIFTS, onTimeWindowMinutes: 5 } });
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:06' });
    await s.punch('TNM002', '2026-12-08', { inMorning: '08:05' });
    expect((await s.list()).people.map((p) => p.personnelId)).toEqual(['TNM001']);
  });

  test('muộn 20 phút tuần 1 và 5 phút tuần 3: tháng có cả hai dòng, không lẫn ngày của tháng khác', async () => {
    const s = await setup({ now: vn('2027-01-31', '18:00') });
    await s.punch('TNM001', '2026-12-31', { inMorning: '08:40' });
    await s.punch('TNM001', '2027-01-05', { inMorning: '08:20' });
    await s.punch('TNM001', '2027-01-19', { inMorning: '08:05' });
    expect(minutesOf(await s.list('2027-01'))).toEqual([
      ['2027-01-05', 'MORNING', 20],
      ['2027-01-19', 'MORNING', 5],
    ]);
  });

  test('ca thành Ro vì thiếu Out sau khi In muộn vẫn có', async () => {
    const s = await setup();
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:20' });
    expect(minutesOf(await s.list())).toEqual([['2026-12-08', 'MORNING', 20]]);
  });

  test('ca nghỉ phép, Ngày lễ, cuối tuần và ngày trước go-live không có, kể cả khi có mốc; Ngày làm thay thì có', async () => {
    const s = await setup({ goLiveDate: parseLocalDate('2026-12-03') });
    s.h.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-08'), type: 'P', half: 'MORNING' }]);
    s.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-09'), name: 'Nghỉ công ty' }]);
    s.h.repos.swapWorkdays.seed([{ date: parseLocalDate('2026-12-19'), name: 'Làm thay' }]);
    await s.h.cache.refresh();
    await s.punch('TNM001', '2026-12-02', { inMorning: '08:40' });
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:40', inAfternoon: '13:37' });
    await s.punch('TNM001', '2026-12-09', { inMorning: '08:40' });
    await s.punch('TNM001', '2026-12-12', { inMorning: '08:40' });
    await s.punch('TNM001', '2026-12-19', { inMorning: '08:18' });

    expect(minutesOf(await s.list())).toEqual([
      ['2026-12-08', 'AFTERNOON', 7],
      ['2026-12-19', 'MORNING', 18],
    ]);
  });

  test('chỉ người Active phải chấm công, trong thời gian làm việc của họ', async () => {
    const s = await setup({
      employees: [
        newEmployee({ personnelId: 'TNM020', role: 'Admin' }),
        newEmployee({ personnelId: 'TNM101', startDate: parseLocalDate('2026-12-09'), endDate: parseLocalDate('2026-12-10') }),
        newEmployee({ personnelId: 'TNM102', active: false, endDate: parseLocalDate('2026-12-20') }),
        newEmployee({ personnelId: 'TNM103', attendanceRequired: false }),
      ],
    });
    for (const id of ['TNM101', 'TNM102', 'TNM103']) {
      for (const date of ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']) await s.punch(id, date, { inMorning: '08:20' });
    }

    const dto = await s.list();

    expect(dto.people.map((p) => p.personnelId)).toEqual(['TNM101']);
    expect(minutesOf(dto, 'TNM101')).toEqual([
      ['2026-12-09', 'MORNING', 20],
      ['2026-12-10', 'MORNING', 20],
    ]);
  });

  test('không ai đi muộn quá khung đúng giờ: danh sách rỗng', async () => {
    const s = await setup();
    expect((await s.list()).people).toEqual([]);
  });
});

describe('ân hạn', () => {
  test('đã duyệt và đang chờ được ghi trên dòng, bị từ chối thì không; dòng đã duyệt vẫn đủ để có trong danh sách', async () => {
    const s = await setup();
    const grace = (personnelId: string, workDate: string, status: RequestStatus) =>
      s.h.repos.requests.create(
        newRequest({ type: 'LATE_GRACE', personnelId, workDate: parseLocalDate(workDate), shift: 'MORNING', status }),
      );
    await s.punch('TNM001', '2026-12-08', { inMorning: '08:20' });
    await grace('TNM001', '2026-12-08', 'ACCEPTED');
    await s.punch('TNM002', '2026-12-08', { inMorning: '08:20', inAfternoon: '13:35' });
    await grace('TNM002', '2026-12-08', 'OPEN');
    await s.punch('TNM002', '2026-12-15', { inMorning: '08:20' });
    await grace('TNM002', '2026-12-15', 'PENDING');
    await s.punch('TNM003', '2026-12-08', { inMorning: '08:20' });
    await grace('TNM003', '2026-12-08', 'REJECTED');

    const { people } = await s.list();

    expect(people.map((p) => [p.personnelId, p.graceWaiting, p.lines.map((l) => l.grace)])).toEqual([
      ['TNM001', false, ['approved']],
      ['TNM002', true, ['pending', 'none', 'pending']],
      ['TNM003', false, ['none']],
    ]);
  });
});

describe('CC', () => {
  /** CC của từng người, ai cũng muộn 20 phút ngày 08/12. */
  async function ccOf(employees: Omit<Employee, 'id'>[], unitOnRecord: Unit | null = null) {
    const s = await setup({ employees: [newEmployee({ personnelId: 'TNM020', role: 'Admin', attendanceRequired: false }), ...employees] });
    for (const { personnelId } of employees) {
      const base = emptyRecord(s.h.employee(personnelId), parseLocalDate('2026-12-08'));
      const unit = unitOnRecord ?? base.unit;
      await s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, unit, inMorning: vn('2026-12-08', '08:20') }));
    }
    return Object.fromEntries((await s.list()).people.map((p) => [p.personnelId, p.cc]));
  }
  const ocean = unitOf('Ocean');
  const pixel = unitOf('Pixel');
  const oceanHead = newEmployee({ personnelId: 'TNM110', role: 'Head', unit: ocean, fullName: 'Trưởng Ocean', email: 'ocean.head@tenomad.test' });

  test('Head Active của Unit; chính Head đó và người không có Unit thì không có CC', async () => {
    const cc = await ccOf([oceanHead, newEmployee({ personnelId: 'TNM101', unit: ocean }), newEmployee({ personnelId: 'TNM102' })]);
    expect(cc).toEqual({
      TNM101: [{ fullName: 'Trưởng Ocean', email: 'ocean.head@tenomad.test' }],
      TNM102: [],
      TNM110: [],
    });
  });

  test('Unit không có Head Active: không có CC', async () => {
    const cc = await ccOf([
      newEmployee({ personnelId: 'TNM101', unit: pixel }),
      newEmployee({ personnelId: 'TNM111', role: 'Head', unit: pixel, active: false, endDate: parseLocalDate('2026-12-20') }),
    ]);
    expect(cc).toEqual({ TNM101: [] });
  });

  test('theo Unit hiện tại, không theo Unit trên bản ghi của ngày đi muộn', async () => {
    const cc = await ccOf([oceanHead, newEmployee({ personnelId: 'TNM101', unit: ocean })], pixel);
    expect(cc.TNM101).toEqual([{ fullName: 'Trưởng Ocean', email: 'ocean.head@tenomad.test' }]);
  });
});

describe('quyền và tháng', () => {
  test.each([MEMBER, HEAD])('%s: 403', async (upn) => {
    const s = await setup();
    expect((await s.get('2026-12', upn)).status).toBe(403);
  });

  test('CEO xem được như Admin', async () => {
    const s = await setup();
    expect((await s.get('2026-12', CEO)).status).toBe(200);
  });

  test.each(['2026-13', '2026-1', '12-2026', 'abc', '0000-01', '9999-12'])('tháng "%s" sai dạng: 400 kèm lý do', async (month) => {
    const s = await setup();
    const res = await s.get(month);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Month must be in YYYY-MM format, e.g. 2026-11.' });
  });

  test('trả khung đúng giờ theo cấu hình để trang ghi rõ ngưỡng', async () => {
    const s = await setup();
    expect((await s.list()).onTimeWindowMinutes).toBe(15);
  });
});

test('xem danh sách không đổi số lần đi muộn, Phút thiếu hụt, vi phạm và trừ công; muộn trong khung đúng giờ vẫn không tính', async () => {
  const s = await setup();
  await s.punch('TNM001', '2026-12-08', { inMorning: '08:05', outMorning: '12:00', inAfternoon: '13:40', outAfternoon: '17:30' });
  await s.punch('TNM001', '2026-12-09', { inMorning: '08:22', outMorning: '12:00', inAfternoon: '14:10', outAfternoon: '17:30' });
  const totals = async () => {
    const [from, to] = [parseLocalDate('2026-12-08'), parseLocalDate('2026-12-09')];
    const dataset = await s.h.loader.load(from, to);
    const { rules } = s.h;
    const { shifts, goLiveDate } = s.h.config;
    const now = s.h.clock.now();
    const row = buildMonthRows({ dataset, month: { year: 2026, month: 12 }, now, rules, shifts, goLiveDate }).summary.find((r) => r.personnelId === 'TNM001')!;
    const facts = buildFacts({ dataset, dates: [from, to], ctx: { now, goLiveDate }, rules, shifts }).filter((f) => f.personnelId === 'TNM001');
    return {
      lateCount: row.lateCount,
      shortfallMinutes: row.shortfallMinutes,
      deduction: row.deduction,
      violations: facts.flatMap((f) => f.shifts.flatMap((x) => x.violations)),
    };
  };
  const expected = { lateCount: 2, shortfallMinutes: 62, deduction: 0.25, violations: ['LATE_NOT_GRACED', 'LATE_NOT_GRACED'] };
  expect(await totals()).toEqual(expected);

  expect(minutesOf(await s.list())?.map(([, , minutes]) => minutes)).toEqual([5, 10, 22, 40]);

  expect(await totals()).toEqual(expected);
});

test('cùng quy tắc cho một tuần bất kỳ, kể cả tuần nằm giữa hai tháng: chỉ tuần có ca quá khung đúng giờ mới có người', async () => {
  const s = await setup({ now: vn('2027-01-31', '18:00') });
  await s.punch('TNM001', '2026-12-30', { inMorning: '08:20' });
  await s.punch('TNM001', '2027-01-01', { inMorning: '08:03' });
  await s.punch('TNM001', '2027-01-13', { inMorning: '08:05' });
  const week = async (monday: string) => {
    const from = parseLocalDate(monday);
    return (await latePeople(s.h.jobDeps, from, addDays(from, 6))).map((p) => [p.employee.personnelId, p.lines.map((l) => l.lateMinutes)]);
  };
  expect(await week('2026-12-28')).toEqual([['TNM001', [20, 3]]]);
  expect(await week('2027-01-11')).toEqual([]);
});
