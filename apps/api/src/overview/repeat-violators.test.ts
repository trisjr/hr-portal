// Khối Người vi phạm lặp lại của Overview (#209): tuần này tới hôm nay, cùng quy tắc với báo cáo tuần.
import type { ReportDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { vn } from '../bot/testing/fixtures.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, HEAD, OWNER, overviewSetup } from './testing.js';

const FRI_BEFORE = '2026-12-04';
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';

/** Ngày đủ 4 mốc; `late`: In sáng 08:40 (muộn, không ân hạn); `early`: Out chiều 17:00 (về sớm). */
function fullDay(date: string, o: { late?: boolean; early?: boolean }): Partial<AttendanceRecord> {
  return {
    inMorning: vn(date, o.late ? '08:40' : '08:00'),
    outMorning: vn(date, '12:00'),
    inAfternoon: vn(date, '13:30'),
    outAfternoon: vn(date, o.early ? '17:00' : '17:30'),
  };
}

/**
 * Thứ 4 lúc 10:00, GoLiveDate từ tuần trước, ghi thẳng bản ghi (không chạy job). Tuần này: TNM003 (Pixel) 3 vi phạm,
 * TNM001 (Ocean) 2, TNM002 1 (thêm 1 vi phạm Thứ 6 tuần trước, không tính).
 */
async function seededWeek() {
  const s = overviewSetup('10:00', { date: WED, goLiveDate: '2026-11-30' });
  const seed = (id: string, date: string, patch: Partial<AttendanceRecord>) => {
    const base = emptyRecord(s.h.people.find((p) => p.personnelId === id)!, parseLocalDate(date));
    return s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
  };
  await seed('TNM003', MON, fullDay(MON, { late: true, early: true }));
  await seed('TNM003', TUE, fullDay(TUE, { late: true }));
  await seed('TNM001', MON, fullDay(MON, { late: true }));
  await seed('TNM001', TUE, fullDay(TUE, { late: true }));
  await seed('TNM002', FRI_BEFORE, fullDay(FRI_BEFORE, { late: true }));
  await seed('TNM002', MON, fullDay(MON, { late: true }));
  await seed('TNM002', TUE, fullDay(TUE, {}));
  await s.h.cache.refresh();
  return s;
}

/** Mục Người vi phạm lặp lại của báo cáo tuần này (tên mục khác nhau giữa Admin và Head). */
async function weeklyRanking(s: Awaited<ReturnType<typeof seededWeek>>, upn: string) {
  const res = await s.get(`/api/reports/tuan/${WED}`, upn);
  expect(res.status).toBe(200);
  const report = (await res.json()) as ReportDto;
  const section = report.sections.find((x) => x.kind === 'ranking' && x.emptyText === 'No repeat violators');
  if (section?.kind !== 'ranking') throw new Error('báo cáo tuần không có mục Người vi phạm lặp lại');
  return section.rows.map((r) => [r.label, r.value]);
}

describe('Người vi phạm lặp lại tuần này', () => {
  test('từ 2 vi phạm từ Thứ 2 tới hôm nay, nhiều vi phạm trước; 1 vi phạm thì không; tuần trước không tính', async () => {
    const s = await seededWeek();
    const expected = [
      { personnelId: 'TNM003', fullName: 'Lê Văn C', count: 3 },
      { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', count: 2 },
    ];
    for (const upn of [ADMIN, CEO, OWNER]) expect((await s.overview(upn)).repeatViolators).toEqual(expected);
    expect(await weeklyRanking(s, ADMIN)).toEqual(expected.map((v) => [v.fullName, v.count]));
  });

  test('Head chỉ thấy người của Unit mình, như báo cáo tuần Head', async () => {
    const s = await seededWeek();
    const list = (await s.overview(HEAD)).repeatViolators;
    expect(list).toEqual([{ personnelId: 'TNM001', fullName: 'Nguyễn Văn A', count: 2 }]);
    expect(await weeklyRanking(s, HEAD)).toEqual([['Nguyễn Văn A', 2]]);
  });

  test('không ai đủ 2 vi phạm: danh sách rỗng', async () => {
    const s = overviewSetup('10:00', { date: WED });
    expect((await s.overview(ADMIN)).repeatViolators).toEqual([]);
    expect((await s.overview(HEAD)).repeatViolators).toEqual([]);
  });
});
