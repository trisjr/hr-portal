// Mail nhắc đi muộn (ADR 0019): tiêu đề và HTML theo mẫu của HR (#336). Outlook bỏ qua `<style>` và bố cục không phải bảng,
// nên mọi kiểu nằm ở thuộc tính `style`; khối `<style>` duy nhất là media query cho điện thoại.
import { formatDate, formatTime } from '../shared/format.js';
import { escapeHtml } from '../shared/html.js';
import type { ShiftName } from '../shared/model/attendance.js';
import type { LateCheckIn } from '../shared/model/late-reminder.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import type { LocalDate } from '../shared/time.js';

export interface LateReminderMail {
  fullName: string;
  /** `MM/YYYY`. */
  month: string;
  /** Số liệu tính đến ngày nào khi tháng chưa hết; tháng đã hết thì `null`. */
  asOf: LocalDate | null;
  lines: LateCheckIn[];
  shifts: ShiftConfig;
  /** Phản hồi trước 17:00 ngày này. */
  replyBy: LocalDate;
}

const SHIFT_LABELS: Record<ShiftName, string> = { MORNING: 'Sáng', AFTERNOON: 'Chiều' };

const FONT = "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;";
const PARAGRAPH = `${FONT} font-size: 14px; line-height: 1.65; color: #334155;`;

function headerCell(label: string, width: string, color = '#F8FAFC'): string {
  return `<th width="${width}" class="cell" align="center" style="padding: 11px 8px; ${FONT} font-size: 13px; font-weight: 700; color: ${color};">${label}</th>`;
}

function cell(content: string, style: string): string {
  return `<td class="cell" align="center" style="padding: 11px 8px; border-bottom: 1px solid #E2E8F0; ${FONT} font-size: 13px; ${style}">${content}</td>`;
}

function badge(label: string, colors: string): string {
  return `<span class="badge" style="display: inline-block; padding: 3px 10px; line-height: 1.3; font-weight: 600; ${colors} border-radius: 999px; white-space: nowrap;">${label}</span>`;
}

const GRACE: Record<LateCheckIn['grace'], string> = {
  NONE: '&nbsp;',
  APPROVED: badge('Đã duyệt ân hạn', 'color: #065F46; background-color: #ECFDF5; border: 1px solid #A7F3D0;'),
  PENDING: badge('Chờ duyệt ân hạn', 'color: #92400E; background-color: #FFFBEB; border: 1px solid #FDE68A;'),
};

function lineRow(line: LateCheckIn, index: number): string {
  const background = index % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
  return `<tr bgcolor="${background}" style="background-color: ${background};">
${cell(formatDate(line.date), 'color: #1E293B; font-weight: 600;')}
${cell(SHIFT_LABELS[line.shift], 'color: #475569;')}
${cell(formatTime(line.checkIn), 'color: #0F172A; font-weight: 700;')}
${cell(`${line.lateMinutes} phút`, 'color: #B45309; font-weight: 700;')}
${cell(GRACE[line.grace], 'color: #475569;')}
</tr>`;
}

