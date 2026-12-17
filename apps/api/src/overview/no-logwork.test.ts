// Khối "No logwork yet" của Overview (#210): Head thấy thành viên phải logwork mà chưa có dòng nào, từ 15:00.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { LABELS } from '../reports/labels.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, DAY, HEAD, OWNER, overviewSetup, type OverviewSetup } from './testing.js';

/** `personnelId` ghi một dòng logwork cho hôm nay. */
async function addLine(s: OverviewSetup, personnelId: string) {
  await s.h.repos.logworkEntries.add({
    personnelId,
    workDate: parseLocalDate(DAY),
    addedAt: s.h.clock.now(),
    category: 'Dev',
    content: 'Làm Overview',
    links: [],
    detail: null,
  });
}

const ids = (people: { personnelId: string }[] | undefined) => people?.map((p) => p.personnelId);

describe('No logwork yet: chỉ Head, từ 15:00', () => {
  test('14:59 chưa có khối; 15:00 liệt kê người của Unit phải logwork mà chưa có dòng nào', async () => {
    const s = overviewSetup('14:59');
    expect(await s.overview(HEAD)).not.toHaveProperty('noLogwork');

    s.h.clock.set(vn(DAY, '15:00'));
    expect(await s.overview(HEAD)).toMatchObject({
      noLogwork: [
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A' },
        { personnelId: 'TNM010', fullName: 'Phạm Head Ocean' },
      ],
    });
  });

  test('người thêm một dòng thì rời danh sách; cả Unit có dòng thì danh sách rỗng', async () => {
    const s = overviewSetup('15:30');
    await addLine(s, 'TNM001');
    const o = await s.overview(HEAD);
    expect(ids(o.noLogwork)).toEqual(['TNM010']);
    // Cùng danh sách với mục "Without Logwork" của báo cáo ngày Head lúc này.
    const section = (await s.report(HEAD)).sections.find((x) => x.heading === LABELS.headDaily.headings.noLogwork);
    expect(section).toMatchObject({ kind: 'list', items: [{ text: 'Phạm Head Ocean' }] });

    await addLine(s, 'TNM010');
    expect((await s.overview(HEAD)).noLogwork).toEqual([]);
  });

  test('người không phải logwork không bao giờ có trong danh sách', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, logworkRequired: false } : e));
    const s = overviewSetup('16:00', { employees });
    expect(ids((await s.overview(HEAD)).noLogwork)).toEqual(['TNM010']);
  });

  test('ngày không làm việc (Thứ 7): không có khối', async () => {
    const s = overviewSetup('15:00', { date: '2026-12-12' });
    expect(await s.overview(HEAD)).not.toHaveProperty('noLogwork');
  });

  test('Admin, CEO và owner không nhận khối này', async () => {
    const s = overviewSetup('16:00');
    for (const upn of [ADMIN, CEO, OWNER]) {
      expect(await s.overview(upn)).not.toHaveProperty('noLogwork');
    }
  });
});
