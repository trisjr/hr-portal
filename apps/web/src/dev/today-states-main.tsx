import type {
  ActionRequestDto,
  ActionResultDto,
  ApprovalListItemDto,
  CheckInViewDto,
  CheckOutViewDto,
  LogworkEditorDto,
  LogworkEntryDto,
  MeDto,
  ShiftName,
  TodayDto,
  TodayPunchDto,
} from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/today-states.html?state=<tên>&theme=light|dark`): dựng trang Hôm nay thật với dữ liệu giả
 * cho từng trạng thái, để xem và chụp đủ trạng thái mà không phải đổi đồng hồ của dev-fake. Bấm mốc thì mốc được ghi
 * ở giờ giả của trạng thái. Không nằm trong bản build vì Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'afternoon';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const DAY = todayVn();
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+07:00`).toISOString();
const NONE = { kind: 'none' } as const;
const EDITOR_EMPTY: LogworkEditorDto = {
  required: true,
  categories: [
    { name: 'Dev', description: 'Viết, sửa và kiểm thử code' },
    { name: 'Review', description: 'Đọc và góp ý PR của người khác' },
    { name: 'Meeting', description: null },
    { name: 'Support', description: null },
  ],
  entries: [],
};
const EDITOR: LogworkEditorDto = {
  ...EDITOR_EMPTY,
  entries: [
    {
      lineId: 'L1',
      addedAt: at('10:15'),
      category: 'Dev',
      content: 'Rebuild the Today page',
      links: ['https://github.com/tenomad/hr-portal/pull/1118'],
    },
    { lineId: 'L2', addedAt: at('16:40'), category: 'Review', content: 'Day ring states with HR', links: [] },
  ],
};

const checkIn = (shift: ShiftName, s: CheckInViewDto['state']): TodayPunchDto => ({
  view: { kind: 'checkIn', view: { personnelId: 'TNM001', workDate: DAY, shift, state: s } },
});
const checkOut = (shift: ShiftName, s: CheckOutViewDto['state'], logworkEditor: LogworkEditorDto | null = null): TodayPunchDto => ({
  view: { kind: 'checkOut', view: { personnelId: 'TNM001', workDate: DAY, shift, logworkEditor, state: s } },
});
const doneIn = (hhmm: string, late: Extract<CheckInViewDto['state'], { kind: 'done' }>['late'] = NONE) =>
  ({ kind: 'done', inAt: at(hhmm), late, outAt: null, note: null, acceptsNote: false }) as const;
const doneOut = (hhmm: string) => ({ kind: 'done', outAt: at(hhmm), note: null }) as const;
const OPEN = { kind: 'open' } as const;
const notOpenAt = (hhmm: string) => ({ kind: 'notOpen', opensAt: at(hhmm) }) as const;

const morningDone = [checkIn('MORNING', doneIn('08:04')), checkOut('MORNING', doneOut('12:01'))];

const PENDING: ApprovalListItemDto[] = [
  { requestId: 'R1', requesterName: 'Trần Thị Bích', type: 'LATE_GRACE', date: '2026-12-01', shift: 'MORNING' },
  { requestId: 'R2', requesterName: 'Lê Văn Cường', type: 'MISSING_PUNCH', date: '2026-12-01', shift: 'AFTERNOON' },
  { requestId: 'R3', requesterName: 'Phạm Minh Đức', type: 'NO_LOGWORK', date: '2026-12-02', shift: null },
  { requestId: 'R4', requesterName: 'Võ Thị Hà', type: 'MISSING_PUNCH', date: '2026-12-02', shift: 'MORNING' },
  { requestId: 'R5', requesterName: 'Đỗ Quang Huy', type: 'NO_LOGWORK', date: '2026-12-03', shift: null },
  { requestId: 'R6', requesterName: 'Bùi Thu Lan', type: 'MISSING_PUNCH', date: '2026-12-03', shift: 'MORNING' },
];

interface Scene {
  now: string;
  punches: TodayPunchDto[];
  pending?: ApprovalListItemDto[];
  shiftsOnLeave?: TodayDto['shiftsOnLeave'];
  dayOff?: TodayDto['dayOff'];
  sources?: TodayDto['sources'];
  /** Người xem của cảnh; mặc định là `memberMe`. */
  viewer?: MeDto;
}

