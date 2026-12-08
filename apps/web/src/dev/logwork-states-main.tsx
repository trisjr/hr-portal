import type { ActionResultDto, LogworkDayDto, LogworkEntryDto, LogworkMonthDto, MeDto } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/logwork-states.html?state=<tên>&theme=light|dark`): dựng trang Logwork thật với dữ liệu giả
 * cho từng trạng thái. Thêm, sửa, xóa dòng ghi vào dữ liệu giả rồi trang tải lại như với server. Không nằm trong bản build
 * vì Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'open';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const TODAY = todayVn();
const THIS_MONTH = TODAY.slice(0, 7);
const LAST_MONTH = new Date(Date.UTC(Number(THIS_MONTH.slice(0, 4)), Number(THIS_MONTH.slice(5)) - 2, 1)).toISOString().slice(0, 7);
const month = state === 'open' || state === 'loading' || state === 'error' ? THIS_MONTH : LAST_MONTH;
const CATEGORIES = ['Dev', 'Review', 'Meeting', 'Support'];

/** Mẫu dòng của một ngày; `at` là giờ thêm `HH:MM` trong chính ngày đó. */
const LINES: (Omit<LogworkEntryDto, 'lineId' | 'addedAt'> & { at: string })[][] = [
  [
    { at: '09:40', category: 'Meeting', content: 'Sprint planning với team HR', links: [] },
    { at: '16:55', category: 'Dev', content: 'Rebuild the Today page', links: ['https://github.com/tenomad/hr-portal/pull/1118'] },
  ],
  [
    { at: '11:20', category: 'Support', content: 'Hướng dẫn chị Hà chấm công hộ ca chiều', links: [] },
    {
      at: '17:30',
      category: 'Dev',
      content: 'Rebuild the Today page',
      links: ['https://github.com/tenomad/hr-portal/pull/1121', 'https://docs.example.com/specs/today-page/final-review-notes'],
    },
  ],
  [{ at: '15:05', category: 'Review', content: 'Review PR xuất bảng công tháng, kiểm tra cột phép năm và ngày lễ bù', links: [] }],
];

/** Ngày làm việc của tháng tới hôm nay; ngày thứ 2 tháng trước giả làm ngày lễ. */
function workdays(m: string): string[] {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= last; d++) {
    const date = `${m}-${String(d).padStart(2, '0')}`;
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    if (wd !== 0 && wd !== 6 && date <= TODAY) out.push(date);
  }
  return m === LAST_MONTH ? out.filter((_, i) => i !== 1) : out;
}

let seq = 0;
const days: LogworkDayDto[] = workdays(month).map((date, i) => {
  const kind = i % 7 === 3 ? 'leave' : i % 5 === 2 || date === TODAY ? 'missing' : 'logged';
  const entries =
    kind === 'logged'
      ? LINES[i % LINES.length]!.map(({ at, ...l }) => ({
          ...l,
          lineId: `L${++seq}`,
          addedAt: new Date(`${date}T${at}:00+07:00`).toISOString(),
        }))
      : [];
  return { date, onLeave: kind === 'leave', entries };
});

const page = (): LogworkMonthDto => {
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const closesAt = new Date(`${new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10)}T10:30:00+07:00`).toISOString();
  const base = {
    month,
    person: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh' },
    closesAt,
    closed: state === 'closed',
    categories: CATEGORIES,
    drafts: [],
  };
  if (state === 'not-required') return { ...base, required: false, categories: [], days: [] };
  if (state === 'empty') return { ...base, required: true, days: [] };
  return { ...base, required: true, days: [...days].reverse() };
};

function write(fields: Record<string, string>): ActionResultDto {
  const day = days.find((d) => d.date === fields.workDate)!;
  const lineId = fields.lineId ?? `L${++seq}`;
  const line: LogworkEntryDto = {
    lineId,
    // Sửa giữ giờ thêm như server.
    addedAt: day.entries.find((e) => e.lineId === lineId)?.addedAt ?? new Date().toISOString(),
    category: fields.category ?? '',
    content: fields.content ?? '',
    links: (fields.links ?? '').split('\n').filter((l) => l !== ''),
  };
  day.entries =
    fields.verb === 'addLogwork'
      ? [...day.entries, line]
      : fields.verb === 'editLogwork'
        ? day.entries.map((e) => (e.lineId === line.lineId ? line : e))
        : day.entries.filter((e) => e.lineId !== line.lineId);
  return { kind: 'message', text: 'Saved.' };
}

const me: MeDto = {
  upn: 'anh@tenomad.vn',
  isOwner: false,
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Member', unit: 'Kỹ thuật' },
};

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let failures = 0;

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  if (url.pathname === '/api/me') return json(me);
  if (url.pathname.startsWith('/api/logwork/')) {
    if (state === 'loading') return new Promise<Response>(() => undefined);
    // StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
    if (state === 'error' && failures++ < 2) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(url.pathname === `/api/logwork/${month}` ? page() : { ...page(), month: url.pathname.slice(-7), days: [] });
  }
  if (url.pathname === '/api/actions' && init?.method === 'POST') return json(write(JSON.parse(init.body as string) as Record<string, string>));
  return json({ error: 'Not found.' }, 404);
};

const router = createMemoryRouter(routes, { initialEntries: [`/logwork/${month}`] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
