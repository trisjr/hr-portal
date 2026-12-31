import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, newRequest, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { addDays, parseLocalDate } from '../shared/time.js';
import { todayPage } from './today.js';

const DAY = '2026-12-07';

describe('todayPage: không còn việc giải trình', () => {
  test('ca sáng Ro và LogworkStatus Không: trang không có mục giải trình nào (ADR 0001)', async () => {
    const h = createHarness({ now: vn(DAY, '18:05'), employees: FIXTURE_EMPLOYEES });
    const employee = h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(employee, parseLocalDate(DAY));
    const patch: Partial<AttendanceRecord> = {
      shift1Status: 'Ro',
      inAfternoon: vn(DAY, '13:30'),
      outAfternoon: vn(DAY, '17:30'),
      logworkStatus: 'MISSING',
    };
    await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    const page = await todayPage(h.siteDeps, employee, h.clock.now());
    expect(page).not.toHaveProperty('todo');
    expect(page).not.toHaveProperty('explanations');
    expect(page.sources).toEqual({ hasProxyPunch: false });
  });
});

describe('todayPage: nextShift', () => {
  type Harness = ReturnType<typeof createHarness>;
  /** Trang của TNM001 lúc 09:00 Thứ 6 01/01/2027, Ngày lễ. */
  const newYear = async (seed: (h: Harness) => void = () => undefined, over: { endDate?: string } = {}) => {
    const employees = FIXTURE_EMPLOYEES.map((e) =>
      e.personnelId === 'TNM001' && over.endDate !== undefined ? { ...e, endDate: parseLocalDate(over.endDate) } : e,
    );
    const h = createHarness({ now: vn('2027-01-01', '09:00'), employees });
    h.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
    seed(h);
    await h.cache.refresh();
    return (await todayPage(h.siteDeps, h.people.find((p) => p.personnelId === 'TNM001')!, h.clock.now())).nextShift;
  };
  const leave = (date: string, half: 'FULL_DAY' | 'MORNING' | 'AFTERNOON', type: 'P' | 'KL' = 'P') => ({
    personnelId: 'TNM001',
    date: parseLocalDate(date),
    type,
    half,
  });
  const HOLIDAY = { date: '2027-01-01', reason: { kind: 'holiday', name: 'Tết Dương lịch' } };
  const SAT = { date: '2027-01-02', reason: { kind: 'weekend' } };
  const SUN = { date: '2027-01-03', reason: { kind: 'weekend' } };

  test('Ngày lễ Thứ 6: đợt nghỉ gồm cả cuối tuần, ca kế tiếp là Thứ 2, khung In sáng mở 07:45', async () => {
    expect(await newYear()).toEqual({
      date: '2027-01-04',
      shifts: ['MORNING', 'AFTERNOON'],
      opensAt: vn('2027-01-04', '07:45'),
      daysOff: [HOLIDAY, SAT, SUN],
    });
  });

  test('Thứ 7 là Ngày làm thay: ca kế tiếp là Thứ 7', async () => {
    const next = await newYear((h) => h.repos.swapWorkdays.seed([{ date: parseLocalDate('2027-01-02'), name: 'Làm thay' }]));
    expect(next).toMatchObject({ date: '2027-01-02', daysOff: [HOLIDAY] });
  });

  test('nghỉ phép nối sau cuối tuần: nghỉ cả ngày và nghỉ hai nửa ngày đều nằm trong đợt nghỉ; ngày nghỉ ca sáng thì đi làm từ ca chiều, khung In mở 13:15', async () => {
    const next = await newYear((h) =>
      h.repos.leaves.seed([
        leave('2027-01-04', 'FULL_DAY'),
        leave('2027-01-05', 'MORNING', 'KL'),
        leave('2027-01-05', 'AFTERNOON'),
        leave('2027-01-06', 'MORNING'),
      ]),
    );
    expect(next).toEqual({
      date: '2027-01-06',
      shifts: ['AFTERNOON'],
      opensAt: vn('2027-01-06', '13:15'),
      daysOff: [
        HOLIDAY,
        SAT,
        SUN,
        { date: '2027-01-04', reason: { kind: 'leave', type: 'P' } },
        { date: '2027-01-05', reason: { kind: 'leave', type: 'KL' } },
      ],
    });
  });

  test('nghỉ việc trước ngày làm việc tiếp theo: null', async () => {
    expect(await newYear(undefined, { endDate: '2027-01-03' })).toBeNull();
  });

  test('nghỉ phép quá 60 ngày tới: null, không đoán ngày đi làm lại', async () => {
    const next = await newYear((h) =>
      h.repos.leaves.seed(Array.from({ length: 70 }, (_, i) => leave(addDays(parseLocalDate('2027-01-02'), i), 'FULL_DAY', 'KL'))),
    );
    expect(next).toBeNull();
  });
});