export function renderLateReminderMail(mail: LateReminderMail): { subject: string; html: string } {
  const heading = `TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG ${mail.month}`;
  const subject = `${heading} | Notification - Tenomad Co., Ltd`;
  const period = mail.asOf === null ? mail.month : `${mail.month} (tính đến ${formatDate(mail.asOf)})`;
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${subject}</title>
<style>
@media only screen and (max-width: 600px) {
.outer { padding: 10px 6px !important; }
.pad { padding: 22px 14px !important; }
.card { padding: 6px !important; }
.cell { padding: 10px 3px !important; font-size: 12px !important; }
.badge { white-space: normal !important; border-radius: 10px !important; padding: 3px 6px !important; }
}
</style>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#F1F5F9">
<tr>
<td class="outer" align="center" style="padding: 40px 10px;">
<table role="presentation" width="650" cellspacing="0" cellpadding="0" border="0" bgcolor="#FFFFFF" style="width: 100%; max-width: 650px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; border-collapse: separate; overflow: hidden;">
<tr>
<td class="pad" align="center" bgcolor="#1F2937" style="padding: 32px 30px; background-color: #1F2937; background-image: linear-gradient(135deg, #111827 0%, #1F2937 50%, #374151 100%);">
<p style="margin: 0; ${FONT} font-size: 22px; font-weight: 800; letter-spacing: 1.5px; color: #FEB806;">TENOMAD</p>
<h1 style="margin: 10px 0 0 0; ${FONT} font-size: 18px; font-weight: 700; letter-spacing: 0.4px; line-height: 1.4; color: #F8FAFC;">${heading}</h1>
</td>
</tr>
<tr>
<td class="pad" align="left" style="padding: 32px 30px;">
<p style="margin: 0 0 14px 0; ${PARAGRAPH}"><strong>Thân gửi ${escapeHtml(mail.fullName)},</strong></p>
<p style="margin: 0 0 20px 0; ${PARAGRAPH}">Căn cứ quy định về thời giờ làm việc và Nội quy lao động của Công ty, Tenomad gửi bạn thông tin tổng hợp các lượt check-in muộn trong tháng ${period}:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#F8FAFC" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; border-collapse: separate;">
<tr>
<td class="card" style="padding: 18px;">
<table width="100%" cellspacing="0" cellpadding="0" border="0" style="border: 1px solid #E2E8F0; border-radius: 8px; border-collapse: separate; overflow: hidden;">
<tr bgcolor="#1E293B" style="background-color: #1E293B;">
${headerCell('Ngày', '20%')}
${headerCell('Ca', '14%')}
${headerCell('Check-in', '18%')}
${headerCell('Muộn', '18%', '#FEB806')}
${headerCell('Trạng thái', '30%')}
</tr>
${mail.lines.map(lineRow).join('\n')}
</table>
</td>
</tr>
</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 22px 0;">
<tr>
<td align="left" bgcolor="#FFFBEB" style="padding: 16px 18px; background-color: #FFFBEB; border-left: 4px solid #FEB806; border-radius: 8px;">
<p style="margin: 0 0 8px 0; ${FONT} font-size: 14px; font-weight: 700; color: #92400E; text-align: center;">Lưu ý:</p>
<ul style="margin: 0; padding-left: 18px; ${PARAGRAPH}">
<li style="margin-bottom: 6px;">Khung giờ bắt đầu làm việc: <strong>${mail.shifts.morning.start} (ca sáng)</strong> và <strong>${mail.shifts.afternoon.start} (ca chiều)</strong>.</li>
<li style="margin-bottom: 6px;">Nếu trễ dưới 30 phút và có lý do, bạn nhập lý do ngay khi check-in để xin ân hạn (tối đa 1 lần/tuần). Trường hợp khác, vui lòng báo HR.</li>
<li>Dữ liệu check-in là căn cứ theo dõi việc tuân thủ thời giờ làm việc, đồng thời phục vụ xem xét xử lý các trường hợp vi phạm theo Nội quy lao động của Công ty.</li>
</ul>
</td>
</tr>
</table>
<p style="margin: 0 0 14px 0; ${PARAGRAPH}">Nếu có sai sót hoặc cần đối soát dữ liệu, vui lòng phản hồi email này trước <strong>17:00 ngày ${formatDate(mail.replyBy)}</strong> để HR kiểm tra và hỗ trợ.</p>
<p style="margin: 0; ${PARAGRAPH}">Trân trọng,</p>
</td>
</tr>
<tr>
<td class="pad" bgcolor="#0F172A" style="padding: 24px 30px; background-color: #0F172A;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr>
<td align="left" valign="middle" style="${FONT} font-size: 16px; font-weight: 800; letter-spacing: 0.6px; color: #FEB806;">TENOMAD x MOON NOMAD</td>
<td align="right" valign="middle">
<p style="margin: 0 0 4px 0; ${FONT} font-size: 14px; font-weight: 700; line-height: 1.4; color: #F8FAFC;">Human Resources</p>
<p style="margin: 0; ${FONT} font-size: 13px; line-height: 1.4; color: #94A3B8;">Email: <a href="mailto:hr@tenomad.com" style="color: #FEB806; text-decoration: none; font-weight: 600;">hr@tenomad.com</a></p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>
`;
  return { subject, html };
}
