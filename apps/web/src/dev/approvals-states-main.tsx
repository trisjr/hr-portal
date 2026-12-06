import type {
  ActionResultDto,
  AdminEmployeeOptionDto,
  ApprovalListItemDto,
  ApprovalViewDto,
  EmployeeDto,
  HrRequestDto,
  MeDto,
  ReportDto,
  ViewDto,
} from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/approvals-states.html?state=<tên>&theme=light|dark`): dựng trang Duyệt đơn và chi tiết đơn
 * thật với dữ liệu giả cho từng trạng thái, để xem và chụp đủ trạng thái (kể cả hộp thoại, bằng cách tự bấm nút sau khi
 * tải). Thêm vài trang dùng chung DataTable, Dialog, ChoiceRow để soát chỗ ảnh hưởng. Không nằm trong bản build vì
 * Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'list';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const DAY = todayVn();
const daysAgo = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`).toISOString();

const me: MeDto = {
  upn: 'admin@tenomad.vn',
  isOwner: false,
  employee: { personnelId: 'TNM002', fullName: 'Trần Thị Admin', role: 'Admin', unit: null },
};

const LIST: ApprovalListItemDto[] = [
  { requestId: 'R101', requesterName: 'Trần Thị Bích Ngọc', type: 'LATE_GRACE', date: daysAgo(0), shift: 'Sáng' },
  { requestId: 'R102', requesterName: 'Lê Văn Cường', type: 'MISSING_PUNCH', date: daysAgo(1), shift: 'Chiều' },
  { requestId: 'R103', requesterName: 'Phạm Minh Đức', type: 'NO_LOGWORK', date: daysAgo(1), shift: null },
  { requestId: 'R104', requesterName: 'Võ Thị Hà', type: 'ABSENT_SHIFT', date: daysAgo(2), shift: 'Sáng' },
  { requestId: 'R105', requesterName: 'Nguyễn Hoàng Bảo Khánh Uyên', type: 'MISSING_PUNCH', date: daysAgo(3), shift: 'Sáng' },
  { requestId: 'R106', requesterName: 'Đỗ Quang Huy', type: 'NO_LOGWORK', date: daysAgo(6), shift: null },
  { requestId: 'R107', requesterName: 'Bùi Thu Lan', type: 'LATE_GRACE', date: daysAgo(8), shift: 'Chiều' },
];

const WORK_DAY = daysAgo(1);
const request = (over: Partial<HrRequestDto> = {}): HrRequestDto => ({
  requestId: 'R101',
  type: 'LATE_GRACE',
  personnelId: 'TNM014',
  workDate: WORK_DAY,
  shift: 'Sáng',
  reason: 'Kẹt xe trên cầu Sài Gòn, đã nhắn trưởng nhóm lúc 08:20.',
  note: null,
  status: 'Chờ duyệt',
  approver: 'TNM002',
  decidedBy: null,
  decidedAt: null,
  submitDeadline: null,
  createdAt: at(WORK_DAY, '08:42'),
  version: 3,
  absence: null,
  ...over,
});

const PUNCHES: NonNullable<ApprovalViewDto['punches']> = {
  inMorning: at(WORK_DAY, '08:41'),
  outMorning: at(WORK_DAY, '12:03'),
  inAfternoon: at(WORK_DAY, '13:28'),
  outAfternoon: at(WORK_DAY, '17:36'),
};

const PENDING: ApprovalViewDto['state'] = { kind: 'pending', approveBlocked: null, heldBy: null };
const decided = (
  status: 'Đã duyệt' | 'Từ chối',
  over: Partial<Extract<ApprovalViewDto['state'], { kind: 'decided' }>> = {},
): ApprovalViewDto['state'] => ({
  kind: 'decided',
  status,
  decidedByName: 'Trần Thị Admin',
  decidedAt: at(DAY, '10:30'),
  canReopen: false,
  ...over,
});

const approval = (
  s: ApprovalViewDto['state'] = PENDING,
  req: Partial<HrRequestDto> = {},
  over: Partial<ApprovalViewDto> = {},
): ViewDto => ({
  kind: 'approval',
  view: {
    request: request(req),
    requester: { personnelId: 'TNM014', fullName: 'Trần Thị Bích Ngọc', unit: 'Ocean' },
    punches: PUNCHES,
    state: s,
    ...over,
  },
});

const ABSENT_PUNCHES = { inMorning: null, outMorning: null, inAfternoon: at(WORK_DAY, '13:31'), outAfternoon: at(WORK_DAY, '17:34') };
const LONG_REASON =
  'Sáng nay mạng nhà em mất từ 07:50 tới 08:35 nên không mở được trang chấm công. Em đã nhắn nhóm Ocean lúc 08:05 và gửi ảnh chụp màn hình lỗi của nhà mạng.\nNhờ Admin xem lại giúp em.';