describe('todayPage: nextChangeAt', () => {
  const pageAt = async (time: string, patch: Partial<AttendanceRecord> | null = null, graceRequested = false) => {
    const h = createHarness({ now: vn(DAY, time), employees: FIXTURE_EMPLOYEES });
    const employee = h.people.find((p) => p.personnelId === 'TNM001')!;
    if (patch !== null) {
      const base = emptyRecord(employee, parseLocalDate(DAY));
      await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    }
    if (graceRequested) {
      await h.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM001', workDate: parseLocalDate(DAY), shift: 'MORNING' }));
    }
    return todayPage(h.siteDeps, employee, h.clock.now());
  };

  test('khung In sáng chưa mở: giờ đổi sớm nhất của các thẻ là lúc khung mở (07:45)', async () => {
    expect((await pageAt('07:30')).nextChangeAt).toEqual(vn(DAY, '07:45'));
  });

  test('Check-in sáng chưa có In trong khung: lúc ca sáng thành ca vắng (08:30), sớm hơn mọi giờ đổi của thẻ', async () => {
    expect((await pageAt('08:10')).nextChangeAt).toEqual(vn(DAY, '08:30'));
  });

  test('đã có In sáng: không còn giờ ca vắng sáng, lúc thẻ Check-out sáng hết Out sớm (12:00)', async () => {
    expect((await pageAt('08:10', { inMorning: vn(DAY, '08:05') })).nextChangeAt).toEqual(vn(DAY, '12:00'));
  });

  // Đã Out sớm sáng lúc 10:00 để thẻ Check-out sáng không góp giờ hết ca (12:00, trùng giờ đóng khung In sáng).
  const lateIn = (inAt: string, extra: Partial<AttendanceRecord> = {}) => ({ inMorning: vn(DAY, inAt), outMorning: vn(DAY, '10:00'), ...extra });

  test('In muộn còn ân hạn, chưa gửi lý do: lúc khung In sáng đóng (12:00), form lý do biến mất', async () => {
    expect((await pageAt('10:30', lateIn('08:20'))).nextChangeAt).toEqual(vn(DAY, '12:00'));
  });

  test('In muộn không được ân hạn, chưa có ghi chú: lúc khung In sáng đóng (12:00), form ghi chú biến mất', async () => {
    expect((await pageAt('10:30', lateIn('08:45'))).nextChangeAt).toEqual(vn(DAY, '12:00'));
  });

  test('thẻ Check-in không còn ô nhập: giờ đóng khung In không góp, lúc khung In chiều mở (13:15)', async () => {
    expect((await pageAt('10:30', lateIn('08:00'))).nextChangeAt).toEqual(vn(DAY, '13:15'));
    expect((await pageAt('10:30', lateIn('08:20'), true)).nextChangeAt).toEqual(vn(DAY, '13:15'));
    expect((await pageAt('10:30', lateIn('08:45', { punchNotes: { inMorning: 'kẹt xe' } }))).nextChangeAt).toEqual(vn(DAY, '13:15'));
  });

  test('đủ mốc cả ngày: null', async () => {
    const full = { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30'), outAfternoon: vn(DAY, '17:30') };
    expect((await pageAt('18:00', full)).nextChangeAt).toBeNull();
  });
});
