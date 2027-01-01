// Khối "5-day trend" của Overview (#207): cùng figure với báo cáo ngày hôm nay.
import type { ReportDto, ReportFigureDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { emptyRecord } from '../bot/punches.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, HEAD, OWNER, overviewSetup } from './testing.js';

/** Thứ 6: cả 5 ngày làm việc của tuần đều từ `GoLiveDate` mặc định (Thứ 2) trở đi. */
const FRI = '2026-12-11';
const [MON, TUE, WED, THU] = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];

type Punches = Pick<AttendanceRecord, 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

/** Bản ghi một ngày đủ 4 mốc theo giờ cho sẵn (`null` là không bấm). */
const day = (date: string, times: [string | null, string | null, string | null, string | null]): Partial<Punches> => {
  const at = (t: string | null) => (t === null ? null : vn(date, t));
  return { inMorning: at(times[0]), outMorning: at(times[1]), inAfternoon: at(times[2]), outAfternoon: at(times[3]) };
};

/** Tuần có số khác nhau mỗi ngày, ghi thẳng bản ghi (không chạy job); đồng hồ đặt ở `time` Thứ 6. */
async function seededWeek(time: string) {
  const s = overviewSetup(time, { date: FRI });
  const seed = (id: string, date: string, patch: Partial<Punches>) => {
    const base = emptyRecord(s.h.people.find((p) => p.personnelId === id)!, parseLocalDate(date));
    return s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
  };
  await seed('TNM001', MON, day(MON, ['08:00', '12:00', '13:30', '17:30']));
  await seed('TNM002', MON, day(MON, ['08:30', '12:00', '13:30', '17:30']));
  await seed('TNM001', TUE, day(TUE, ['08:00', '12:00', '13:30', '17:30']));
  await seed('TNM010', TUE, day(TUE, ['08:40', '12:00', '13:30', '17:30']));
  await seed('TNM003', WED, day(WED, ['08:00', '12:00', '13:30', '17:30']));
  await seed('TNM001', WED, day(WED, ['08:00', '12:00', null, null]));
  await seed('TNM010', THU, day(THU, ['08:00', '12:00', '13:30', '17:30']));
  await seed('TNM002', THU, day(THU, ['08:00', '12:00', '14:00', '17:30']));
  // Hôm nay: TNM001 đúng giờ cả hai mốc In, TNM010 vào muộn 20 phút.
  await seed('TNM001', FRI, day(FRI, ['08:00', '12:00', '13:30', null]));
  await seed('TNM010', FRI, day(FRI, ['08:20', null, null, null]));
  await s.h.cache.refresh();
  return s;
}

/** `figure` của ô `label` trong section metrics `heading` của báo cáo. */
function reportFigure(r: ReportDto, heading: string, label: string): ReportFigureDto | undefined {
  const section = r.sections.find((x) => x.kind === 'metrics' && x.heading === heading);
  if (section?.kind !== 'metrics') throw new Error(`báo cáo không có metrics "${heading}"`);
  const item = section.items.find((i) => i.label === label);
  if (item === undefined) throw new Error(`"${heading}" không có ô "${label}"`);
  return item.figure;
}

const reportValue = (r: ReportDto, heading: string, label: string) => {
  const section = r.sections.find((x) => x.kind === 'metrics' && x.heading === heading);
  return section?.kind === 'metrics' ? section.items.find((i) => i.label === label)?.value : undefined;
};

describe('5-day trend: cùng xu hướng với báo cáo ngày', () => {
  test('Admin, CEO, owner: On-time và Attendance 5 ngày bằng figure của báo cáo ngày Admin', async () => {
    const s = await seededWeek('15:00');
    const report = await s.report(ADMIN);
    for (const upn of [ADMIN, CEO, OWNER]) {
      const trend = (await s.overview(upn)).trend;
      expect(trend.onTime).toEqual(reportFigure(report, 'Rates', 'On-time'));
      expect(trend.attendance?.figure).toEqual(reportFigure(report, 'Rates', 'Attendance'));
    }
    const { onTime } = (await s.overview()).trend;
    // Hôm nay 3 mốc In: TNM001 sáng, chiều đúng giờ; TNM010 muộn.
    expect(onTime.value).toBeCloseTo(2 / 3);
    expect(onTime.trend?.map((p) => p.label)).toEqual(['07/12/2026', '08/12/2026', '09/12/2026', '10/12/2026', '11/12/2026']);
    expect(onTime.trend?.map((p) => p.display)).toEqual(['75.0%', '75.0%', '100.0%', '75.0%', '66.7%']);
  });

  test('Head: chỉ On-time của Unit mình, bằng figure của báo cáo ngày Head; không có Attendance', async () => {
    const s = await seededWeek('15:00');
    const trend = (await s.overview(HEAD)).trend;
    expect(trend.onTime).toEqual(reportFigure(await s.report(HEAD), 'On-time', 'On-time rate'));
    // Ocean: TNM001, TNM010. Thứ 4 chỉ TNM001 vào sáng đúng giờ; Thứ 5 TNM010 đúng giờ cả hai ca.
    expect(trend.onTime.trend?.map((p) => p.display)).toEqual(['100.0%', '75.0%', '100.0%', '100.0%', '66.7%']);
    expect(trend).not.toHaveProperty('attendance');
  });

  test('Ngày lễ không phải một điểm: lùi thêm một ngày làm việc, hôm nay so với ngày làm việc liền trước', async () => {
    const s = await seededWeek('15:00');
    s.h.repos.holidays.seed([{ date: parseLocalDate(THU), name: 'Ngày lễ thử' }]);
    await s.h.cache.refresh();
    const { onTime } = (await s.overview()).trend;
    expect(onTime.trend?.map((p) => p.label)).toEqual(['04/12/2026', '07/12/2026', '08/12/2026', '09/12/2026', '11/12/2026']);
    expect(onTime.compare?.display).toBe('100.0%');
    expect(onTime).toEqual(reportFigure(await s.report(), 'Rates', 'On-time'));
  });
});

describe('5-day trend: Ca đang mở', () => {
  test('còn ca mở trong ngày thì có số ca, bằng "Open shifts" của báo cáo; ngày đã đóng (23:59) thì 0', async () => {
    const s = await seededWeek('15:00');
    // 15:00: khung In chiều còn mở tới 17:30 nên ca chiều của cả 8 người phải chấm đều còn mở.
    expect((await s.overview()).trend.attendance!.openShifts).toBe(8);
    expect(reportValue(await s.report(), 'Active personnel', 'Open shifts')).toBe('8');

    s.h.clock.set(vn(FRI, '23:59'));
    expect((await s.overview()).trend.attendance!.openShifts).toBe(0);
    expect(reportValue(await s.report(), 'Active personnel', 'Open shifts')).toBe('0');
  });
});
