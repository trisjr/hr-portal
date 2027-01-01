// Thẻ thông báo tĩnh cho Power Automate: tiêu đề, 1-3 dòng và đúng một nút mở trang trên site (design Power
// Automate mục 5.2, 5.4); Tin agent thì nút mở link người gửi đưa, không có link thì không có nút.
// Không có ô nhập, không có nút ghi dữ liệu.
import type { CardIntent } from '../shared/ports/card-sender.js';
import { formatDate, formatTime } from '../shared/format.js';
import { addDays, isoWeekOf, mondayOfIsoWeek } from '../shared/time.js';

export interface NotificationCard {
  type: 'AdaptiveCard';
  $schema: string;
  version: '1.4';
  body: unknown[];
  actions: { type: 'Action.OpenUrl'; title: string; url: string }[];
}

/** Trang trên site mà nút của thông báo mở. `baseUrl` không có `/` ở cuối. */
export function linkFor(intent: CardIntent, baseUrl: string): string {
  switch (intent.kind) {
    case 'CHECK_IN':
    case 'CHECK_OUT':
    case 'PHONE_CHECK_IN':
    case 'WEEKLY_LATE_REMINDER':
      return `${baseUrl}/`;
    case 'APPROVAL':
    case 'ABSENT_SHIFT':
      return `${baseUrl}/duyet/${encodeURIComponent(intent.requestId)}`;
    case 'ABSENT_DIGEST':
      return `${baseUrl}/bao-cao/ngay/${intent.workDate}`;
    case 'REPORT':
      return `${baseUrl}/bao-cao/${intent.period === 'DAILY' ? 'ngay' : 'tuan'}/${intent.workDate}`;
    case 'EXPORT_READY':
      return intent.url;
    case 'ADMIN_ALERT':
      return `${baseUrl}/bao-cao/ngay/${intent.workDate}`;
  }
}

interface Copy {
  title: string;
  lines: string[];
  button: string;
}

const shiftWord = (shift: string) => (shift === 'MORNING' ? 'morning' : shift === 'AFTERNOON' ? 'afternoon' : shift.toLowerCase());

function copyOf(intent: CardIntent): Copy {
  const date = formatDate(intent.workDate);
  switch (intent.kind) {
    case 'CHECK_IN':
    case 'CHECK_OUT': {
      const action = intent.kind === 'CHECK_IN' ? 'check-in' : 'check-out';
      const shift = shiftWord(intent.shift);
      return {
        title: `${shift.charAt(0).toUpperCase() + shift.slice(1)} ${action}`,
        lines: [`It is time to ${action} for the ${shift} shift on ${date}.`],
        button: 'Open attendance page',
      };
    }
    case 'PHONE_CHECK_IN':
      return {
        title: 'Checked in by phone',
        lines: [
          `You checked in by phone for the ${shiftWord(intent.shift)} shift on ${date}.`,
          'Please make sure you have told HR or your Head.',
        ],
        button: 'Open attendance page',
      };
    case 'APPROVAL': {
      const o = intent.outcome;
      return {
        title: 'Approval request',
        lines: [
          o === null
            ? 'A new request is waiting for an Admin decision.'
            : `${o.status}${o.by === null ? '' : ` by ${o.by}`} at ${formatTime(o.at)}`,
        ],
        button: 'View request',
      };
    }
    case 'REPORT': {
      const week = String(isoWeekOf(intent.workDate).week).padStart(2, '0');
      return {
        title: intent.period === 'DAILY' ? `Daily report ${date}` : `Weekly report W${week}`,
        lines: ['The report is ready.'],
        button: 'View report',
      };
    }
    case 'EXPORT_READY':
      return { title: `Timesheet ${intent.month}`, lines: ['The timesheet export file is ready.'], button: 'Open file' };
    case 'ADMIN_ALERT':
      return { title: 'Alert', lines: [intent.message], button: "Open today's report" };
    case 'ABSENT_SHIFT': {
      const o = intent.outcome;
      return {
        title: `Absent shift: ${intent.name}`,
        lines: [
          `${intent.name} has not checked in for the ${shiftWord(intent.shift)} shift on ${date}.`,
          o === null ? 'Waiting for an Admin decision.' : `${o.status}${o.by === null ? '' : ` by ${o.by}`} at ${formatTime(o.at)}`,
        ],
        button: 'Open absent shift',
      };
    }
    case 'ABSENT_DIGEST':
      return {
        title: `Absent ${shiftWord(intent.shift)} shift, ${intent.unit}`,
        lines: [`Not checked in for the ${shiftWord(intent.shift)} shift on ${date}:`, ...intent.names.map((n) => `- ${n}`)],
        button: "Open today's report",
      };
    case 'WEEKLY_LATE_REMINDER': {
      const week = isoWeekOf(intent.workDate);
      const monday = mondayOfIsoWeek(week);
      return {
        title: `Late check-ins W${String(week.week).padStart(2, '0')}`,
        lines: [
          `You checked in late in the week of ${formatDate(monday)} to ${formatDate(addDays(monday, 6))}:`,
          ...intent.lines.map(
            (l) =>
              `- ${formatDate(l.date)}, ${shiftWord(l.shift)} shift: ${formatTime(l.checkIn)}, ` +
              `${l.lateMinutes} minute${l.lateMinutes === 1 ? '' : 's'} late${l.grace === 'NONE' ? '' : `, grace ${l.grace.toLowerCase()}`}`,
          ),
        ],
        button: 'Open attendance page',
      };
    }
  }
}

