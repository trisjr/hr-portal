/**
 * UAT #12. Spec gốc mục III: "18:00 gửi Daily Report cho Admin → Thẻ kiểm soát gửi đúng Kênh Admin (đủ 10 nhóm chỉ số
 * chấm công, ngoại lệ & ca cần xử lý)." 10 nhóm theo spec mục 2.2 phần 1: Tổng nhân sự, Check-in, Check-out, Đúng giờ,
 * Đi muộn, Nghỉ phép, Thiếu dữ liệu, Giải trình, Ngoại lệ, Xử lý.
 * Design: mục 8 (chuỗi 18:00: quét rồi gửi báo cáo ngày Admin; ADR 0001 bỏ thông báo giải trình), mục 11 (mọi số đếm chỉ tính người
 * AttendanceRequired = Có; đã check-in, chưa check-out, đã check-out theo người; On-time Rate theo lượt In mọi nguồn; ca
 * đóng mà thiếu mốc ở mục thiếu dữ liệu; Ngoại lệ đếm theo RecordID trong ngày VN của At; Lỗi dữ liệu; Thông báo gửi lỗi
 * (design Power Automate mục 7); danh sách đơn chờ có nút duyệt 1 chạm, gồm đơn chờ Admin và đơn chờ Head), mục 5 (nơi nhận
 * Admin là các Admin Active và owner).
 * Spec khác design: On-time tính theo lượt check-in, không theo người (design 13 #4); thêm "Thông báo gửi lỗi", "Lỗi dữ liệu",
 * "Đơn chờ duyệt" (design mục 11). "Giải trình" đếm cả đơn xin ân hạn LATE_GRACE như ví dụ của spec 2.2 phần 2 ("giải
 * trình vào muộn"), theo plan P1 của reports-export.
 * Dữ liệu: tests/uat/report-day.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { HARNESS_OWNER_EMAIL } from '../../src/jobs/testing/harness.js';
import { loadReport } from '../../src/site/reports.js';
import type { ReportDocument } from '../../src/shared/ports/reports.js';
import { DAY2, GRACE_REQUEST, reportDay, UNREACHED_NAME } from './report-day.js';
import { d, listOf, metricsOf, rankingOf, reportsSent, sectionOf } from './support.js';

let sent: ReturnType<typeof reportsSent>;
let doc: ReportDocument;

beforeAll(async () => {
  const { h } = await reportDay();
  sent = reportsSent(h, 'Ngày', 'Admin').filter((r) => r.workDate === DAY2);
  // Jobs chỉ gửi link; nội dung dựng như trang báo cáo trên site, ở đúng giờ gửi.
  h.clock.set(vn(DAY2, '18:00'));
  doc = await loadReport(h.siteDeps, { period: 'Ngày', audience: { role: 'Admin' }, date: d(DAY2) });
});

describe('UAT #12: 18:00 báo cáo ngày cho Admin', () => {
  it('gửi đúng 1 lần cho mỗi Admin Active, CEO Active và owner, đúng 18:00:00', () => {
    expect(sent.map((r) => [r.to, r.at])).toEqual([
      ['TNM020', vn(DAY2, '18:00')],
      ['TNM021', vn(DAY2, '18:00')],
      ['TNM030', vn(DAY2, '18:00')],
      [HARNESS_OWNER_EMAIL, vn(DAY2, '18:00')],
    ]);
  });

  it('1. Tổng nhân sự Active: 9 người phải chấm công (không tính CEO)', () => {
    expect(metricsOf(doc, 'Total Active Personnel')).toMatchObject({ Active: '9', 'Open shifts': '1' });
  });

  it('2. Check-in: 6 trên 8 người phải làm (người nghỉ cả ngày không tính), chưa check-in: Đỗ Head Pixel 2, Đặng Văn E', () => {
    expect(metricsOf(doc, 'Check-in / Check-out')['Checked in']).toBe('6/8');
    expect(listOf(doc, 'Not Checked In')).toEqual(['Đỗ Head Pixel 2', UNREACHED_NAME]);
  });

  // Đã check-out theo người (design mục 11): TNM001, TNM002, TNM020, TNM021 và TNM010 (ca có In đều có Out, không còn ca mở;
  // ca chiều thiếu In của TNM010 nằm ở Thiếu dữ liệu).
  it('3. Check-out: 5 người đã tan ca, 1 người còn ca chiều đang mở (Võ Head Pixel 1)', () => {
    expect(metricsOf(doc, 'Check-in / Check-out')['Checked out']).toBe('5/6');
    expect(listOf(doc, 'Not Checked Out')).toEqual(['Võ Head Pixel 1']);
  });

  it('4. Đúng giờ: 10 trên 11 lượt check-in (gồm In sáng chấm hộ 08:00)', () => {
    expect(metricsOf(doc, 'Rates')['On-time']).toMatch(/\(10\/11\)$/);
  });

  it('5. Đi muộn: Nguyễn Văn A muộn 20 phút ca sáng', () => {
    expect(rankingOf(doc, 'Late')).toMatchObject([
      { label: 'Nguyễn Văn A', value: 20, display: '20 min', note: 'morning shift', tone: 'warning' },
    ]);
  });

  it('6. Nghỉ phép: Lê Văn C nghỉ P cả ngày', () => {
    expect(listOf(doc, 'Leave')).toEqual(['Lê Văn C: Annual leave (P) (full day)']);
  });

  // Issue #40: ca chưa In đã thành ca vắng (08:30, 14:00), nên nằm ở mục ca vắng chờ quyết, không ở Thiếu dữ liệu. Ca vắng
  // chưa quyết của ngày trước vẫn còn trong danh sách.
  // Ca chiều thiếu Out thành Ro lúc 23:59, sau báo cáo 18:00 của ngày đó, nên báo ở báo cáo của ngày làm việc kế tiếp.
  it('7. Thiếu dữ liệu: Nguyễn Văn A thiếu Out chiều 07/12; Phạm Head Ocean (chiều), Đỗ Head Pixel 2 và Đặng Văn E là ca vắng chờ quyết', () => {
    expect(listOf(doc, 'Missing Data')).toEqual(['Nguyễn Văn A: missing afternoon Check-out on 07/12/2026']);
    expect(listOf(doc, 'Absent Shifts Awaiting Decision').filter((t) => t.includes('08/12/2026'))).toEqual([
      `${UNREACHED_NAME}: morning shift on 08/12/2026, undecided`,
      `${UNREACHED_NAME}: afternoon shift on 08/12/2026, undecided`,
      'Đỗ Head Pixel 2: morning shift on 08/12/2026, undecided',
      'Đỗ Head Pixel 2: afternoon shift on 08/12/2026, undecided',
      'Phạm Head Ocean: afternoon shift on 08/12/2026, undecided',
    ]);
    expect(listOf(doc, 'Missing Logwork Awaiting Decision')).toEqual([]);
  });

  it('8. Đơn nộp trong ngày: đã gửi 1 (LATE_GRACE), chờ duyệt 1, không còn đơn giải trình', () => {
    expect(metricsOf(doc, 'Explanations')).toEqual({ Sent: '1', Pending: '1', Approved: '0', Rejected: '0' });
  });

  it('9. Ngoại lệ: 1 chấm công hộ, 2 lỗi dữ liệu', () => {
    expect(Object.values(metricsOf(doc, 'Exceptions'))).toEqual(['1', '2']);
  });

  it('10. Cần xử lý ngay: 1 ca thiếu Out kèm gợi ý chấm hộ, 1 đơn chờ Admin, 10 ca vắng chờ quyết, 2 lỗi dữ liệu', () => {
    const actions = listOf(doc, 'Immediate Actions');
    expect(actions).toHaveLength(14);
    expect(actions[0]).toBe('Nguyễn Văn A: missing afternoon Check-out, add by proxy punch if there is a valid reason');
    expect(actions).toContain('Nguyễn Văn A: Late grace request pending Admin approval');
    expect(actions.filter((a) => a.endsWith('Absent shift pending Admin approval'))).toHaveLength(10);
  });

  // Trần Thị B là Member không có Unit: không phải lỗi dữ liệu (chỉ Head bắt buộc có Unit).
  it('Lỗi dữ liệu: Out không có In, Unit 2 Head', () => {
    expect(listOf(doc, 'Data Errors').sort()).toEqual(
      [
        'Phạm Head Ocean: afternoon shift Out recorded without In',
        'Unit Pixel has 2 active Head(s) (requires exactly 1)',
      ].sort(),
    );
  });

  it('Thông báo gửi lỗi: thông báo Lỗi kèm lỗi, và thông báo Chờ gửi quá 15 phút', () => {
    expect(listOf(doc, 'Failed Notifications')).toEqual([
      'tnm040@tenomad.test: Check-in (Teams 502)',
      'tnm040@tenomad.test: Check-out (not sent after 15 minutes)',
    ]);
    expect(doc.sections.map((s) => s.heading)).not.toContain('Bot Not Installed');
  });

  it('Đơn chờ duyệt: đơn LATE_GRACE chờ Admin có nút duyệt 1 chạm', () => {
    const s = sectionOf(doc, 'Pending Approvals');
    if (s.kind !== 'list') throw new Error('cần danh sách');
    expect(s.items.map((i) => i.approvalRequestId)).toEqual([GRACE_REQUEST]);
  });
});
