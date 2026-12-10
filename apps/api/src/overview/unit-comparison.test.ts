// Khối "Unit comparison" của Overview (#208): Attendance và On-time từng Unit của tuần này tính tới hôm nay.
import { expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { unitOf } from '../reports/testing/fixtures.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, HEAD, OWNER, overviewSetup } from './testing.js';

const MON = '2026-11-30';
const TUE = '2026-12-01';
const WED = '2026-12-02';

/** TNM040 thuộc Unit Mountain nhưng không phải chấm công: Unit có dòng mà không có ca nào để tính. */
const MOUNTAIN = {
  ...FIXTURE_EMPLOYEES[0]!,
  personnelId: 'TNM040',
  fullName: 'Đặng Mountain',
  email: 'tnm040@tenomad.test',
  unit: unitOf('Mountain'),
  attendanceRequired: false,
};

/**
 * Thứ 4 02/12 lúc 15:00 (tuần bắt đầu Thứ 2 30/11, sang tháng giữa tuần), ghi thẳng bản ghi, không chạy job. Ca chiều
 * Thứ 4 còn mở. Ocean: TNM001, TNM010 đủ mốc, TNM010 vào muộn sáng Thứ 3. Pixel: TNM003 đủ mốc, muộn sáng Thứ 4; TNM011
 * nghỉ phép cả ngày Thứ 3; TNM012 không có mốc nào. Tuần trước (sau GoLiveDate) không ai có mốc: tính lấn sang là lệch số.
 */
async function seededWeek() {
  const s = overviewSetup('15:00', { date: WED, goLiveDate: '2026-11-02', employees: [...FIXTURE_EMPLOYEES, MOUNTAIN] });
  const seed = (id: string, date: string, patch: Partial<AttendanceRecord>) => {
    const base = emptyRecord(s.h.people.find((p) => p.personnelId === id)!, parseLocalDate(date));
    return s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
  };
  const fullDay = (date: string, inAt = '08:00') => ({
    inMorning: vn(date, inAt),
    outMorning: vn(date, '12:00'),
    inAfternoon: vn(date, '13:30'),
    outAfternoon: vn(date, '17:30'),
  });
  const morning = (date: string, inAt = '08:00') => ({ inMorning: vn(date, inAt), outMorning: vn(date, '12:00') });

  for (const id of ['TNM001', 'TNM010', 'TNM003', 'TNM011']) await seed(id, MON, fullDay(MON));
  await seed('TNM001', TUE, fullDay(TUE));
  await seed('TNM010', TUE, fullDay(TUE, '08:40'));
  await seed('TNM003', TUE, fullDay(TUE));
  await seed('TNM001', WED, morning(WED));
  await seed('TNM010', WED, morning(WED));
  await seed('TNM003', WED, morning(WED, '08:20'));
  await seed('TNM011', WED, morning(WED));
  s.h.repos.leaves.seed([{ personnelId: 'TNM011', date: parseLocalDate(TUE), type: 'P', half: 'FULL_DAY' }]);
  await s.h.cache.refresh();
  return s;
}

test('Admin: mỗi Unit một dòng, Attendance và On-time từ Thứ 2 tới hôm nay, xếp như xếp hạng Unit', async () => {
  const s = await seededWeek();
  const block = (await s.overview(ADMIN)).unitComparison!;
  expect(block.units.map((u) => u.unit)).toEqual(['Ocean', 'Pixel', 'Mountain']);
  // Ocean: 10 ca đã đóng đều có làm; 10 mốc In, TNM010 muộn 1.
  expect(block.units[0]).toEqual({
    unit: 'Ocean',
    attendance: { value: 1, display: '100.0%' },
    onTime: { value: 0.9, display: '90.0%' },
  });
  // Pixel: TNM003 5/5, TNM011 3/3 (bỏ 2 ca nghỉ phép), TNM012 0/5; 8 mốc In, TNM003 muộn 1.
  expect(block.units[1]!.attendance.value).toBeCloseTo(8 / 13);
  expect(block.units[1]!.attendance.display).toBe('61.5%');
  expect(block.units[1]!.onTime).toEqual({ value: 7 / 8, display: '87.5%' });
  // Unit không có ca nào để tính: không có tỷ lệ, không phải 0%.
  expect(block.units[2]).toEqual({ unit: 'Mountain', attendance: { value: null, display: '—' }, onTime: { value: null, display: '—' } });
});

test('CEO và owner không có hồ sơ cũng nhận khối; Head không bao giờ nhận', async () => {
  const s = await seededWeek();
  for (const upn of [CEO, OWNER]) expect((await s.overview(upn)).unitComparison?.units).toHaveLength(3);
  expect(await s.overview(HEAD)).not.toHaveProperty('unitComparison');
});