/** Tiêu đề chung của mọi thẻ: tin đến từ "Workflows", nên dòng này cho người nhận biết là của HR Portal. */
const HEADING = { type: 'TextBlock', text: '[HR PORTAL - TENOMAD]', weight: 'Bolder', size: 'Medium', wrap: true };

const textBlock = (text: string) => ({ type: 'TextBlock', text, wrap: true });

/** Khung chung của mọi thẻ: dòng `HEADING`, tiêu đề đậm, các dòng `blocks` và nút (nếu có). */
function cardOf(title: string, blocks: object[], button: { title: string; url: string } | null): NotificationCard {
  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body: [HEADING, { ...textBlock(title), weight: 'Bolder' }, ...blocks],
    actions: button === null ? [] : [{ type: 'Action.OpenUrl', ...button }],
  };
}

const isListItem = (line: string) => /^\s*([-*+]|\d+[.)])\s/.test(line);

/**
 * Nội dung Tin agent cho một TextBlock: Teams chỉ hiểu `\n` giữa các mục danh sách, chỗ khác phải là `\n\n` mới xuống
 * dòng. Dòng ngoài danh sách bỏ thụt đầu, để Markdown không coi là khối code.
 */
function teamsText(content: string): string {
  const lines = content.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '');
  return lines
    .map((line, i) => {
      if (i === 0) return line;
      const inList = isListItem(line) && isListItem(lines[i - 1]!);
      return `${inList ? '\n' : '\n\n'}${isListItem(line) ? line : line.trimStart()}`;
    })
    .join('');
}

/** Thẻ Tin agent (ADR 0018): dòng người gửi do server thêm; nút ghi tên miền của `link`, không có link thì không có nút. */
export function agentMessageCard(m: { title: string; content: string; link: string | null; senderName: string }): NotificationCard {
  const url = m.link === null ? null : new URL(m.link);
  return cardOf(
    m.title.replace(/\s+/g, ' '),
    [textBlock(teamsText(m.content)), { ...textBlock(`Sent by ${m.senderName} via AI agent`), isSubtle: true, separator: true }],
    url === null ? null : { title: `Open ${url.host}`, url: url.href },
  );
}

/** Thẻ gửi link đăng nhập (spec mục 7). */
export function loginLinkCard(url: string): NotificationCard {
  return cardOf(
    'Sign in to HR Portal',
    [textBlock('Click the button below to sign in. This link can be used once and expires in 10 minutes.')],
    { title: 'Sign in', url },
  );
}

export function notificationCard(intent: CardIntent, baseUrl: string): NotificationCard {
  const { title, lines, button } = copyOf(intent);
  return cardOf(title, lines.map(textBlock), { title: button, url: linkFor(intent, baseUrl) });
}
