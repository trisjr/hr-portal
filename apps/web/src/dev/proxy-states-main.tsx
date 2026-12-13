import type {
  ActionRequestDto,
  ActionResultDto,
  AdminEmployeeOptionDto,
  AttendanceDetailDto,
  AttendanceSlotDto,
  AttendanceTableDto,
  AttendanceTableRowDto,
  MeDto,
  PunchSlotDto,
  ShiftStatusDto,
} from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/App';
import { todayVn } from '@/lib/format';
import { SessionProvider } from '@/session';
import '@/styles/index.css';

/**
 * Điểm vào chỉ dùng ở dev (`/proxy-states.html?state=<tên>&theme=light|dark`): dựng trang Chấm hộ thật với dữ liệu giả
 * cho từng trạng thái, kể cả lỗi kiểm tra, hộp xác nhận và kết quả (tự điền ô, tự bấm nút sau khi tải). Không nằm trong
 * bản build vì Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const state = params.get('state') ?? 'add';
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);

const TODAY = todayVn();
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const before = (date: string, ok: (d: string) => boolean) => {
  let d = addDays(date, -1);
  while (!ok(d)) d = addDays(d, -1);
  return d;
};
/** Ngày làm việc gần nhất trước hôm nay; Ngày lễ là ngày làm việc trước đó một tuần; Thứ 7 gần nhất. */
const WORK_DAY = before(TODAY, (d) => dow(d) !== 0 && dow(d) !== 6);
const HOLIDAY = addDays(WORK_DAY, -7);
const SATURDAY = before(TODAY, (d) => dow(d) === 6);
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`).toISOString();

const me: MeDto = {
  upn: 'admin@tenomad.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM020', fullName: 'Hoàng Admin', role: 'Admin', unit: null },
};

type Times = Partial<Record<PunchSlotDto, string>>;
type Status = { MORNING?: ShiftStatusDto; AFTERNOON?: ShiftStatusDto };
const P: Status = { MORNING: 'P', AFTERNOON: 'P' };
const OK: Status = { MORNING: 'ON_TIME', AFTERNOON: 'ON_TIME' };
const FULL: Times = { inMorning: '07:58', outMorning: '12:02', inAfternoon: '13:26', outAfternoon: '17:34' };

type Person = [id: string, name: string, unit: string | null, times: Times, status: Status];

/** Mã, tên, Unit, mốc và trạng thái ca ngày WORK_DAY. */
const PEOPLE: Person[] = [
  ['TNM001', 'Nguyễn Văn An', 'Ocean', { inMorning: '08:47', inAfternoon: '13:28', outAfternoon: '17:35' }, { MORNING: 'LATE', AFTERNOON: 'ON_TIME' }],
  ['TNM002', 'Trần Thị Bích Ngọc', 'Ocean', {}, {}],
  ['TNM003', 'Lê Văn Cường', 'Mountain', FULL, OK],
  ['TNM004', 'Phạm Minh Đức', 'Pixel', { ...FULL, inMorning: '08:02' }, OK],
  ['TNM005', 'Võ Thị Hà', 'Pixel', {}, P],
  ['TNM006', 'Đỗ Quang Huy', 'Mountain', { inAfternoon: '13:31', outAfternoon: '17:33' }, { MORNING: 'Ro', AFTERNOON: 'ON_TIME' }],
  ['TNM007', 'Bùi Thu Lan', 'Ocean', { inMorning: '08:10', outMorning: '12:01' }, { MORNING: 'LATE', AFTERNOON: 'Ro' }],
  ['TNM008', 'Nguyễn Hoàng Bảo Khánh Uyên', 'Moon Nomad', { ...FULL, inMorning: '07:55' }, OK],
];
/** Thêm người cho trạng thái danh sách dài (quá 10 người thiếu thì gập). */
const MORE: [string, string, string | null][] = [
  ['TNM009', 'Hoàng Gia Bảo', 'Pixel'],
  ['TNM010', 'Phan Thị Mai', 'Mountain'],
  ['TNM011', 'Đặng Văn Nam', 'Ocean'],
  ['TNM012', 'Trịnh Thu Trang', null],
  ['TNM013', 'Lý Minh Khoa', 'Pixel'],
  ['TNM014', 'Mai Anh Thư', 'Moon Nomad'],
  ['TNM015', 'Tạ Quốc Việt', 'Mountain'],
  ['TNM016', 'Châu Ngọc Hân', 'Ocean'],
];
/** Danh sách dài: mọi người chưa có mốc nào. */
const roster: Person[] = state === 'bulk-many' ? [...PEOPLE, ...MORE].map(([id, name, unit]): Person => [id, name, unit, {}, {}]) : PEOPLE;

const OPTIONS: AdminEmployeeOptionDto[] = [...PEOPLE, ...MORE].map(([id, name, unit]) => ({
  personnelId: id,
  label: `${id} - ${name}${unit !== null ? ` (${unit})` : ''}`,
}));

const SLOTS: PunchSlotDto[] = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'];
const times = new Map<string, Times>(roster.map((p) => [p[0], { ...p[3] }]));
const statuses = new Map<string, Status>(roster.map((p) => [p[0], p[4]]));

function tableFor(date: string): AttendanceTableDto {
  const holiday = date === HOLIDAY;
  const working = date === WORK_DAY;
  const rows: AttendanceTableRowDto[] = working
    ? roster.map(([personnelId, fullName, unit]) => {
        const t = times.get(personnelId) ?? {};
        const s = statuses.get(personnelId) ?? {};
        const punch = (slot: PunchSlotDto) => ({ time: t[slot] !== undefined ? at(date, t[slot]) : null, proxyPunch: false, hasPunchNote: false, device: null });
        return {
          personnelId,
          fullName,
          shortName: null,
          unit,
          days: [
            {
              date,
              outOfScope: false,
              employed: true,
              punches: { inMorning: punch('inMorning'), outMorning: punch('outMorning'), inAfternoon: punch('inAfternoon'), outAfternoon: punch('outAfternoon') },
              shiftStatus: { MORNING: s.MORNING ?? null, AFTERNOON: s.AFTERNOON ?? null },
            },
          ],
        };
      })
    : [];
  return {
    days: [date === SATURDAY ? { date, holiday, weekend: true } : { date, holiday }],
    rows,
    shifts: { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } },
  };
}

/** Mốc của TNM001: tự bấm trên iPhone, mốc chiều chấm hộ sẵn, Out chiều quá 3 tháng nên đã xóa thiết bị. */
const SOURCES: Partial<Record<PunchSlotDto, Pick<AttendanceSlotDto, 'source' | 'device'>>> = {
  inMorning: { source: 'self', device: { ip: '198.51.100.4', userAgent: 'Mozilla/5.0 (iPhone)', label: 'iPhone · Safari' } },
  inAfternoon: { source: 'self', device: { ip: '198.51.100.4', userAgent: 'Mozilla/5.0 (iPhone)', label: 'iPhone · Safari' } },
  outAfternoon: { source: 'self', device: { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (Windows)', label: 'Windows · Chrome' } },
};

function detailOf(personnelId: string, date: string): AttendanceDetailDto | null {
  const t = times.get(personnelId);
  if (t === undefined || date !== WORK_DAY || SLOTS.every((s) => t[s] === undefined)) return null;
  const fullName = roster.find((p) => p[0] === personnelId)?.[1] ?? personnelId;
  return {
    person: { personnelId, fullName },
    date,
    slots: SLOTS.map((slot) => {
      const hhmm = t[slot];
      if (hhmm === undefined) return { slot, time: null, source: null, device: null, note: null };
      const origin = SOURCES[slot] ?? { source: 'self' as const, device: null };
      return { slot, time: at(date, hhmm), source: proxied.has(`${personnelId}:${slot}`) ? 'proxy' : origin.source, device: proxied.has(`${personnelId}:${slot}`) ? null : origin.device, note: null };
    }),
  };
}

const proxied = new Set<string>();
const SLOT_TEXT: Record<PunchSlotDto, string> = { inMorning: 'Morning In', outMorning: 'Morning Out', inAfternoon: 'Afternoon In', outAfternoon: 'Afternoon Out' };
const ddmmyyyy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

/** Trả kết quả chấm hộ như server và ghi mốc vào dữ liệu giả để lượt tải lại thấy mốc mới. */
function act(body: Extract<ActionRequestDto, { verb: 'proxy' }>): ActionResultDto {
  if (state === 'refused') return { kind: 'message', text: 'Cannot record a proxy punch for a future date.' };
  const what = `${SLOT_TEXT[body.slot]} at ${body.time} on ${ddmmyyyy(body.workDate)}`;
  if (body.mode === 'one') {
    times.set(body.personnelId, { ...times.get(body.personnelId), [body.slot]: body.time });
    proxied.add(`${body.personnelId}:${body.slot}`);
    const name = roster.find((p) => p[0] === body.personnelId)?.[1] ?? body.personnelId;
    return { kind: 'view', view: { kind: 'notice', title: 'Proxy punch', lines: [`Recorded ${what} for ${name} (${body.personnelId}).`] } };
  }
  let written = 0;
  let kept = 0;
  let leave = 0;
  for (const [id] of roster) {
    const t = times.get(id) ?? {};
    if (statuses.get(id)?.MORNING === 'P') leave++;
    else if (t[body.slot] !== undefined) kept++;
    else {
      times.set(id, { ...t, [body.slot]: body.time });
      written++;
    }
  }
  return {
    kind: 'view',
    view: {
      kind: 'notice',
      title: 'Company-wide proxy punch',
      lines: [`${what}.`, `Recorded: ${written} people.`, `Skipped (already punched): ${kept} people.`, `Skipped (on leave): ${leave} people.`],
    },
  };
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
  if (p === '/api/admin/employees') {
    if (state === 'forbidden') return json({ error: 'Only Admin and CEO can access this page.' }, 403);
    return json(OPTIONS);
  }
  if (p === '/api/attendance-detail') {
    if (state === 'loading') return never();
    if (state === 'error' && failTwice()) return json({ error: 'Server did not respond. Check your network and try again.' }, 500);
    return json(tableFor(url.searchParams.get('from') ?? TODAY));
  }
  const one = /^\/api\/attendance-detail\/([^/]+)\/([^/]+)$/.exec(p);
  if (one !== null) {
    const detail = detailOf(decodeURIComponent(one[2]!), one[1]!);
    return detail === null ? json({ error: 'No attendance record for this day.' }, 404) : json(detail);
  }
  if (p === '/api/actions' && init?.method === 'POST') {
    const body = JSON.parse(init.body as string) as ActionRequestDto;
    if (body.verb === 'proxy') return json(act(body));
  }
  return json({ error: 'Not found.' }, 404);
};

/** Chờ phần tử khớp `find` xuất hiện rồi làm `then`. */
function when<T>(find: () => T | null | undefined, then: (el: T) => void) {
  const id = window.setInterval(() => {
    const el = find();
    if (el === null || el === undefined) return;
    window.clearInterval(id);
    then(el);
  }, 50);
}

/** Gán giá trị như người gõ để React nhận `onChange`. */
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

const byText = (selector: string, match: (t: string) => boolean, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find((el) => match(el.textContent?.trim() ?? ''));
const reasonBox = () => document.querySelector<HTMLTextAreaElement>('textarea[name="reason"]');
const submitButton = () => document.querySelector<HTMLButtonElement>('main form button[type="submit"]');

/** Điền lý do (và giờ), rồi bấm gửi nếu `submit`; `confirm` bấm thêm nút xác nhận của hộp thoại. */
function fillForm({ reason, time, submit = false, confirm = false }: { reason: string; time?: string; submit?: boolean; confirm?: boolean }) {
  when(reasonBox, (box) => {
    type(box, reason);
    if (time !== undefined) {
      const input = document.querySelector<HTMLInputElement>('input[name="time"]');
      if (input !== null) type(input, time);
    }
    if (!submit) return;
    when(submitButton, (button) => {
      button.click();
      if (confirm) when(() => byText('[role="dialog"] button', (t) => t.startsWith('Record ')), (b) => b.click());
    });
  });
}

const Q = (query: Record<string, string>) => `/admin/cham-ho?${new URLSearchParams(query).toString()}`;
const ONE = { personnelId: 'TNM001', workDate: WORK_DAY };
const PATHS: Record<string, string> = {
  empty: Q({ workDate: WORK_DAY }),
  picker: Q({ workDate: WORK_DAY }),
  add: Q({ ...ONE, slot: 'outMorning' }),
  replace: Q({ ...ONE, slot: 'inMorning' }),
  norecord: Q({ personnelId: 'TNM002', workDate: WORK_DAY, slot: 'inMorning' }),
  warn: Q({ personnelId: 'TNM002', workDate: WORK_DAY, slot: 'inMorning' }),
  errors: Q({ ...ONE, slot: 'outMorning' }),
  refused: Q({ ...ONE, slot: 'outMorning' }),
  done: Q({ ...ONE, slot: 'outMorning' }),
  loading: Q({ workDate: WORK_DAY }),
  error: Q({ ...ONE }),
  forbidden: Q({ workDate: WORK_DAY }),
  bulk: Q({ mode: 'all', workDate: WORK_DAY, slot: 'inMorning' }),
  'bulk-pick': Q({ mode: 'all', workDate: WORK_DAY }),
  'bulk-confirm': Q({ mode: 'all', workDate: WORK_DAY, slot: 'inMorning' }),
  'bulk-done': Q({ mode: 'all', workDate: WORK_DAY, slot: 'inMorning' }),
  'bulk-many': Q({ mode: 'all', workDate: WORK_DAY, slot: 'inMorning' }),
  'bulk-holiday': Q({ mode: 'all', workDate: HOLIDAY }),
  'bulk-weekend': Q({ mode: 'all', workDate: SATURDAY }),
};

const REASON = 'Forgot to punch out, confirmed on Teams';
const BULK_REASON = 'Office power failure 07:30–09:00';
if (state === 'add' || state === 'replace') fillForm({ reason: state === 'add' ? REASON : 'Power cut at home, Head confirmed on Teams' });
else if (state === 'warn') fillForm({ reason: 'Forgot to punch in, confirmed on Teams', time: '15:00' });
else if (state === 'errors') fillForm({ reason: '  ', submit: true });
else if (state === 'refused' || state === 'done') fillForm({ reason: REASON, submit: true });
else if (state === 'bulk' || state === 'bulk-many') fillForm({ reason: BULK_REASON });
else if (state === 'bulk-confirm') fillForm({ reason: BULK_REASON, submit: true });
else if (state === 'bulk-done') fillForm({ reason: BULK_REASON, submit: true, confirm: true });
else if (state === 'picker') when(() => document.querySelector<HTMLButtonElement>('button[role="combobox"]:not([disabled])'), (b) => b.click());

const router = createMemoryRouter(routes, { initialEntries: [PATHS[state] ?? PATHS.add!] });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