/** Chi tiết đơn theo trạng thái; `auto` là chữ trên nút được tự bấm sau khi tải. */
const DETAIL: Record<string, { view: ViewDto; auto?: string; postFails?: boolean }> = {
  pending: { view: approval() },
  held: {
    view: approval({ kind: 'pending', approveBlocked: null, heldBy: { name: 'Trần Thị Admin', at: at(DAY, '09:12') } }, { status: 'Tạm hoãn' }),
  },
  'week-used': { view: approval({ kind: 'pending', approveBlocked: 'WEEK_USED', heldBy: null }) },
  'missing-punch': {
    view: approval(PENDING, { type: 'MISSING_PUNCH', shift: 'Chiều', reason: 'Quên bấm Check-out chiều.', note: 'Rời văn phòng lúc 17:40, có logwork tới 17:35.' }, { punches: { ...PUNCHES, outAfternoon: null } }),
  },
  'no-logwork': { view: approval(PENDING, { type: 'NO_LOGWORK', shift: null, reason: '' }) },
  'no-punches': { view: approval(PENDING, { type: 'MISSING_PUNCH', shift: 'Sáng' }, { punches: null }) },
  'long-reason': {
    view: approval(PENDING, { reason: LONG_REASON, note: 'Đã đối chiếu với trưởng nhóm.' }, {
      requester: { personnelId: 'TNM105', fullName: 'Nguyễn Hoàng Bảo Khánh Uyên', unit: 'Moon Nomad' },
    }),
  },
  accepted: { view: approval(decided('Đã duyệt', { canReopen: true }), { status: 'Đã duyệt' }) },
  rejected: { view: approval(decided('Từ chối'), { status: 'Từ chối', note: 'Thiếu minh chứng.' }) },
  retry: { view: approval(decided('Đã duyệt', { retry: true }), { status: 'Đã duyệt' }) },
  forbidden: { view: approval({ kind: 'forbidden' }) },
  'absent-morning': { view: approval(PENDING, { type: 'ABSENT_SHIFT', reason: '' }, { punches: ABSENT_PUNCHES }) },
  'absent-afternoon': {
    view: approval(PENDING, { type: 'ABSENT_SHIFT', shift: 'Chiều', reason: '' }, { punches: { ...PUNCHES, inAfternoon: null, outAfternoon: null } }),
  },
  'absent-decided': {
    view: approval(decided('Đã duyệt', { canReopen: true }), {
      type: 'ABSENT_SHIFT',
      reason: '',
      status: 'Đã duyệt',
      absence: { code: 'KL', fullDay: true, ruleBreach: true },
    }, { punches: ABSENT_PUNCHES }),
  },
  'reject-dialog': { view: approval(), auto: 'Reject' },
  'reopen-dialog': { view: approval(decided('Đã duyệt', { canReopen: true }), { status: 'Đã duyệt' }), auto: 'Reopen' },
  'action-error': { view: approval(), auto: 'Accept', postFails: true },
};

const EMPLOYEES: EmployeeDto[] = [
  ['TNM001', 'Nguyễn Văn Ánh', 'Mountain', 'Head'],
  ['TNM002', 'Trần Thị Admin', null, 'Admin'],
  ['TNM014', 'Trần Thị Bích Ngọc', 'Ocean', 'Member'],
  ['TNM105', 'Nguyễn Hoàng Bảo Khánh Uyên', 'Moon Nomad', 'Member'],
].map(([personnelId, fullName, unit, role]) => ({
  personnelId: personnelId!,
  fullName: fullName!,
  email: `${personnelId!.toLowerCase()}@tenomad.vn`,
  unit: unit ? { id: unit, name: unit } : null,
  role: role as EmployeeDto['role'],
  attendanceRequired: true,
  logworkRequired: role !== 'Admin',
  active: true,
  startDate: '2025-03-01',
  endDate: null,
  shortName: null,
}));

const REPORT: ReportDto = {
  title: 'Daily Report — Today (Admin)',
  sections: [
    { kind: 'metrics', heading: 'Overview', items: [{ label: 'Attendance', value: '96,4%' }, { label: 'On-time', value: '88,0%' }] },
    {
      kind: 'table',
      heading: 'By unit',
      columns: ['Unit', 'Present', 'Late', 'Absent'],
      rows: [
        ['Mountain', '6', '1', '0'],
        ['Ocean', '7', '0', '1'],
        ['Pixel', '5', '2', ''],
      ],
    },
  ],
};

