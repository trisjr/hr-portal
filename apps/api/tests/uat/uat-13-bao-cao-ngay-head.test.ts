/**
 * UAT #13. Spec gốc mục III: "18:00 gửi Unit Report cho Head → Thẻ gửi riêng từng Head (kèm danh sách yêu cầu giải trình
 * Pending Approval để duyệt 1 chạm)." Spec mục 2.2 phần 2: Nhân sự, Chấm công, Vắng mặt, Đi muộn, Giải trình chờ Head,
 * Ngoại lệ; nút [Phê duyệt (1 chạm)] / [Từ chối].
 * Design: mục 11 (báo cáo Head chỉ có đơn có Approver là chính Head đó, theo Unit; chỉ dữ liệu Unit của Head), mục 9
 * (LATE_GRACE do Admin duyệt; Unit không có đúng 1 Head thì đơn về Admin; người không có quyền bấm Duyệt chỉ nhận
 * thông báo riêng). Plan P2 Q19 (Unit có 2 Head thì cả hai thấy báo cáo Unit).
 * Issue #39: 18:00 mỗi Head nhận thẻ 1-1 có link báo cáo vai Head của Unit mình. Nội dung báo cáo Head dựng như trang
 * báo cáo (`loadReport`), còn thẻ link là khẳng định riêng.
 * Spec khác design: đơn đi muộn do Admin duyệt nên không có trong báo cáo Head (design 13 #9). Từ issue #34 mọi đơn do Admin
 * quyết, Head không duyệt gì: báo cáo Head không còn đơn chờ và Head bấm Duyệt 1 chạm thì bị từ chối. Dữ liệu: report-day.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { unitOf } from '../../src/reports/testing/fixtures.js';
import type { Harness } from '../../src/jobs/testing/harness.js';
import { loadReport } from '../../src/site/reports.js';
import type { ReportDocument } from '../../src/shared/ports/reports.js';
import { DAY2, reportDay, UNREACHED_NAME } from './report-day.js';
import { d, listOf, metricsOf, rankingOf, reportsSent, textOf } from './support.js';

let h: Harness;
let ocean: ReportDocument;
let pixel: ReportDocument;

beforeAll(async () => {
  ({ h } = await reportDay());
  h.clock.set(vn(DAY2, '18:00'));
  ocean = await loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'Head', unit: unitOf('Ocean') }, date: d(DAY2) });
  pixel = await loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'Head', unit: unitOf('Pixel') }, date: d(DAY2) });
});

describe('UAT #13: báo cáo ngày vai Head', () => {
  it('18:00 mỗi Head nhận link báo cáo ngày vai Head của Unit mình', () => {
    const sent = reportsSent(h, 'DAILY', 'Head').filter((r) => r.workDate === DAY2);
    expect(sent.map((r) => [r.to, r.audience, r.at])).toEqual([
      ['TNM010', { role: 'Head', unit: unitOf('Ocean') }, vn(DAY2, '18:00')],
      ['TNM011', { role: 'Head', unit: unitOf('Pixel') }, vn(DAY2, '18:00')],
      ['TNM012', { role: 'Head', unit: unitOf('Pixel') }, vn(DAY2, '18:00')],
    ]);
  });

  it('báo cáo Ocean: chỉ người Ocean; quân số 3, có mặt 2; đi muộn, vắng mặt đúng người', () => {
    const doc = ocean;
    expect(metricsOf(doc, 'Headcount')).toEqual({ Members: '3', Present: '2' });
    expect(rankingOf(doc, 'Late').map((r) => r.label)).toEqual(['Nguyễn Văn A']);
    expect(listOf(doc, 'Absent')).toEqual([`${UNREACHED_NAME}: no punch data yet`]);
    const text = textOf(doc);
    for (const outsider of ['Lê Văn C', 'Võ Head Pixel 1', 'Đỗ Head Pixel 2', 'Trần Thị B']) expect(text).not.toContain(outsider);
  });

  it('Head không có mục đơn chờ: mọi đơn của Unit về Admin', () => {
    expect(ocean.sections.map((s) => s.heading)).not.toContain('Pending Your Approval');
    expect(pixel.sections.map((s) => s.heading)).not.toContain('Pending Your Approval');
    expect(textOf(ocean)).not.toContain('Late grace');
  });
});
