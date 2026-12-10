/**
 * UAT #14. Spec gốc mục III: "18:15 gửi Executive Report cho CEO → Thẻ gửi Kênh CEO/BOM (đủ 7 chỉ số KPI vĩ mô:
 * Attendance, On-time, Absence, Exceptions, Pending)." 7 chỉ số theo spec mục 2.2 phần 3: Personnel, Attendance Rate,
 * On-time Rate, Absence, Exceptions, Pending Approval (chờ Head), Pending HR.
 * Design: mục 11 (Attendance Rate = ca hoàn thành / ca phải làm, bỏ P, Ô, L và ca đang mở khỏi mẫu số, Ro
 * trong mẫu số; On-time Rate theo lượt In; vi phạm từ describeDay; chỉ người AttendanceRequired = Có; "Chờ Head" nhóm theo
 * Unit; "Chờ Admin" gồm đơn không có người duyệt; nơi nhận CEO: chat 1-1, thêm kênh BOM nếu cấu hình), mục 8 (18:15).
 * Spec khác design: Attendance Rate tính theo ca, không theo người (design 13 #4); "Pending HR" là "Chờ Admin" (design
 * 13 #11). Báo cáo CEO không có tên nhân viên (spec 2.3 phần 4). Dữ liệu: report-day.ts.
 * Issue #39 thay spec gốc: CEO nhận link lúc 18:00 và báo cáo ngày chỉ còn 4 tỷ lệ (bỏ Personnel và các mục đơn chờ).
 *
 * Tính tay cho 08/12 lúc 18:15 (9 người phải chấm công):
 * - Attendance: ca hoàn thành TNM001 2 (sáng Muộn, ân hạn đang chờ vẫn là ca đã làm), TNM002 2, TNM010 1, TNM011 1,
 *   TNM020 2, TNM021 2 = 10. Mẫu số: bỏ 2 ca P của TNM003 và ca chiều đang mở của TNM011; 10 + ca chiều Ro của TNM010
 *   + 2 ca Ro của TNM012 + 2 ca Ro của TNM040 = 15.
 * - On-time: 11 lượt In, chỉ In sáng 08:20 của TNM001 muộn.
 * - Absence: 2 ca P của TNM003 và 5 ca Ro (TNM010 chiều, TNM012 2 ca, TNM040 2 ca) = 7 ca của 4 người.
 * - Exceptions: 0. Ca Ro không phải vi phạm (ADR 0001); muộn có ân hạn đang chờ chưa là vi phạm.
 * - Chờ Head: 0. Chờ Admin: LATE_GRACE của TNM001.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import type { Harness } from '../../src/jobs/testing/harness.js';
import { loadReport } from '../../src/site/reports.js';
import type { ReportDocument } from '../../src/shared/ports/reports.js';
import { DAY2, reportDay } from './report-day.js';
import { d, metricsOf, reportsSent, textOf } from './support.js';

let h: Harness;
let doc: ReportDocument;

beforeAll(async () => {
  ({ h } = await reportDay());
  // Nội dung dựng như trang báo cáo vai CEO, ở giờ 18:15 của bản tính tay.
  h.clock.set(vn(DAY2, '18:15'));
  doc = await loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'CEO' }, date: d(DAY2) });
});

describe('UAT #14: báo cáo ngày vai CEO', () => {
  it('18:00 CEO nhận link báo cáo ngày vai Admin (ADR 0012)', () => {
    const sent = reportsSent(h, 'DAILY', 'Admin').filter((r) => r.workDate === DAY2);
    expect(sent.filter((r) => r.to === 'TNM030').map((r) => [r.to, r.at])).toEqual([['TNM030', vn(DAY2, '18:00')]]);
    expect(reportsSent(h, 'DAILY', 'CEO')).toEqual([]);
  });

  it('chỉ tỷ lệ toàn công ty (issue #39), số liệu tính tay theo design mục 11', () => {
    expect(doc.sections.map((s) => s.heading)).toEqual(['Operational Metrics']);
    expect(metricsOf(doc, 'Operational Metrics')).toEqual({
      'Attendance Rate': expect.stringContaining('(10/15 shifts, 1 open)') as string,
      'On-time Rate': expect.stringContaining('(10/11)') as string,
      Absence: '7 shifts (4 people)',
      Exceptions: '0',
    });
  });

  it('báo cáo CEO không có tên nhân viên', () => {
    const text = textOf(doc);
    for (const name of ['Nguyễn Văn A', 'Trần Thị B', 'Lê Văn C', 'Phạm Head Ocean', 'Võ Head Pixel 1', 'Đỗ Head Pixel 2', 'Đặng Văn E']) {
      expect(text).not.toContain(name);
    }
  });
});