const PROXY_OPTIONS: AdminEmployeeOptionDto[] = EMPLOYEES.map((e) => ({ personnelId: e.personnelId, label: `${e.personnelId} · ${e.fullName}` }));

const LIST_STATES: Record<string, { items?: ApprovalListItemDto[]; auto?: () => void }> = {
  list: { items: LIST },
  'list-one-type': { items: LIST.filter((r) => r.type === 'MISSING_PUNCH') },
  'list-filtered': { items: LIST, auto: () => clickButton((t) => t.startsWith('Missing punch')) },
  'list-no-match': { items: LIST, auto: () => typeSearch('zzz') },
  'list-empty': { items: [] },
  'list-loading': {},
  'list-error': {},
};

function clickButton(match: (text: string) => boolean) {
  const id = window.setInterval(() => {
    const button = Array.from(document.querySelectorAll('button')).find((b) => match(b.textContent?.trim() ?? ''));
    if (button === undefined) return;
    window.clearInterval(id);
    button.click();
  }, 50);
}

function typeSearch(value: string) {
  const id = window.setInterval(() => {
    const input = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (input === null) return;
    window.clearInterval(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, 50);
}

const path =
  state in LIST_STATES
    ? '/duyet'
    : state === 'employees' || state === 'employee-dialog'
      ? '/admin/nhan-vien'
      : state === 'report'
        ? `/bao-cao/ngay/${DAY}`
        : state === 'proxy'
          ? '/admin/cham-ho'
          : '/duyet/R101';

const scene = DETAIL[state] ?? DETAIL.pending!;
let shown: ViewDto = scene.view;

/** Trả kết quả của một lượt bấm như server: đơn đổi trạng thái và tăng phiên bản. */
function act(fields: Record<string, string>): ActionResultDto {
  const base = shown.kind === 'approval' ? shown.view : null;
  if (base === null) return { kind: 'message', text: 'Recorded.' };
  const req = { ...base.request, version: base.request.version + 1 };
  const next = (s: ApprovalViewDto['state'], over: Partial<HrRequestDto> = {}): ViewDto => ({
    kind: 'approval',
    view: { ...base, request: { ...req, ...over }, state: s },
  });
  if (fields.verb === 'reopen') shown = next(PENDING, { status: 'Chờ duyệt', absence: null });
  else if (fields.verb === 'decideAbsence') {
    const code = fields.decision as 'P' | 'KL' | 'Ro' | 'pending';
    shown =
      code === 'pending'
        ? next({ kind: 'pending', approveBlocked: null, heldBy: { name: 'Trần Thị Admin', at: new Date().toISOString() } })
        : next(decided('Đã duyệt', { decidedAt: new Date().toISOString(), canReopen: true }), {
            status: 'Đã duyệt',
            absence: { code, fullDay: fields.fullDay === 'true', ruleBreach: fields.ruleBreach === 'true' },
          });
  } else if (fields.decision === 'pending') {
    shown = next({ kind: 'pending', approveBlocked: null, heldBy: { name: 'Trần Thị Admin', at: new Date().toISOString() } }, { status: 'Tạm hoãn' });
  } else {
    const status = fields.decision === 'reject' ? 'Từ chối' : 'Đã duyệt';
    shown = next(decided(status, { decidedAt: new Date().toISOString(), canReopen: true }), { status });
  }
  return { kind: 'view', view: shown };
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const never = () => new Promise<Response>(() => undefined);
let failures = 0;
// StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
const failTwice = () => failures++ < 2;

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  const p = url.pathname;
  if (p === '/api/me') return json(me);
  if (p === '/api/approvals') {
    if (state === 'list-loading') return never();
    if (state === 'list-error' && failTwice()) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json({ items: LIST_STATES[state]?.items ?? LIST });
  }
  if (p.startsWith('/api/approvals/')) {
    if (state === 'detail-loading') return never();
    if (state === 'detail-error' && failTwice()) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(shown);
  }
  if (p === '/api/actions' && init?.method === 'POST') {
    if (scene.postFails === true) return json({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' }, 500);
    return json(act(JSON.parse(init.body as string) as Record<string, string>));
  }
  if (p === '/api/employees') return json(EMPLOYEES);
  if (p === '/api/admin/employees') return json(PROXY_OPTIONS);
  if (p.startsWith('/api/reports/')) return json(REPORT);
  return json({ error: 'Not found.' }, 404);
};

const auto = LIST_STATES[state]?.auto;
if (auto !== undefined) auto();
else if (state === 'employee-dialog') clickButton((t) => t === 'Add employee');
else if (scene.auto !== undefined && path.startsWith('/duyet/')) clickButton((t) => t === scene.auto);

const router = createMemoryRouter(routes, { initialEntries: [path] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
