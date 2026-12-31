import { describe, expect, test } from 'vitest';
import type { CardIntent } from '../shared/ports/card-sender.js';
import { parseLocalDate } from '../shared/time.js';
import { linkFor, loginLinkCard, notificationCard } from './notification-card.js';

const BASE = 'https://hr.example.com';
const workDate = parseLocalDate('2026-12-07');

const intents: Record<string, CardIntent> = {
  checkIn: { kind: 'CHECK_IN', workDate, shift: 'MORNING' },
  checkOut: { kind: 'CHECK_OUT', workDate, shift: 'AFTERNOON' },
  phoneCheckIn: { kind: 'PHONE_CHECK_IN', workDate, shift: 'MORNING' },
  approval: { kind: 'APPROVAL', workDate, requestId: 'MISSING_PUNCH-2026-12-07-TNM001-MORNING', outcome: null },
  reportDay: { kind: 'REPORT', workDate, period: 'DAILY', audience: { role: 'Admin' } },
  reportWeek: { kind: 'REPORT', workDate: parseLocalDate('2026-12-11'), period: 'WEEKLY', audience: { role: 'Admin' } },
  exportReady: { kind: 'EXPORT_READY', workDate, month: '11/2026', url: 'https://tenant.sharepoint.com/HR_Exports/a b.xlsx' },
  alert: { kind: 'ADMIN_ALERT', workDate, alertId: 'A1', message: 'Bot gặp lỗi <b>lạ</b>' },
  lateReminder: {
    kind: 'WEEKLY_LATE_REMINDER',
    workDate: parseLocalDate('2026-12-31'),
    lines: [{ date: parseLocalDate('2026-12-29'), shift: 'MORNING', checkIn: new Date('2026-12-29T01:20:00Z'), lateMinutes: 20, grace: 'APPROVED' }],
  },
};

describe('linkFor', () => {
  test('check-in, check-out, báo Check-in bằng điện thoại, Tin nhắc đi muộn mở trang Hôm nay', () => {
    for (const key of ['checkIn', 'checkOut', 'phoneCheckIn', 'lateReminder']) expect(linkFor(intents[key]!, BASE)).toBe('https://hr.example.com/');
  });

  test('đơn cần duyệt mở trang đơn, mã hóa requestId', () => {
    expect(linkFor(intents.approval!, BASE)).toBe(
      'https://hr.example.com/duyet/MISSING_PUNCH-2026-12-07-TNM001-MORNING',
    );
  });

  test('báo cáo ngày, báo cáo tuần', () => {
    expect(linkFor(intents.reportDay!, BASE)).toBe('https://hr.example.com/bao-cao/ngay/2026-12-07');
    expect(linkFor(intents.reportWeek!, BASE)).toBe('https://hr.example.com/bao-cao/tuan/2026-12-11');
  });

  test('bảng công tháng giữ nguyên url của file', () => {
    expect(linkFor(intents.exportReady!, BASE)).toBe('https://tenant.sharepoint.com/HR_Exports/a b.xlsx');
  });

  test('cảnh báo mở báo cáo ngày của ngày đó', () => {
    expect(linkFor(intents.alert!, BASE)).toBe('https://hr.example.com/bao-cao/ngay/2026-12-07');
  });
});