const NO_RIGHTS: MeDto['can'] = { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false };
/** Nhân viên không có quyền quản lý nào. */
const memberMe: MeDto = {
  upn: 'anh@tenomad.vn',
  isOwner: false,
  can: NO_RIGHTS,
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Member', unit: 'Kỹ thuật' },
};
/** Head có Unit: xem được Overview, Reports và Attendance detail. */
const headMe: MeDto = {
  upn: 'anh@tenomad.vn',
  isOwner: false,
  can: { ...NO_RIGHTS, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Head', unit: 'Kỹ thuật' },
};

const SCENES: Record<string, Scene> = {
  morning: {
    now: '08:05',
    punches: [
      checkIn('MORNING', OPEN),
      checkOut('MORNING', notOpenAt('12:00')),
      checkIn('AFTERNOON', notOpenAt('13:30')),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
  },
  'checked-in': {
    now: '09:10',
    punches: [
      checkIn('MORNING', doneIn('08:04')),
      checkOut('MORNING', notOpenAt('12:00')),
      checkIn('AFTERNOON', notOpenAt('13:30')),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
  },
  late: {
    now: '08:42',
    punches: [
      checkIn('MORNING', doneIn('08:41', { kind: 'askReason', lateMinutes: 26 })),
      checkOut('MORNING', notOpenAt('12:00')),
      checkIn('AFTERNOON', notOpenAt('13:30')),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
  },
  afternoon: {
    now: '13:42',
    punches: [
      checkIn('MORNING', doneIn('08:04')),
      checkOut('MORNING', { kind: 'expired', outAt: null }),
      checkIn('AFTERNOON', OPEN),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
  },
  'in-shift': {
    now: '15:20',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:52', { kind: 'graceRequested', lateMinutes: 7 })), checkOut('AFTERNOON', notOpenAt('17:30'))],
  },
  checkout: {
    now: '17:40',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:28')), checkOut('AFTERNOON', OPEN)],
  },
  'logwork-editor-empty': {
    now: '17:40',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:28')), checkOut('AFTERNOON', OPEN, EDITOR_EMPTY)],
  },
  'logwork-editor': {
    now: '17:45',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:28')), checkOut('AFTERNOON', OPEN, EDITOR)],
  },
  'after-18': {
    now: '18:30',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:28')), checkOut('AFTERNOON', OPEN)],
  },
  done: {
    now: '18:05',
    punches: [...morningDone, checkIn('AFTERNOON', doneIn('13:28')), checkOut('AFTERNOON', doneOut('17:36'))],
  },
  expired: {
    now: '23:30',
    punches: [
      checkIn('MORNING', { kind: 'expired', inAt: null, outAt: null }),
      checkOut('MORNING', { kind: 'expired', outAt: null }),
      checkIn('AFTERNOON', { kind: 'expired', inAt: null, outAt: null }),
      checkOut('AFTERNOON', { kind: 'expired', outAt: null }),
    ],
  },
  halfday: {
    now: '13:42',
    punches: [checkIn('AFTERNOON', OPEN), checkOut('AFTERNOON', notOpenAt('17:30'))],
    shiftsOnLeave: [{ shift: 'MORNING', type: 'P' }],
  },
  proxy: {
    now: '13:42',
    punches: [
      checkIn('MORNING', doneIn('08:04')),
      checkOut('MORNING', doneOut('12:00')),
      checkIn('AFTERNOON', doneIn('13:35')),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
    sources: { hasProxyPunch: true },
  },
  empty: { now: '09:00', punches: [] },
  holiday: { now: '09:00', punches: [], dayOff: { kind: 'holiday', name: 'Giỗ Tổ Hùng Vương' } },
  weekend: { now: '09:00', punches: [], dayOff: { kind: 'weekend' } },
  leave: { now: '09:00', punches: [], dayOff: { kind: 'leave', type: 'P' } },
  head: {
    now: '13:42',
    viewer: headMe,
    punches: [
      checkIn('MORNING', doneIn('08:04')),
      checkOut('MORNING', doneOut('12:01')),
      checkIn('AFTERNOON', OPEN),
      checkOut('AFTERNOON', notOpenAt('17:30')),
    ],
    pending: PENDING,
  },
};

const scene = SCENES[state] ?? SCENES.afternoon!;
const me: MeDto =
  state === 'unknown' ? { upn: 'la@tenomad.vn', isOwner: false, can: NO_RIGHTS, employee: null } : (scene.viewer ?? memberMe);

const today = (): TodayDto => ({
  punches: scene.punches,
  pending: scene.pending ?? [],
  dayOff: scene.dayOff ?? null,
  shiftsOnLeave: scene.shiftsOnLeave ?? [],
  sources: scene.sources ?? { hasProxyPunch: false },
  shifts: { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } },
  now: at(scene.now),
  // Cảnh chụp màn hình đứng yên: không hẹn giờ tải lại.
  nextChangeAt: null,
});

/** Bấm mốc: ghi mốc đó ở giờ giả của trạng thái rồi trả view mới, như server. */
function punch(fields: Extract<ActionRequestDto, { verb: 'punch' }>): ActionResultDto {
  const i = scene.punches.findIndex(
    ({ view }) =>
      (view.kind === 'checkIn' || view.kind === 'checkOut') &&
      view.view.shift === fields.shift &&
      (fields.card === 'CHECK_IN') === (view.kind === 'checkIn'),
  );
  const old = scene.punches[i]!;
  const next =
    old.view.kind === 'checkIn'
      ? checkIn(old.view.view.shift, doneIn(scene.now))
      : old.view.kind === 'checkOut'
        ? checkOut(old.view.view.shift, doneOut(scene.now), old.view.view.logworkEditor)
        : old;
  scene.punches = scene.punches.map((p, j) => (j === i ? next : p));
  return { kind: 'view', view: next.view };
}

/** Thêm, sửa, xóa dòng logwork của Check-out chiều như server rồi trả view mới. */
function logworkAction(fields: Extract<ActionRequestDto, { verb: 'addLogwork' | 'editLogwork' | 'deleteLogwork' }>): ActionResultDto {
  const i = scene.punches.findIndex(({ view }) => view.kind === 'checkOut' && view.view.logworkEditor !== null);
  const old = scene.punches[i]!.view as Extract<TodayPunchDto['view'], { kind: 'checkOut' }>;
  const editor = old.view.logworkEditor!;
  const lineId = fields.verb === 'addLogwork' ? `L${Date.now()}` : fields.lineId;
  const line: LogworkEntryDto = {
    lineId,
    // Sửa giữ giờ thêm như server.
    addedAt: editor.entries.find((e) => e.lineId === lineId)?.addedAt ?? new Date().toISOString(),
    category: fields.verb === 'deleteLogwork' ? '' : fields.category,
    content: fields.verb === 'deleteLogwork' ? '' : (fields.content ?? ''),
    links: fields.verb === 'deleteLogwork' ? [] : fields.links.split('\n').filter((l) => l !== ''),
  };
  const entries =
    fields.verb === 'addLogwork'
      ? [...editor.entries, line]
      : fields.verb === 'editLogwork'
        ? editor.entries.map((e) => (e.lineId === line.lineId ? line : e))
        : editor.entries.filter((e) => e.lineId !== line.lineId);
  const next: TodayPunchDto = { view: { kind: 'checkOut', view: { ...old.view, logworkEditor: { ...editor, entries } } } };
  scene.punches = scene.punches.map((p, j) => (j === i ? next : p));
  return { kind: 'view', view: next.view };
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let failures = 0;

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  if (url.pathname === '/api/me') return json(me);
  if (url.pathname === '/api/today') {
    if (state === 'loading') return new Promise<Response>(() => undefined);
    // StrictMode ở dev gọi effect hai lần, nên hai lượt tải đầu cùng lỗi; Retry thì thành công.
    if (state === 'error' && failures++ < 2) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(today());
  }
  if (url.pathname === '/api/actions' && init?.method === 'POST') {
    const fields = JSON.parse(init.body as string) as ActionRequestDto;
    if (fields.verb === 'punch') return json(punch(fields));
    if (fields.verb === 'addLogwork' || fields.verb === 'editLogwork' || fields.verb === 'deleteLogwork') return json(logworkAction(fields));
    return json({ kind: 'message', text: 'Recorded.' } satisfies ActionResultDto);
  }
  return json({ error: 'Not found.' }, 404);
};

const router = createMemoryRouter(routes, { initialEntries: ['/'] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
