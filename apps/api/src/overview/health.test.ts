// Khối "Operational health" của Overview (#206): thông báo gửi lỗi và lỗi dữ liệu, cùng hàm với báo cáo ngày Admin.
import type { OverviewDto, ReportDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { LABELS } from '../reports/labels.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, DAY, HEAD, OWNER, overviewSetup, type OverviewSetup } from './testing.js';

const H = LABELS.adminDaily.headings;

/** Pixel chỉ còn một Head: fixture mặc định có Unit Pixel hai Head, là một lỗi dữ liệu. */
const CLEAN = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM012' ? { ...e, role: 'Member' as const } : e));

/** Một thông báo của hôm nay vào hàng đợi lúc giờ đồng hồ đang chỉ; `error` khác undefined thì flow ghi Lỗi. */
async function notification(s: OverviewSetup, key: string, recipient: string, error?: string) {
  await s.h.repos.notifications.enqueue({ key, recipient, kind: 'CHECK_IN', target: 'user', workDate: parseLocalDate(DAY), card: {} });
  if (error !== undefined) s.h.repos.notifications.markFailed(key, error);
}

const listItems = (report: ReportDto, heading: string) => {
  const section = report.sections.find((x) => x.heading === heading);
  if (section?.kind !== 'list') throw new Error(`báo cáo không có mục ${heading}`);
  return section.items.map((i) => i.text);
};

const health = (o: OverviewDto) => {
  if (o.health === undefined) throw new Error('không có khối Operational health');
  return o.health;
};

describe('Operational health', () => {
  test('không có lỗi: hai danh sách rỗng', async () => {
    const s = overviewSetup('09:00', { employees: CLEAN });
    await notification(s, 'N-OK', 'tnm001@tenomad.test');
    expect(health(await s.overview())).toEqual({ notificationFailures: [], dataErrors: [] });
  });

  test('thông báo gửi Lỗi và Chờ gửi từ 15 phút; lỗi dữ liệu; bằng đúng hai mục của báo cáo ngày Admin', async () => {
    const s = overviewSetup('08:00');
    await notification(s, 'N-FAIL', 'tnm001@tenomad.test', 'Không tìm thấy người nhận');
    await notification(s, 'N-STALE', 'tnm003@tenomad.test');
    s.h.clock.set(vn(DAY, '08:10'));
    await notification(s, 'N-FRESH', 'tnm002@tenomad.test');
    s.h.clock.set(vn(DAY, '08:20'));

    const h = health(await s.overview());
    expect(h.notificationFailures).toEqual([
      { recipient: 'tnm001@tenomad.test', type: 'Check-in', error: 'Không tìm thấy người nhận' },
      { recipient: 'tnm003@tenomad.test', type: 'Check-in', error: null },
    ]);
    expect(h.dataErrors).toEqual([LABELS.dataErrors.unitHeadCount('Pixel', 2)]);

    const report = await s.report();
    expect(h.dataErrors).toEqual(listItems(report, H.dataErrors));
    expect(listItems(report, H.notifications)).toHaveLength(h.notificationFailures.length);
  });

  test('ngày không làm việc vẫn có khối', async () => {
    const s = overviewSetup('09:00', { date: '2026-12-12' });
    expect(health(await s.overview()).dataErrors).toEqual([LABELS.dataErrors.unitHeadCount('Pixel', 2)]);
  });

  test('CEO và owner có khối; Head không bao giờ nhận, kể cả khi có lỗi', async () => {
    const s = overviewSetup('09:00');
    await notification(s, 'N-FAIL', 'tnm001@tenomad.test', 'lỗi');
    for (const upn of [CEO, OWNER, ADMIN]) {
      expect(health(await s.overview(upn)).notificationFailures).toHaveLength(1);
    }
    expect(await s.overview(HEAD)).not.toHaveProperty('health');
  });
});