describe('notificationCard', () => {
  test.each(Object.entries(intents))('%s: đúng một nút Action.OpenUrl trỏ tới linkFor', (_, intent) => {
    const card = notificationCard(intent, BASE);
    expect(card.type).toBe('AdaptiveCard');
    expect(card.version).toBe('1.4');
    expect(card.actions).toHaveLength(1);
    expect(card.actions[0]!.type).toBe('Action.OpenUrl');
    expect(card.actions[0]!.url).toBe(linkFor(intent, BASE));
  });

  const blocks = (card: { body: unknown[]; actions: { title: string }[] }) => {
    const [heading, title, ...rest] = card.body as { text: string; weight?: string }[];
    return { heading: heading!.text, bold: heading!.weight, title: title!.text, lines: rest.map((b) => b.text), button: card.actions[0]!.title };
  };
  const view = (key: string) => blocks(notificationCard(intents[key]!, BASE));

  test('mọi thẻ có tiêu đề đậm [HR PORTAL - TENOMAD], kể cả thẻ đăng nhập', () => {
    for (const key of Object.keys(intents)) expect(view(key)).toMatchObject({ heading: '[HR PORTAL - TENOMAD]', bold: 'Bolder' });
    expect(blocks(loginLinkCard('https://hr.example.com/login/x'))).toMatchObject({
      heading: '[HR PORTAL - TENOMAD]',
      bold: 'Bolder',
      title: 'Sign in to HR Portal',
      button: 'Sign in',
    });
  });

  test('đơn đã xử lý: dòng ghi kết quả, người xử lý và giờ; nút vẫn mở đúng đơn', () => {
    const at = new Date('2026-12-07T02:12:00Z');
    const decided = (status: 'Accepted' | 'Pending' | 'Rejected' | 'Reopened'): CardIntent => ({
      ...(intents.approval as Extract<CardIntent, { kind: 'APPROVAL' }>),
      outcome: { status, by: 'Ngọc', at },
    });
    expect(blocks(notificationCard(decided('Accepted'), BASE))).toMatchObject({
      title: 'Approval request',
      lines: ['Accepted by Ngọc at 09:12'],
      button: 'View request',
    });
    expect(blocks(notificationCard(decided('Pending'), BASE)).lines).toEqual(['Pending by Ngọc at 09:12']);
    expect(blocks(notificationCard(decided('Rejected'), BASE)).lines).toEqual(['Rejected by Ngọc at 09:12']);
    expect(blocks(notificationCard(decided('Reopened'), BASE)).lines).toEqual(['Reopened by Ngọc at 09:12']);
    expect(notificationCard(decided('Accepted'), BASE).actions[0]!.url).toBe(linkFor(intents.approval!, BASE));
  });

  test('câu chữ từng loại theo design mục 5.4', () => {
    expect(view('checkIn')).toMatchObject({
      title: 'Morning check-in',
      lines: ['It is time to check-in for the morning shift on 07/12/2026.'],
      button: 'Open attendance page',
    });
    expect(view('checkOut')).toMatchObject({
      title: 'Afternoon check-out',
      lines: ['It is time to check-out for the afternoon shift on 07/12/2026.'],
      button: 'Open attendance page',
    });
    expect(view('phoneCheckIn')).toMatchObject({
      title: 'Checked in by phone',
      lines: [
        'You checked in by phone for the morning shift on 07/12/2026.',
        'Please make sure you have told HR or your Head.',
      ],
      button: 'Open attendance page',
    });
    expect(view('approval')).toMatchObject({
      title: 'Approval request',
      lines: ['A new request is waiting for an Admin decision.'],
      button: 'View request',
    });
    expect(view('reportDay')).toMatchObject({
      title: 'Daily report 07/12/2026',
      lines: ['The report is ready.'],
      button: 'View report',
    });
    expect(view('reportWeek').title).toBe('Weekly report W50');
    expect(view('exportReady')).toMatchObject({
      title: 'Timesheet 11/2026',
      lines: ['The timesheet export file is ready.'],
      button: 'Open file',
    });
    expect(view('alert')).toMatchObject({ title: 'Alert', button: "Open today's report" });
    expect(view('lateReminder')).toMatchObject({
      title: 'Late check-ins W53',
      lines: [
        'You checked in late in the week of 28/12/2026 to 03/01/2027:',
        '- 29/12/2026, morning shift: 08:20, 20 minutes late, grace approved',
      ],
      button: 'Open attendance page',
    });
  });

  test('body của ADMIN_ALERT chứa nguyên message', () => {
    expect(JSON.stringify(notificationCard(intents.alert!, BASE).body)).toContain('Bot gặp lỗi <b>lạ</b>');
  });
});
