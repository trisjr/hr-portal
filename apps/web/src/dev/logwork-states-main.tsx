import type {
  ActionRequestDto,
  ActionResultDto,
  LogworkDayDto,
  LogworkDraftDto,
  LogworkEntryDto,
  LogworkMonthDto,
  PersonalAccessTokenCreatedDto,
  PersonalAccessTokenDto,
} from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import { LOGWORK_PROJECTS } from '@/testing/logwork';
import { meDto } from '@/testing/me';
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

/** Mẫu dòng của một ngày; `at` là giờ thêm `HH:MM` trong chính ngày đó. */
const LINES: (Omit<LogworkEntryDto, 'lineId' | 'addedAt'> & { at: string })[][] = [
  [
    { at: '09:40', project: 'Meeting', content: 'Sprint planning với team HR', links: [], detail: null },
    {
      at: '16:55',
      project: 'Dev',
      content: 'Rebuild the Today page',
      links: ['https://github.com/tenomad/hr-portal/pull/1118'],
      detail:
        'Cách làm: tách DayRing thành component riêng, dữ liệu lấy từ /api/today.\nVướng: khung giờ chiều lệch 1 phút khi đổi múi giờ.\n\nKết quả: xong phần hiển thị, còn test trên mobile.\nBước tiếp: review với HR chiều mai.',
    },
  ],
  [
    { at: '11:20', project: 'Support', content: 'Hướng dẫn chị Hà chấm công hộ ca chiều', links: [], detail: null },
    {
      at: '17:30',
      project: 'Dev',
      content: 'Rebuild the Today page',
      links: ['https://github.com/tenomad/hr-portal/pull/1121', 'https://docs.example.com/specs/today-page/final-review-notes'],
      detail: null,
    },
  ],
  [
    { at: '15:05', project: 'Review', content: 'Review PR xuất bảng công tháng, kiểm tra cột phép năm và ngày lễ bù', links: [], detail: null },
    {
      at: '18:10',
      project: 'HR Portal',
      content:
        '[Logwork] Add an optional detail of up to 5,000 characters to logwork lines and drafts, editable on the site and via MCP, kept off the ClickUp archive and reports',
      links: [
        'https://github.com/tenomad/hr-portal/pull/295',
        'https://github.com/tenomad/hr-portal/actions/runs/49972305186',
        'https://github.com/tenomad/hr-portal/actions/runs/49972636849',
        'https://github.com/tenomad/hr-portal/issues/290',
        'https://github.com/tenomad/hr-portal/issues/291',
      ],
      // Chi tiết kiểu agent viết (nhãn, gạch đầu dòng có nhãn) để thử cách hiển thị Chi tiết dài.
      detail:
        'Goal: Let people and AI agents write a long, optional description per logwork line without bloating the 500-character content or the ClickUp archive (spec #290).\nChanges:\n- Data: nullable detail column on logwork entries and drafts via two new migrations; old rows stay NULL.\n- Rules (apps/api/src/bot/handlers/logwork.ts): trim, empty means null, over 5,000 characters is rejected with "Details must be 0 to 5000 characters.", shared by site and MCP.\n- Edits: a missing detail keeps the stored value and "" clears it on every edit path, so web tabs opened before the deploy cannot wipe details.\n- Drafts: confirming a draft carries its detail onto the new line.\n- MCP: add_logwork_entry and update_logwork_entry take detail, list_logwork_days returns it. Still 5 tools.\n- Not changed: ClickUp archive, reports, Excel timesheet, Nhóm Admin, Overview and the missing-logwork check.\nResult: pnpm lint, typecheck and test green (API 2279 passed, 4 skipped; web 534; contract 24). CI green on the PR; merged and deployed to production.\nRemaining: the UI was not checked in a running app; no screenshots.',
    },
  ],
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

/** Bản nháp agent ghi ngoài ca (ADR 0011): một bản có Chi tiết nhiều dòng để thử trạng thái thu gọn, mở ra (#292). */
let drafts: LogworkDraftDto[] = [
  {
    draftId: 'draft-1',
    createdAt: new Date(`${TODAY}T21:30:00+07:00`).toISOString(),
    project: 'Dev',
    content: 'Fix MCP draft retry',
    links: ['https://github.com/tenomad/hr-portal/pull/1130'],
    detail:
      'Cách làm: so sánh cả Chi tiết khi agent gọi lại cùng requestId.\nVướng:\n- agent cũ không gửi detail\n- requestId trùng giữa hai máy của cùng một người\n\nKết quả: gọi lại khác Chi tiết thì báo lỗi, không ghi gì.',
  },
  {
    draftId: 'draft-2',
    createdAt: new Date(`${TODAY}T22:05:00+07:00`).toISOString(),
    project: 'Review',
    content: 'Review PR xuất bảng công',
    links: [],
    detail: null,
  },
];

/** Sửa bản nháp như server: không gửi `detail` thì giữ Chi tiết cũ, rỗng thì không có Chi tiết. */
function editDraft(fields: Extract<ActionRequestDto, { verb: 'editDraft' }>): ActionResultDto {
  drafts = drafts.map((d) =>
    d.draftId === fields.draftId
      ? {
          ...d,
          project: fields.project,
          content: fields.content ?? '',
          links: fields.links.split('\n').filter((l) => l !== ''),
          detail: fields.detail === undefined ? d.detail : fields.detail.trim() || null,
        }
      : d,
  );
  return { kind: 'message', text: 'Saved.' };
}

const page = (): LogworkMonthDto => {
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const closesAt = new Date(`${new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10)}T10:30:00+07:00`).toISOString();
  const base = {
    month,
    person: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh' },
    closesAt,
    closed: state === 'closed',
    projects: LOGWORK_PROJECTS,
    drafts,
  };
  if (state === 'optional') return { ...base, required: false, days: [...days].reverse() };
  if (state === 'empty') return { ...base, required: true, days: [] };
  return { ...base, required: true, days: [...days].reverse() };
};

function write(fields: Extract<ActionRequestDto, { verb: 'addLogwork' | 'editLogwork' | 'deleteLogwork' }>): ActionResultDto {
  const day = days.find((d) => d.date === fields.workDate)!;
  const lineId = fields.verb === 'addLogwork' ? `L${++seq}` : fields.lineId;
  const current = day.entries.find((e) => e.lineId === lineId);
  const line: LogworkEntryDto = {
    lineId,
    // Sửa giữ giờ thêm như server.
    addedAt: current?.addedAt ?? new Date().toISOString(),
    project: fields.verb === 'deleteLogwork' ? '' : fields.project,
    content: fields.verb === 'deleteLogwork' ? '' : (fields.content ?? ''),
    links: fields.verb === 'deleteLogwork' ? [] : fields.links.split('\n').filter((l) => l !== ''),
    // Như server: không gửi `detail` thì giữ Chi tiết cũ, rỗng thì không có Chi tiết.
    detail: fields.verb === 'deleteLogwork' ? null : fields.detail === undefined ? (current?.detail ?? null) : fields.detail.trim() || null,
  };
  day.entries =
    fields.verb === 'addLogwork'
      ? [...day.entries, line]
      : fields.verb === 'editLogwork'
        ? day.entries.map((e) => (e.lineId === line.lineId ? line : e))
        : day.entries.filter((e) => e.lineId !== line.lineId);
  return { kind: 'message', text: 'Saved.' };
}

const me = meDto('Member', {
  upn: 'anh@tenomad.vn',
  logworkMcpEnabled: true,
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Member', unit: 'Kỹ thuật' },
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

/** Token cá nhân giả cho dialog "Connect an AI agent"; `?tokens=0` để xem trạng thái trống. Giờ tính lùi từ lúc mở trang. */
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
let tokens: PersonalAccessTokenDto[] =
  params.get('tokens') === '0'
    ? []
    : [
        { id: 'T1', name: 'Claude Code laptop', createdAt: ago(26), expiresAt: ago(26 - 90 * 24), expired: false, lastUsedAt: ago(3), canSendMessages: true, canManageHolidays: true, canManageProjects: true },
        { id: 'T2', name: 'VS Code on the shared build machine in the Hanoi office (Ubuntu 24.04)', createdAt: ago(85 * 24), expiresAt: ago(-5 * 24), expired: false, lastUsedAt: ago(50), canSendMessages: true, canManageHolidays: false, canManageProjects: false },
        { id: 'T3', name: 'Copilot CLI', createdAt: ago(4), expiresAt: ago(4 - 30 * 24), expired: false, lastUsedAt: null, canSendMessages: false, canManageHolidays: false, canManageProjects: false },
        { id: 'T4', name: 'Old laptop', createdAt: ago(40 * 24), expiresAt: ago(10 * 24), expired: true, lastUsedAt: ago(12 * 24), canSendMessages: false, canManageHolidays: false, canManageProjects: false },
      ];

function personalTokens(url: URL, init?: RequestInit): Promise<Response> {
  if (init?.method === 'POST') {
    const { days, ...rest } = JSON.parse(init.body as string) as {
      name: string;
      days: number;
      canSendMessages: boolean;
      canManageHolidays: boolean;
      canManageProjects: boolean;
    };
    const token = { id: `T${++seq}`, ...rest, createdAt: ago(0), expiresAt: ago(-days * 24), expired: false, lastUsedAt: null };
    tokens = [token, ...tokens];
    return json({ token, secret: 'hrp_dev_0123456789abcdefghijklmnopqrstuv' } satisfies PersonalAccessTokenCreatedDto);
  }
  if (init?.method === 'DELETE') {
    const id = decodeURIComponent(url.pathname.split('/').pop()!);
    tokens = tokens.filter((t) => t.id !== id);
    // Chậm một nhịp để thấy nút Revoke đang quay.
    return new Promise((r) => setTimeout(r, 1500)).then(() => json({ id }));
  }
  return json(tokens);
}
let failures = 0;

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  if (url.pathname === '/api/me') return json(me);
  if (url.pathname.startsWith('/api/personal-tokens')) return personalTokens(url, init);
  if (url.pathname.startsWith('/api/logwork/')) {
    if (state === 'loading') return new Promise<Response>(() => undefined);
    // StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
    if (state === 'error' && failures++ < 2) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(url.pathname === `/api/logwork/${month}` ? page() : { ...page(), month: url.pathname.slice(-7), days: [] });
  }
  if (url.pathname === '/api/actions' && init?.method === 'POST') {
    const body = JSON.parse(init.body as string) as ActionRequestDto;
    if (body.verb === 'addLogwork' || body.verb === 'editLogwork' || body.verb === 'deleteLogwork') return json(write(body));
    if (body.verb === 'editDraft') return json(editDraft(body));
  }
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
