import type { MeDto, ReportDto, ReportFigureDto, ReportSectionDto, ReportTone } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { formatDate, todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/report-states.html?state=<tên>&theme=light|dark&date=YYYY-MM-DD`): dựng trang Báo cáo thật với `ReportDto`
 * giả cho từng vai và kỳ (chữ theo `apps/api/src/reports/labels.ts`), cùng các trạng thái đang tải, lỗi, list rỗng, ô rỗng và
 * bảng nhiều cột, để xem và chụp đủ trạng thái ở hai theme. Không nằm trong bản build vì Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'admin-day';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const DAY = todayVn();
const daysAgo = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const D = formatDate(DAY);

/** Tuần ISO dạng `W49/2026` như `formatWeek` của API. */
function isoWeek(ymd: string): string {
  const thursday = (d: Date) => new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * 86_400_000);
  const t = thursday(new Date(`${ymd}T00:00:00Z`));
  const first = thursday(new Date(Date.UTC(t.getUTCFullYear(), 0, 4)));
  const week = 1 + Math.round((t.getTime() - first.getTime()) / (7 * 86_400_000));
  return `W${String(week).padStart(2, '0')}/${t.getUTCFullYear()}`;
}
const W = isoWeek(DAY);

const item = (text: string) => ({ text, approvalRequestId: null });
const req = (id: string, text: string) => ({ text, approvalRequestId: id });
const metrics = (heading: string, items: [string, string][]): ReportSectionDto => ({
  kind: 'metrics',
  heading,
  items: items.map(([label, value]) => ({ label, value })),
});

type Tone = ReportTone;
const pct = (v: number | null) => (v === null ? '—' : `${(Math.round(v * 1000) / 10).toFixed(1)}%`);
const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayOf = (ymd: string) => (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7;
const dayLabel = (ymd: string) => `${WEEKDAY[weekdayOf(ymd)]} ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** Hôm nay và 4 ngày làm việc liền trước, cũ trước (như `recentWorkdays` của API). */
const WORKDAYS = (() => {
  const days = [DAY];
  for (let n = 1; days.length < 5; n++) if (weekdayOf(daysAgo(n)) < 5) days.unshift(daysAgo(n));
  return days;
})();
/** Thứ 2 tới hôm nay (tối đa thứ 6) của tuần đang xem. */
const WEEK_DAYS = Array.from({ length: Math.min(weekdayOf(DAY), 4) + 1 }, (_, i) => daysAgo(weekdayOf(DAY) - i));
/** Các ngày còn lại tới thứ 6: cột `upcoming` của lưới tuần, như `upcomingDates` của API. */
const UPCOMING_DAYS = Array.from({ length: Math.max(4 - weekdayOf(DAY), 0) }, (_, i) => daysAgo(-(i + 1)));
const WEEKS = [isoWeek(daysAgo(14)), isoWeek(daysAgo(7)), W];

function rate(values: (number | null)[], labels: string[], prevLabel: string): ReportFigureDto {
  const prev = values.at(-2) ?? null;
  return {
    value: values.at(-1) ?? null,
    max: 1,
    ...(prev === null ? {} : { compare: { label: prevLabel, value: prev, display: pct(prev) } }),
    trend: values.map((v, i) => ({ label: labels[i]!, value: v, display: pct(v) })),
  };
}

const SHIFT_PARTS: { label: string; tone: Tone }[] = [
  { label: 'On time', tone: 'good' },
  { label: 'Late', tone: 'warning' },
  { label: 'Leave', tone: 'neutral' },
  { label: 'Missing', tone: 'critical' },
];
const LEGEND: { code: string; label: string; tone: Tone }[] = [
  { code: 'X', label: 'On time', tone: 'good' },
  { code: 'min', label: 'Late, minutes', tone: 'warning' },
  { code: 'P', label: 'Annual leave', tone: 'neutral' },
  { code: 'Ô', label: 'Sick leave', tone: 'neutral' },
  { code: 'KL', label: 'Unpaid leave', tone: 'neutral' },
  { code: 'L', label: 'Holiday', tone: 'neutral' },
  { code: 'Ro', label: 'Missing data', tone: 'critical' },
  { code: 'Pending', label: 'Pending decision', tone: 'neutral' },
];
const MEANING: Record<string, string> = {
  X: 'on time', P: 'annual leave', 'Ô': 'sick leave', KL: 'unpaid leave', L: 'holiday', Ro: 'missing data', Pending: 'pending decision',
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Lưới tuần từ mẫu gọn: mỗi người một chuỗi 5 ngày "sáng chiều|…" (vd `X 12|Ro X|P P`), số là phút muộn, `.` là ô chưa
 * có mã. Chỉ lấy các ngày đã tới; ca chiều hôm nay còn mở. Trả về cả lưới lẫn cơ cấu ca theo ngày, tính từ cùng mẫu.
 */
function weekOf(people: [string, string][], gridHeading: string, emptyText: string) {
  const codes = people.map(([name, pattern]) => {
    const days = pattern.split('|').map((d) => d.trim().split(/\s+/));
    const cells = WEEK_DAYS.flatMap((_, d) => [0, 1].map((s) => (d === WEEK_DAYS.length - 1 && s === 1 ? '.' : (days[d]?.[s] ?? 'X'))));
    return { name, cells };
  });
  const isLate = (c: string) => /^\d+$/.test(c);
  const rows = codes
    .map((p) => ({ ...p, missing: p.cells.filter((c) => c === 'Ro').length, late: p.cells.filter(isLate).length }))
    .sort((a, b) => b.missing - a.missing || b.late - a.late || a.name.localeCompare(b.name, 'vi'));
  const missing = rows.reduce((n, r) => n + r.missing, 0);
  const late = rows.reduce((n, r) => n + r.late, 0);
  const matrix: ReportSectionDto = {
    kind: 'matrix',
    heading: gridHeading,
    summary: `${plural(rows.length, 'member')}, ${plural(WEEK_DAYS.length, 'day')}: ${missing} missing-data ${missing === 1 ? 'shift' : 'shifts'}, ${late} late ${late === 1 ? 'shift' : 'shifts'}.`,
    emptyText,
    columns: [
      ...WEEK_DAYS.flatMap((d) => [{ group: dayLabel(d), label: 'AM' }, { group: dayLabel(d), label: 'PM' }]),
      ...UPCOMING_DAYS.flatMap((d) => [
        { group: dayLabel(d), label: 'AM', upcoming: true },
        { group: dayLabel(d), label: 'PM', upcoming: true },
      ]),
    ],
    rows: rows.map((r) => ({
      label: r.name,
      cells: r.cells.map((c, i) => {
        if (c === '.') return null;
        const title = `${dayLabel(WEEK_DAYS[Math.floor(i / 2)]!)}, ${i % 2 === 0 ? 'morning' : 'afternoon'}: `;
        if (isLate(c)) return { code: c, tone: 'warning' as const, title: `${title}late ${c} min` };
        const tone: Tone = c === 'X' ? 'good' : c === 'Ro' ? 'critical' : 'neutral';
        return { code: c, tone, title: title + MEANING[c] };
      }).concat(UPCOMING_DAYS.flatMap(() => [null, null])),
    })),
    legend: LEGEND,
  };
  const byDay = WEEK_DAYS.map((d, i) => {
    const cells = codes.flatMap((p) => p.cells.slice(i * 2, i * 2 + 2));
    const count = (test: (c: string) => boolean) => cells.filter(test).length;
    return {
      label: dayLabel(d),
      values: [count((c) => c === 'X'), count(isLate), count((c) => ['P', 'Ô', 'KL'].includes(c)), count((c) => c === 'Ro')],
      open: count((c) => c === '.' || c === 'Pending'),
    };
  });
  const totals = SHIFT_PARTS.map((_, i) => byDay.reduce((n, r) => n + r.values[i]!, 0));
  const open = byDay.reduce((n, r) => n + r.open, 0);
  const all = totals.reduce((a, b) => a + b, 0) + open;
  const parts = [...SHIFT_PARTS.map((p, i) => [totals[i]!, p.label.toLowerCase()] as const), [open, 'open'] as const]
    .filter(([n]) => n > 0)
    .map(([n, l]) => `${n} ${l}`);
  const breakdown: ReportSectionDto = {
    kind: 'breakdown',
    heading: 'Shifts by Day',
    summary: `${all} scheduled shifts: ${parts.join(', ')}.`,
    emptyText: 'No scheduled shifts',
    parts: SHIFT_PARTS,
    openLabel: 'Open',
    rows: byDay,
  };
  return { matrix, breakdown };
}

const OCEAN: [string, string][] = [
  ['Trần Thị Bích Ngọc', 'X X|12 X|X X|X X|X X'],
  ['Lê Văn Cường', '34 X|X Ro|X X|8 X|X X'],
  ['Nguyễn Hoàng Bảo Khánh Uyên', 'X X|X X|7 X|X X|X X'],
  ['Võ Thị Hà', 'X X|X X|X X|P P|X X'],
  ['Phạm Minh Đức', 'X X|X X|X X|X X|X X'],
  ['Đặng Thu Trang', 'X X|X X|Ô X|X X|X X'],
  ['Hoàng Minh Tâm', 'X X|X X|X X|X 5|X X'],
];
const COMPANY: [string, string][] = [
  ...OCEAN,
  ['Đỗ Quang Huy', 'X X|X X|Ro Ro|X X|X X'],
  ['Bùi Thu Lan', 'Ô Ô|X X|X X|X X|X X'],
  ['Ngô Thanh Tùng', 'X X|19 X|X X|X 22|X X'],
  ['Phan Gia Khánh', 'X X|X X|X X|Pending X|X X'],
  ['Lý Hải Yến', 'X X|X X|X X|X X|X X'],
  ['Hồ Quang Nam', 'X X|X X|X X|X X|X X'],
  ['Đặng Minh Chương', 'X 15|X X|X X|X X|X X'],
  ['Trịnh Bảo Anh', 'KL KL|X X|X X|X X|X X'],
  ['Mai Phương Thảo', 'X X|X X|X X|X X|X X'],
  ['Cao Đức Thịnh', 'X X|X X|X X|X X|X X'],
  ['Lâm Ngọc Diệp', 'X X|X X|X 41|X X|X X'],
  ['Kiều Văn Sơn', 'X X|X X|X X|X X|X X'],
  ['Tạ Minh Khôi', 'X X|X X|X X|X X|X X'],
  ['Vương Thùy Linh', 'X X|P X|X X|X X|X X'],
  ['Châu Gia Huy', 'X X|X X|X X|X X|X X'],
  ['Dương Khánh Vy', 'X X|X X|X X|X X|X X'],
  ['Quách Tuấn Kiệt', 'X X|X X|X X|X X|X X'],
  ['Tôn Nữ Minh Châu', 'X X|X X|X X|X X|X X'],
];
const ADMIN_GRID = weekOf(COMPANY, 'Attendance Grid', 'No attendance data');
const OCEAN_GRID = weekOf(OCEAN, 'Member Grid', 'No members in this Unit');

const ADMIN_DAY: ReportDto = {
  title: `Daily Attendance Report — ${D} (Admin)`,
  sections: [
    metrics('Total Active Personnel', [['Active', '25'], ['Open shifts', '3']]),
    {
      kind: 'metrics',
      heading: 'Check-in / Check-out',
      items: [
        { label: 'Checked in', value: '22/25', figure: { value: 22, max: 25 } },
        { label: 'Checked out', value: '20/22', figure: { value: 20, max: 22 } },
      ],
    },
    {
      kind: 'metrics',
      heading: 'Rates',
      items: [
        {
          label: 'On-time',
          value: '81.8% (18/22)',
          figure: rate([0.913, 0.87, null, 0.917, 0.818], WORKDAYS.map(formatDate), 'Prev. day'),
        },
        {
          label: 'Attendance',
          value: '93.5% (43/46 shifts, 3 open)',
          figure: rate([0.96, 0.94, 0.979, 0.958, 0.935], WORKDAYS.map(formatDate), 'Prev. day'),
        },
      ],
    },
    {
      kind: 'breakdown',
      heading: 'Shift Status',
      summary: '50 scheduled shifts: 37 on time, 3 late, 4 leave, 3 missing, 3 open.',
      emptyText: 'No scheduled shifts',
      parts: SHIFT_PARTS,
      openLabel: 'Open',
      rows: [{ label: D, values: [37, 3, 4, 3], open: 3 }],
    },
    {
      kind: 'ranking',
      heading: 'Late',
      summary: '3 late arrivals, longest 34 min.',
      emptyText: 'No late arrivals',
      rows: [
        { label: 'Lê Văn Cường', value: 34, display: '34 min', note: 'afternoon shift', tone: 'warning' },
        { label: 'Trần Thị Bích Ngọc', value: 12, display: '12 min', note: 'morning shift, graced', tone: 'neutral' },
        { label: 'Nguyễn Hoàng Bảo Khánh Uyên', value: 7, display: '7 min', note: 'morning shift, graced', tone: 'neutral' },
      ],
    },
    {
      kind: 'list',
      heading: 'Immediate Actions',
      emptyText: 'No immediate actions needed',
      items: [
        item('Đỗ Quang Huy: missing morning Check-in, morning Check-out, add by proxy punch if there is a valid reason'),
        item('Trần Thị Bích Ngọc: Late grace request pending Admin approval'),
        item('Unit Pixel has 0 active Head(s) (requires exactly 1)'),
      ],
    },
    {
      kind: 'list',
      heading: 'Pending Approvals',
      emptyText: 'No pending requests',
      items: [
        req('R101', `Trần Thị Bích Ngọc: Late grace request on ${D} (Kẹt xe trên cầu Sài Gòn, đã nhắn trưởng nhóm lúc 08:20.)`),
        req('R102', `Lê Văn Cường: Missing punch explanation on ${formatDate(daysAgo(1))} (Quên bấm Check-out chiều.)`),
        req('R103', `Phạm Minh Đức: Missing logwork explanation on ${formatDate(daysAgo(2))}`),
      ],
    },
    {
      kind: 'list',
      heading: 'Not Checked In',
      emptyText: 'Everyone has checked in',
      items: [item('Võ Thị Hà'), item('Đỗ Quang Huy'), item('Bùi Thu Lan')],
    },
    {
      kind: 'list',
      heading: 'Not Checked Out',
      emptyText: 'Everyone has checked out',
      items: [item('Lê Văn Cường'), item('Phạm Minh Đức')],
    },
    {
      kind: 'list',
      heading: 'Leave',
      emptyText: 'No one on leave',
      items: [item('Võ Thị Hà: Annual leave (P) (full day)'), item('Bùi Thu Lan: Sick leave (Ô) (morning shift)')],
    },
    {
      kind: 'list',
      heading: 'Missing Data',
      emptyText: 'No missing data',
      items: [item('Đỗ Quang Huy: missing morning Check-in, morning Check-out')],
    },
    {
      kind: 'metrics',
      heading: 'Exceptions',
      items: [
        { label: 'Proxy punch (ADMIN_PROXY)', value: '1' },
        { label: 'Data errors', value: '1', figure: { value: 1, tone: 'critical' } },
      ],
    },
    { kind: 'list', heading: 'Data Errors', emptyText: 'No data errors', items: [item('Unit Pixel has 0 active Head(s) (requires exactly 1)')] },
    { kind: 'list', heading: 'Failed Notifications', emptyText: 'All notifications sent', items: [] },
  ],
};

const HEAD_DAY: ReportDto = {
  title: `Daily Report — Unit Ocean — ${D}`,
  sections: [
    metrics('Headcount', [['Members', '7'], ['Present', '6']]),
    {
      kind: 'metrics',
      heading: 'On-time',
      items: [
        {
          label: 'On-time Rate',
          value: '83.3% (5/6)',
          figure: rate([1, 0.857, 0.833, 1, 0.833], WORKDAYS.map(formatDate), 'Prev. day'),
        },
      ],
    },
    {
      kind: 'breakdown',
      heading: 'Member Status',
      summary: '7 members: 4 on time, 2 late, 1 leave.',
      emptyText: 'No members in this Unit',
      parts: SHIFT_PARTS,
      openLabel: 'Not yet',
      rows: [{ label: D, values: [4, 2, 1, 0], open: 0 }],
    },
    {
      kind: 'ranking',
      heading: 'Late',
      summary: '2 late arrivals, longest 34 min.',
      emptyText: 'No late arrivals',
      rows: [
        { label: 'Lê Văn Cường', value: 34, display: '34 min', note: 'afternoon shift', tone: 'warning' },
        { label: 'Trần Thị Bích Ngọc', value: 12, display: '12 min', note: 'morning shift, graced', tone: 'neutral' },
      ],
    },
    { kind: 'list', heading: 'Absent', emptyText: 'No absences', items: [item('Võ Thị Hà: Annual leave (P), full day')] },
    { kind: 'list', heading: 'Not Checked Out', emptyText: 'Everyone has checked out', items: [item('Lê Văn Cường')] },
    { kind: 'list', heading: 'Without Logwork', emptyText: 'Everyone has logged work', items: [item('Lê Văn Cường')] },
    { kind: 'list', heading: 'Exceptions', emptyText: 'No exceptions', items: [] },
  ],
};

const CEO_DAY: ReportDto = {
  title: `Executive Daily Report — ${D}`,
  sections: [
    metrics('Operational Metrics', [
      ['Total Active Personnel', '25'],
      ['Attendance Rate', '92.0% (46/50 shifts, 2 open)'],
      ['On-time Rate', '81.8% (18/22)'],
      ['Absence', '4 shifts (2 people)'],
      ['Exceptions', '3'],
    ]),
    metrics('Approval Bottlenecks', [['Pending Head', '5 (Mountain: 2, Ocean: 3)'], ['Pending Admin', '2']]),
  ],
};

const ADMIN_WEEK: ReportDto = {
  title: `Weekly Attendance Report — ${W} (Admin)`,
  sections: [
    metrics('Personnel Overview', [['Active', '25'], ['Joined', '1'], ['Left', '0'], ['Transferred Unit', '1']]),
    {
      kind: 'metrics',
      heading: 'Rates',
      items: [
        { label: 'Attendance Rate', value: '95.1% (194/204 shifts, 25 open)', figure: rate([0.962, 0.938, 0.951], WEEKS, 'Prev. week') },
        { label: 'On-time Rate', value: '90.2% (175/194)', figure: rate([0.931, 0.92, 0.902], WEEKS, 'Prev. week') },
      ],
    },
    {
      kind: 'metrics',
      heading: 'Attendance Summary',
      items: [
        { label: 'Check-ins', value: '104' },
        { label: 'Check-outs', value: '101' },
        { label: 'Full days', value: '47' },
        { label: 'Missing-data shifts', value: '3', figure: { value: 3, tone: 'critical' } },
      ],
    },
    metrics('Punctuality Compliance', [['Late arrivals', '9'], ['Early departures', '2'], ['Shortfall minutes', '146']]),
    metrics('Leave', [['Annual leave (P)', '2.5'], ['Unpaid leave (KL)', '0'], ['Sick leave (Ô)', '1']]),
    ADMIN_GRID.breakdown,
    {
      kind: 'ranking',
      heading: 'Follow-up Next Week',
      summary: '3 repeat violators, up to 3 violations.',
      emptyText: 'No repeat violators',
      rows: [
        { label: 'Lê Văn Cường', value: 3, display: '3 violations', tone: 'warning' },
        { label: 'Ngô Thanh Tùng', value: 2, display: '2 violations', tone: 'warning' },
        { label: 'Đỗ Quang Huy', value: 2, display: '2 violations', tone: 'warning' },
      ],
    },
    ADMIN_GRID.matrix,
    {
      kind: 'list',
      heading: 'Backlog',
      emptyText: 'No pending backlog',
      items: [
        req('R102', `Lê Văn Cường: Missing punch explanation on ${formatDate(daysAgo(1))} pending approval`),
        req('R103', `Phạm Minh Đức: Missing logwork explanation on ${formatDate(daysAgo(2))} pending approval`),
      ],
    },
    metrics('Explanations', [['Approved', '4'], ['Rejected', '1'], ['Pending', '2']]),
    metrics('Attendance Adjustments', [['Cases', '3'], ['Trần Thị Admin', '2'], ['Nguyễn Văn Ánh', '1']]),
  ],
};

const HEAD_WEEK: ReportDto = {
  title: `Weekly Report — ${W} — Unit Ocean`,
  sections: [
    metrics('Headcount', [['Members', '7']]),
    {
      kind: 'metrics',
      heading: 'Attendance',
      items: [
        { label: 'Attendance Rate', value: '94.3% (50/53)', figure: rate([0.971, 0.957, 0.943], WEEKS, 'Prev. week') },
        { label: 'On-time Rate', value: '88.6% (39/44)', figure: rate([0.9, 0.912, 0.886], WEEKS, 'Prev. week') },
      ],
    },
    metrics('Leave', [['Annual leave (P)', '1'], ['Unpaid leave (KL)', '0'], ['Sick leave (Ô)', '0.5']]),
    metrics('Logwork', [['Logwork Lines', '42']]),
    OCEAN_GRID.breakdown,
    {
      kind: 'ranking',
      heading: 'Member Compliance',
      summary: '7 members, 4 with late or early departures.',
      emptyText: 'No members in this Unit',
      rows: [
        { label: 'Lê Văn Cường', value: 4, display: '3 late, 1 early', tone: 'warning' },
        { label: 'Trần Thị Bích Ngọc', value: 2, display: '2 late, 0 early', tone: 'warning' },
        { label: 'Hoàng Minh Tâm', value: 1, display: '1 late, 0 early', tone: 'warning' },
        { label: 'Nguyễn Hoàng Bảo Khánh Uyên', value: 1, display: '1 late, 0 early', tone: 'warning' },
        { label: 'Phạm Minh Đức', value: 1, display: '0 late, 1 early', tone: 'warning' },
        { label: 'Đặng Thu Trang', value: 0, display: '0 late, 0 early', tone: 'neutral' },
        { label: 'Võ Thị Hà', value: 0, display: '0 late, 0 early', tone: 'neutral' },
      ],
    },
    OCEAN_GRID.matrix,
    {
      kind: 'ranking',
      heading: 'Repeat Violations',
      summary: '1 repeat violator, up to 3 violations.',
      emptyText: 'No repeat violators',
      rows: [{ label: 'Lê Văn Cường', value: 3, display: '3 violations', tone: 'warning' }],
    },
    {
      kind: 'list',
      heading: 'Pending Actions',
      emptyText: 'No pending actions',
      items: [
        req('R101', 'Trần Thị Bích Ngọc: Late grace request pending your approval'),
        item('Lê Văn Cường: repeat violator, needs follow-up'),
      ],
    },
    metrics('Explanations', [['Approved', '2'], ['Rejected', '0'], ['Pending', '1']]),
  ],
};

const CEO_WEEK: ReportDto = {
  title: `Executive Weekly Report — ${W}`,
  sections: [
    metrics('Workforce Overview', [['Total Active Personnel', '25'], ['Joined', '1'], ['Left', '0'], ['Transferred Unit', '1']]),
    metrics('Weekly Metrics', [
      ['Attendance Rate', '94.0% (94/100)'],
      ['On-time Rate', '88.5% (85/96)'],
      ['Absence Rate', '4.0% (4/100)'],
      ['Exceptions', '5'],
      ['Compliance Trend', 'Declining'],
    ]),
    metrics('Unresolved Explanations', [['Pending Head', '3'], ['Pending Admin', '2']]),
    {
      kind: 'table',
      heading: 'Unit Ranking',
      columns: ['Rank', 'Unit', 'Attendance', 'On-time', 'Logwork Lines'],
      rows: [
        ['1', 'Ocean', '96.0%', '92.0%', '18'],
        ['2', 'Mountain', '94.5%', '90.0%', '15'],
        ['3', 'Moon Nomad', '93.0%', '86.5%', '12'],
        ['4', 'Pixel', '91.0%', '84.0%', 'Not available'],
      ],
    },
    {
      kind: 'list',
      heading: 'Outstanding Issues',
      emptyText: 'No outstanding issues',
      items: [item('1 Repeat Violator(s) this week'), item('3 unresolved missing-data shift(s)'), item('2 request(s) pending Head over 24 hours')],
    },
    {
      kind: 'list',
      heading: 'Hotspots Requiring Attention',
      emptyText: 'No hotspots',
      items: [
        item('Unit Pixel: On-time Rate declined for 2 consecutive weeks. Suggestion: Ask Head of Unit Pixel to reinforce punctuality starting next week'),
        item('Head of Unit Mountain has 2 request(s) pending over 24 hours. Suggestion: Remind Head of Unit Mountain to review the backlog'),
      ],
    },
  ],
};

/** Đủ ba loại section như `Report.test.tsx`, thêm list rỗng, ô rỗng, giá trị chữ và một bảng nhiều cột. */
const STRESS: ReportDto = {
  title: 'Báo cáo chấm công ngày 30/11/2026 (Admin)',
  sections: [
    metrics('Tổng quan', [
      ['Attendance', '92,5%'],
      ['On-time', '88%'],
      ['Trống', ''],
      ['Compliance Trend', 'no comparison data yet'],
      ['Tasks Completed', 'Not available'],
    ]),
    {
      kind: 'list',
      heading: 'Đơn chờ duyệt',
      emptyText: 'Không có đơn chờ.',
      items: [
        req('R1', 'Nguyễn Văn A xin ân hạn đi muộn'),
        req('R/2', 'Lê Thị B giải trình thiếu mốc'),
        item('Ghi chú không có đơn'),
      ],
    },
    { kind: 'list', heading: 'Danh sách rỗng', emptyText: 'Không có dữ liệu.', items: [] },
    {
      kind: 'table',
      heading: 'Điểm nóng',
      columns: ['Nhân viên', 'Unit', 'Số lần'],
      rows: [
        ['Nguyễn Văn A', 'Dev', '3'],
        ['Lê Thị B', 'QA', '2'],
      ],
    },
    {
      kind: 'table',
      heading: 'Bảng nhiều cột',
      columns: ['Nhân viên', 'Unit', 'Ngày công', 'Đi muộn', 'Về sớm', 'Thiếu mốc', 'Nghỉ (P)', 'Nghỉ (KL)', 'Ghi chú'],
      rows: [
        ['Nguyễn Hoàng Bảo Khánh Uyên', 'Moon Nomad', '21.5', '2', '0', '1', '0.5', '0', 'Đã chấm hộ ngày 02/12'],
        ['Trần Thị Bích Ngọc', 'Ocean', '22', '1', '', '0', '0', '0', ''],
        ['Lê Văn Cường', 'Mountain', '20', '3', '1', '2', '1', '0.5', 'Theo dõi tuần sau'],
      ],
    },
    {
      kind: 'list',
      heading: 'List dài (gập)',
      emptyText: '—',
      items: COMPANY.map(([name]) => item(name)),
    },
    {
      kind: 'breakdown',
      heading: 'Breakdown có Holiday',
      summary: '20 scheduled shifts: 6 on time, 1 late, 2 leave, 10 holiday, 1 missing.',
      emptyText: 'No scheduled shifts',
      parts: [...SHIFT_PARTS.slice(0, 3), { label: 'Holiday', tone: 'neutral' }, SHIFT_PARTS[3]!],
      openLabel: 'Open',
      rows: [{ label: D, values: [6, 1, 2, 10, 1], open: 0 }],
    },
    {
      kind: 'ranking',
      heading: 'Ranking có số 0',
      summary: '3 members, 1 with late or early departures.',
      emptyText: 'No members in this Unit',
      rows: [
        { label: 'Nguyễn Hoàng Bảo Khánh Uyên Phương', value: 125, display: '125 min', note: 'morning shift', tone: 'critical' },
        { label: 'Lê Thị B', value: 0, display: '0 late, 0 early', tone: 'neutral' },
        { label: 'Trần C', value: 1, display: '1 late, 0 early' },
      ],
    },
    { kind: 'breakdown', heading: 'Breakdown rỗng', summary: 'No scheduled shifts', emptyText: 'No scheduled shifts', parts: SHIFT_PARTS, openLabel: 'Open', rows: [] },
    { kind: 'ranking', heading: 'Ranking rỗng', summary: 'No late arrivals', emptyText: 'No late arrivals', rows: [] },
    { kind: 'matrix', heading: 'Matrix rỗng', summary: 'No attendance data', emptyText: 'No attendance data', columns: [], rows: [], legend: LEGEND },
    // Kind lạ (server mới hơn trang): phải bị bỏ qua.
    { kind: 'gauge', heading: 'Kind lạ' } as unknown as ReportSectionDto,
  ],
};

const ROLE: Record<string, MeDto> = {
  admin: { upn: 'admin@tenomad.vn', isOwner: false, can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true }, employee: { personnelId: 'TNM002', fullName: 'Trần Thị Admin', role: 'Admin', unit: null } },
  head: { upn: 'head@tenomad.vn', isOwner: false, can: { adminRights: false, manageHrData: false, seeReports: true, seeAttendanceDetail: true }, employee: { personnelId: 'TNM010', fullName: 'Nguyễn Văn Ánh', role: 'Head', unit: 'Ocean' } },
  ceo: { upn: 'ceo@tenomad.vn', isOwner: false, can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true }, employee: { personnelId: 'TNM001', fullName: 'Phạm Quốc Bảo', role: 'CEO', unit: null } },
  owner: { upn: 'owner@tenomad.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null },
};

const SCENES: Record<string, { period: 'ngay' | 'tuan'; report: ReportDto; me: MeDto }> = {
  'admin-day': { period: 'ngay', report: ADMIN_DAY, me: ROLE.admin! },
  'head-day': { period: 'ngay', report: HEAD_DAY, me: ROLE.head! },
  'ceo-day': { period: 'ngay', report: CEO_DAY, me: ROLE.ceo! },
  'admin-week': { period: 'tuan', report: ADMIN_WEEK, me: ROLE.admin! },
  'head-week': { period: 'tuan', report: HEAD_WEEK, me: ROLE.head! },
  'ceo-week': { period: 'tuan', report: CEO_WEEK, me: ROLE.ceo! },
  owner: { period: 'ngay', report: ADMIN_DAY, me: ROLE.owner! },
  stress: { period: 'ngay', report: STRESS, me: ROLE.admin! },
  loading: { period: 'ngay', report: ADMIN_DAY, me: ROLE.admin! },
  'loading-week': { period: 'tuan', report: ADMIN_WEEK, me: ROLE.admin! },
  error: { period: 'ngay', report: ADMIN_DAY, me: ROLE.admin! },
};
const scene = SCENES[state] ?? SCENES['admin-day']!;

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const never = () => new Promise<Response>(() => undefined);
let failures = 0;
// StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
const failTwice = () => failures++ < 2;

window.fetch = (input: RequestInfo | URL) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  const p = url.pathname;
  if (p === '/api/me') return json(scene.me);
  if (p.startsWith('/api/reports/')) {
    if (state.startsWith('loading')) return never();
    if (state === 'error' && failTwice()) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(scene.report);
  }
  return json({ error: 'Not found.' }, 404);
};

const router = createMemoryRouter(routes, { initialEntries: [`/bao-cao/${scene.period}/${params.get('date') ?? DAY}`] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
