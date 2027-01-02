import type { MyMonthDayDto, MyMonthDto, MyMonthShiftDto } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { dayDto, decision, myMonthDto, NO_PUNCH, punch } from '@/pages/my-month/testing';
import { SessionProvider } from '@/session';
import { meDto } from '@/testing/me';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/my-month-states.html?state=<tên>&theme=light|dark`): dựng trang My month thật với dữ liệu giả
 * của tháng 12/2026, xem lại được tới tháng 10 (hai tháng đó trống). Trạng thái: `open` (đang chạy tới 22/12), `closed`,
 * `empty`, `loading`, `error`. Không nằm trong bản build vì Vite build chỉ lấy `index.html`.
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

const page = (month: string): MyMonthDto => myMonthDto({ month, closed: state === 'closed', days: month === MONTH && state !== 'empty' ? DAYS : [] });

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

const router = createMemoryRouter(routes, { initialEntries: [`/cong-cua-toi?month=${MONTH}`] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
