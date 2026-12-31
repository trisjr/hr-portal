import type {
  ActionRequestDto,
  ActionResultDto,
  ApprovalListItemDto,
  CheckInViewDto,
  CheckOutViewDto,
  DayOffDto,
  LogworkEditorDto,
  LogworkEntryDto,
  MeDto,
  NextShiftDto,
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
import { logworkEditor } from '@/testing/logwork';
import { meDto } from '@/testing/me';
import * as build from '@/testing/today';
import { OPEN } from '@/testing/today';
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
const WEEKEND = { kind: 'weekend' } as const;
const EDITOR_EMPTY = logworkEditor();
const EDITOR = logworkEditor({
  entries: [
    {
      lineId: 'L1',
      addedAt: at('10:15'),
      project: 'Dev',
      content: 'Rebuild the Today page',
      links: ['https://github.com/tenomad/hr-portal/pull/1118'],
      detail: 'Tách DayRing thành component riêng.\nVướng: khung giờ chiều lệch 1 phút.\n\nBước tiếp: test trên mobile.',
    },
    { lineId: 'L2', addedAt: at('16:40'), project: 'Review', content: 'Day ring states with HR', links: [], detail: null },
  ],
});

// Thẻ của TNM001 hôm nay; giờ `HH:MM` là giờ VN của hôm nay.
const CARD = { personnelId: 'TNM001', workDate: DAY };
const checkIn = (shift: ShiftName, s: CheckInViewDto['state']): TodayPunchDto => build.checkIn(shift, s, CARD);
const checkOut = (shift: ShiftName, s: CheckOutViewDto['state'], logworkEditor: LogworkEditorDto | null = null): TodayPunchDto =>
  build.checkOut(shift, s, { ...CARD, logworkEditor });
const doneIn = (hhmm: string, late: Extract<CheckInViewDto['state'], { kind: 'done' }>['late'] = NONE) => build.doneIn({ inAt: at(hhmm), late });
const doneOut = (hhmm: string) => build.doneOut({ outAt: at(hhmm) });
const notOpenAt = (hhmm: string) => build.notOpen(at(hhmm));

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
  /** Đợt nghỉ từ hôm nay, mỗi phần tử một ngày; ca kế tiếp là ngày ngay sau. */
  daysOff?: DayOffDto[];
  /** Các ca phải chấm công ngày đi làm lại; mặc định cả hai. */
  nextShifts?: ShiftName[];
  sources?: TodayDto['sources'];
  /** Người xem của cảnh; mặc định là `memberMe`. */
  viewer?: MeDto;
}

/** Nhân viên không có quyền quản lý nào. */
const memberMe = meDto('Member', {
  upn: 'anh@tenomad.vn',
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Member', unit: 'Kỹ thuật' },
});
/** Head có Unit: xem được Overview, Reports và Attendance detail. */
const headMe = meDto('Head', {
  upn: 'anh@tenomad.vn',
  employee: { personnelId: 'TNM001', fullName: 'Nguyễn Văn Ánh', role: 'Head', unit: 'Kỹ thuật' },
});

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
  holiday: { now: '09:00', punches: [], daysOff: [{ kind: 'holiday', name: 'Tết Dương lịch' }, WEEKEND, WEEKEND] },
  'holiday-admin': {
    now: '09:00',
    viewer: meDto('Admin'),
    punches: [],
    daysOff: [{ kind: 'holiday', name: 'Tết Dương lịch' }, WEEKEND, WEEKEND],
    pending: PENDING,
  },
  // Đợt nghỉ dài, tên Ngày lễ dài, ngày đi làm lại nghỉ phép ca sáng.
  'holiday-long': {
    now: '09:00',
    punches: [],
    daysOff: [
      { kind: 'holiday', name: 'Ngày Giải phóng miền Nam, thống nhất đất nước và Quốc tế Lao động' },
      WEEKEND,
      WEEKEND,
      ...Array.from({ length: 5 }, () => ({ kind: 'leave', type: 'P' }) as const),
      WEEKEND,
      WEEKEND,
    ],
    nextShifts: ['AFTERNOON'],
  },
  weekend: { now: '09:00', punches: [], daysOff: [WEEKEND, WEEKEND] },
  leave: { now: '09:00', punches: [], daysOff: [{ kind: 'leave', type: 'P' }] },
  // Nghỉ dài hơn khoảng server tìm: không biết ca kế tiếp.
  'leave-open-ended': { now: '09:00', punches: [], dayOff: { kind: 'leave', type: 'KL' } },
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
  state === 'unknown' ? meDto('Member', { upn: 'la@tenomad.vn', employee: null }) : (scene.viewer ?? memberMe);

const dayAfter = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Ca kế tiếp như server trả: ngày ngay sau `daysOff`, khung In mở 15 phút trước ca đầu. */
function nextShiftAfter(daysOff: DayOffDto[], shifts: ShiftName[] = ['MORNING', 'AFTERNOON']): NextShiftDto {
  const date = dayAfter(daysOff.length);
  return {
    date,
    shifts,
    opensAt: new Date(`${date}T${shifts[0] === 'MORNING' ? '07:45' : '13:15'}:00+07:00`).toISOString(),
    daysOff: daysOff.map((reason, i) => ({ date: dayAfter(i), reason })),
  };
}

const today = (): TodayDto =>
  build.todayDto({
    punches: scene.punches,
    pending: scene.pending ?? [],
    dayOff: scene.dayOff ?? scene.daysOff?.[0] ?? null,
    nextShift: scene.daysOff === undefined ? null : nextShiftAfter(scene.daysOff, scene.nextShifts),
    shiftsOnLeave: scene.shiftsOnLeave ?? [],
    sources: scene.sources ?? { hasProxyPunch: false },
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
  const current = editor.entries.find((e) => e.lineId === lineId);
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
