import type { AttendanceIssueGroupDto, MyMonthDayDto, MyMonthDto, MyMonthShiftDto } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { dayDto, decision, myMonthDto, NO_PUNCH, punch, summaryDto } from '@/pages/my-month/testing';
import { SessionProvider } from '@/session';
import { meDto } from '@/testing/me';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/my-month-states.html?state=<tên>&theme=light|dark`): dựng trang My month thật với dữ liệu giả
 * của tháng 12/2026, xem lại được tới tháng 10 (hai tháng đó trống). Trạng thái: `open` (đang chạy tới 22/12), `closed`,
 * `empty`, `first-day` (sáng 01/01, tháng 12 chưa chốt), `loading`, `error`. Không nằm trong bản build vì Vite build chỉ
 * lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'open';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const MONTH = '2026-12';
const d = (day: number) => `${MONTH}-${String(day).padStart(2, '0')}`;

/** Ngày không có mốc nào, hai ca mang mã `morning`, `afternoon`. */
const blank = (day: number, morning: MyMonthShiftDto['code'], afternoon = morning) =>
  dayDto(d(day), { morning: { code: morning, in: NO_PUNCH, out: NO_PUNCH }, afternoon: { code: afternoon, in: NO_PUNCH, out: NO_PUNCH } });

/** Mới nhất trước. */
const DAYS: MyMonthDayDto[] = [
  // Hôm nay: ca sáng chờ Admin xét Ân hạn, ca chiều đang mở.
  dayDto(d(22), {
    morning: { code: 'Pending', lateMinutes: 20, in: punch(d(22), '08:20') },
    afternoon: { code: 'Pending', out: NO_PUNCH },
    shortfallMinutes: 20,
    decisions: [decision('GRACE_WAITING', 'MORNING')],
  }),
  // Ca vắng sáng chờ Admin quyết.
  dayDto(d(21), { morning: { code: 'Pending', in: NO_PUNCH, out: NO_PUNCH } }),
  // Mọi thứ cùng lúc: số lớn, chấm hộ, ghi chú dài.
  dayDto(d(18), {
    morning: {
      lateMinutes: 119,
      earlyMinutes: 105,
      in: punch(d(18), '09:59', { note: 'Xe hỏng giữa đường, đã nhắn chị Hà trước khi vào ca sáng' }),
      out: punch(d(18), '10:15', { note: 'Đưa con đi khám ở Bệnh viện Nhi Đồng, chiều quay lại' }),
    },
    afternoon: { lateMinutes: 16, earlyMinutes: 125, in: punch(d(18), '13:46', { proxyPunch: true }), out: punch(d(18), '15:25', { proxyPunch: true }) },
    shortfallMinutes: 365,
    decisions: [
      decision('NO_LOGWORK', null, 'Ngày này có làm việc cho hai dự án nhưng không ghi dòng nào.\nĐã nhắc hai lần trong tuần, lần sau nhớ ghi trước khi về.'),
    ],
  }),
  // Muộn được Ân hạn, Làm bù thiếu 3 phút.
  dayDto(d(17), {
    morning: { lateMinutes: 20, in: punch(d(17), '08:20') },
    afternoon: { out: punch(d(17), '17:47') },
    shortfallMinutes: 3,
    decisions: [decision('GRACE_APPROVED', 'MORNING')],
  }),
  // Ca vắng: quyết Ro cả ngày; hôm trước quyết KL cả ngày kèm vi phạm nội quy thời gian.
  { ...blank(16, 'Ro'), decisions: [decision('ABSENT_UNEXCUSED')] },
  { ...blank(15, 'KL'), decisions: [decision('LEAVE_KL'), decision('TIME_RULE_BREACH')] },
  blank(14, 'L'),
  // Thứ 7 làm thay.
  dayDto(d(12)),
  dayDto(d(11), { morning: { in: punch(d(11), '07:52') } }),
  dayDto(d(10), { afternoon: { earlyMinutes: 25, out: punch(d(10), '17:05', { note: 'Đón con' }) }, shortfallMinutes: 25 }),
  dayDto(d(9), { morning: { code: 'Ô', in: NO_PUNCH, out: NO_PUNCH } }),
  dayDto(d(8), { morning: { in: punch(d(8), '08:15') }, afternoon: { out: punch(d(8), '17:30', { proxyPunch: true }) } }),
  // Ca sáng thành Ro vì thiếu Out.
  dayDto(d(7), { morning: { code: 'Ro', lateMinutes: 72, in: punch(d(7), '09:12'), out: NO_PUNCH } }),
  blank(4, 'P'),
  // Muộn được Ân hạn, Làm bù đủ.
  dayDto(d(3), {
    morning: { lateMinutes: 20, in: punch(d(3), '08:20') },
    afternoon: { out: punch(d(3), '17:55') },
    decisions: [decision('GRACE_APPROVED', 'MORNING')],
  }),
  // Muộn bị từ chối Ân hạn, có ghi chú của Admin.
  dayDto(d(2), {
    morning: { lateMinutes: 16, in: punch(d(2), '08:16') },
    shortfallMinutes: 16,
    decisions: [decision('GRACE_REJECTED', 'MORNING', 'Lý do này không báo trước')],
  }),
  dayDto(d(1)),
];

/** Khớp với `DAYS`; tháng trống thì mọi số là 0. Tháng đã chốt không có số phút tới bậc sau và Ân hạn. */
const summary = (empty: boolean) =>
  summaryDto({
    ...(empty
      ? { workdays: { X: 0, P: 0, 'Ô': 0, KL: 0, L: 0, Ro: 0 } }
      : {
          workdays: { X: 10.5, P: 1, 'Ô': 0.5, KL: 1, L: 1, Ro: 1.5 },
          pendingShifts: 3,
          monthlyShortfall: 429,
          monthlyDeduction: 1,
          minutesToNextDeduction: 111,
          weeklyGrace: 'WAITING' as const,
        }),
    ...(state === 'closed' ? { minutesToNextDeduction: null, weeklyGrace: null } : {}),
  });

/** Khớp các ngày ở trên: ca vắng chờ quyết, ngày thiếu logwork, ca thiếu Out. */
const ISSUES: AttendanceIssueGroupDto[] = [
  {
    month: MONTH,
    closesAt: '2027-01-01T03:30:00.000Z',
    items: [
      { kind: 'absentShift', date: d(21), shift: 'MORNING', checkInClosesAt: null },
      { kind: 'missingLogwork', date: d(10) },
      { kind: 'missingEntry', date: d(7), shift: 'MORNING', slots: ['outMorning'] },
    ],
  },
];

/** 09:00 ngày 01/01/2027: tháng 12 chưa chốt, hôm nay có ca vắng sáng còn bấm In được. */
const FIRST_DAY: MyMonthDto = myMonthDto({
  month: '2027-01',
  closesAt: '2027-02-01T03:30:00.000Z',
  summary: { ...summary(true), pendingShifts: 2 },
  issues: [
    {
      month: MONTH,
      closesAt: '2027-01-01T03:30:00.000Z',
      items: [
        { kind: 'missingEntry', date: d(31), shift: 'AFTERNOON', slots: ['outAfternoon'] },
        { kind: 'missingEntry', date: d(30), shift: 'AFTERNOON', slots: ['inAfternoon', 'outAfternoon'] },
      ],
    },
    {
      month: '2027-01',
      closesAt: '2027-02-01T03:30:00.000Z',
      items: [{ kind: 'absentShift', date: '2027-01-01', shift: 'MORNING', checkInClosesAt: '2027-01-01T05:00:00.000Z' }],
    },
  ],
  days: [
    dayDto('2027-01-01', {
      morning: { code: 'Pending', in: NO_PUNCH, out: NO_PUNCH },
      afternoon: { code: 'Pending', in: NO_PUNCH, out: NO_PUNCH },
    }),
  ],
});

const page = (month: string): MyMonthDto => {
  if (state === 'first-day' && month === FIRST_DAY.month) return FIRST_DAY;
  const hasDays = month === MONTH && state !== 'empty';
  return myMonthDto({
    month,
    closed: state === 'closed',
    summary: summary(!hasDays),
    issues: state === 'closed' ? undefined : hasDays ? ISSUES : [],
    days: hasDays ? DAYS : [],
  });
};

const me = meDto('Member', {
  upn: 'anh@tenomad.vn',
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Member', unit: 'Kỹ thuật' },
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

let failures = 0;

window.fetch = (input: RequestInfo | URL) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  if (url.pathname === '/api/me') return json(me);
  if (url.pathname.startsWith('/api/my-month/')) {
    if (state === 'loading') return new Promise<Response>(() => undefined);
    // StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
    if (state === 'error' && failures++ < 2) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(page(url.pathname.slice(-7)));
  }
  return json({ error: 'Not found.' }, 404);
};

const router = createMemoryRouter(routes, { initialEntries: [`/cong-cua-toi?month=${state === 'first-day' ? FIRST_DAY.month : MONTH}`] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
