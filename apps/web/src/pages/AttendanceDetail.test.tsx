import type { AttendanceDetailDto, AttendanceTableDto, AttendanceTablePunchDto, AttendanceTableRowDto, MeDto } from '@hr-portal/contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
import { callsTo, json, liveEvents, memberMe, mockApi } from '@/test-utils';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PATH = '/chi-tiet-cham-cong';
const DAY = '2026-12-07';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1';

const adminMe: MeDto = {
  upn: 'admin@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM020', fullName: 'Trần Admin', role: 'Admin', unit: null },
};

const headMe: MeDto = {
  upn: 'head@x.vn',
  isOwner: false,
  can: { adminRights: false, manageHrData: false, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', role: 'Head', unit: 'Ocean' },
};

const NONE: AttendanceTablePunchDto = { time: null, proxyPunch: false, hasPunchNote: false, device: null };
const punch = (time: string, flags: Partial<AttendanceTablePunchDto> = {}) => ({ ...NONE, time, ...flags });
const SHIFT_HOURS: AttendanceTableDto['shifts'] = { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } };

/** TNM001 có mốc (Out sáng chấm hộ, In chiều có ghi chú mốc), ca sáng Muộn, ca chiều đang mở; TNM003 chưa có bản ghi. */
const DAY_TABLE: AttendanceTableDto = {
  days: [{ date: DAY, holiday: false }],
  shifts: SHIFT_HOURS,
  rows: [
    {
      personnelId: 'TNM001',
      fullName: 'Nguyễn Văn A',
      shortName: 'AnNV',
      unit: 'Ocean',
      days: [
        {
          date: DAY,
          outOfScope: false,
          employed: true,
          punches: {
            inMorning: punch('2026-12-07T01:05:00.000Z', { device: { kind: 'phone', label: 'iPhone · Safari' } }),
            outMorning: punch('2026-12-07T05:00:00.000Z', { proxyPunch: true }),
            inAfternoon: punch('2026-12-07T06:31:00.000Z', { hasPunchNote: true }),
            outAfternoon: NONE,
          },
          shiftStatus: { MORNING: 'LATE', AFTERNOON: null },
        },
      ],
    },
    {
      personnelId: 'TNM003',
      fullName: 'Lê Văn C',
      shortName: null,
      unit: 'Sky',
      days: [
        {
          date: DAY,
          outOfScope: false,
          employed: true,
          punches: { inMorning: NONE, outMorning: NONE, inAfternoon: NONE, outAfternoon: NONE },
          shiftStatus: { MORNING: 'P', AFTERNOON: 'Ro' },
        },
      ],
    },
  ],
};
const EMPTY: AttendanceTableDto = { days: [{ date: DAY, holiday: false }], rows: [], shifts: SHIFT_HOURS };
const range = (date: string) => `GET /api/attendance-detail?from=${date}&to=${date}`;

const MON = '2026-12-07';
const SUN = '2026-12-13';
const WEEK_RANGE = `GET /api/attendance-detail?from=${MON}&to=${SUN}`;
const WEEK_DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
/** Thứ 7, CN công ty nghỉ: API trả kèm cờ `weekend`, web không hiện cột. */
const WEEKEND_DAYS = [
  { date: '2026-12-12', holiday: false, weekend: true as const },
  { date: '2026-12-13', holiday: false, weekend: true as const },
];
/** Bảng tuần rỗng của 7 ngày `dates` (Thứ 2 đến CN). */
const emptyWeek = (dates: string[]): AttendanceTableDto => ({
  days: dates.map((date, i) => (i < 5 ? { date, holiday: false } : { date, holiday: false, weekend: true as const })),
  rows: [],
  shifts: SHIFT_HOURS,
});
const EMPTY_WEEK = emptyWeek([...WEEK_DAYS, '2026-12-12', '2026-12-13']);

const DETAIL: AttendanceDetailDto = {
  person: { personnelId: 'TNM001', fullName: 'Nguyễn Văn A' },
  date: DAY,
  slots: [
    { slot: 'inMorning', time: '2026-12-07T01:05:00.000Z', source: 'self', device: { ip: '198.51.100.4', userAgent: IPHONE, label: 'iPhone · Safari' }, note: null },
    { slot: 'outMorning', time: '2026-12-07T05:00:00.000Z', source: 'proxy', device: null, note: null },
    { slot: 'inAfternoon', time: '2026-12-07T06:31:00.000Z', source: 'unknown', device: null, note: null },
    { slot: 'outAfternoon', time: null, source: null, device: null, note: null },
  ],
};

/** Dựng app tại `path`, trả router để đọc URL hiện tại. */
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

const urlOf = (router: ReturnType<typeof renderAt>) => router.state.location.pathname + router.state.location.search;
/** Thẻ mốc trong panel chi tiết (panel là dialog nên phần trang phía sau bị ẩn khỏi cây truy cập). */
const slot = (name: string) => within(screen.getByRole('dialog')).getByRole('region', { name });
/** Các ô `td` (In, Out, Status của hai ca) của dòng có nút tên `name` ở bảng ngày. */
const cellsOf = (name: string) => within(screen.getByRole('button', { name }).closest('tr')!).getAllByRole('cell');

test('bảng ngày: cột gom theo ca (In, Out, Status) dưới giờ ca, dấu chấm hộ và ghi chú mốc, mốc trống là —; ca hôm nay có In chưa có Out là Open', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(DAY_TABLE) });
  renderAt(PATH);
  expect(await screen.findByRole('button', { name: 'Select date' })).toHaveTextContent('07/12/2026');
  // Đang xem hôm nay: không có nút Today.
  expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Today' })).not.toBeInTheDocument();

  const table = await screen.findByRole('table', { name: 'Attendance on Monday, 07/12/2026' });
  expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
    'Person',
    'Morning · 08:00–12:00',
    'Afternoon · 13:30–17:30',
    'In',
    'Out',
    'Status',
    'In',
    'Out',
    'Status',
  ]);
  // Ô tên: mã nhân viên rồi họ tên, không kèm Unit (Unit là tiêu đề nhóm); bảng ngày không dùng Tên ngắn.
  const name = within(table).getByRole('rowheader', { name: /^TNM001/ });
  expect(name).toHaveTextContent('TNM001Nguyễn Văn A');
  expect(name).not.toHaveTextContent('Ocean');
  const a = cellsOf('TNM001 Nguyễn Văn A');
  expect(a.map((x) => x.textContent)).toEqual(['08:05', '12:00', 'Late', '13:31', '—', 'Open']);
  expect(within(a[1]!).getByRole('img', { name: 'Proxy punch' })).toBeInTheDocument();
  expect(within(a[3]!).getByRole('img', { name: 'Has punch note' })).toBeInTheDocument();
  expect(within(a[0]!).getByRole('img', { name: 'iPhone · Safari' })).toHaveAttribute('title', 'iPhone · Safari');
  // Mốc không rõ thiết bị (ở đây là mốc chấm hộ) không có icon thiết bị.
  expect(within(a[1]!).getAllByRole('img')).toHaveLength(1);
  expect(cellsOf('TNM003 Lê Văn C').map((x) => x.textContent)).toEqual(['—', '—', 'P', '—', '—', 'Ro']);
});

test('bấm một dòng mở panel 4 mốc và ghi person lên URL; đóng panel thì bỏ person, giữ ngày', async () => {
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  fireEvent.click(await screen.findByRole('button', { name: 'TNM001 Nguyễn Văn A' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${DAY}&person=TNM001`));
  const panel = await screen.findByRole('dialog', { name: 'Nguyễn Văn A' });
  expect(panel).toHaveAccessibleDescription('TNM001 · Ocean · Monday, 07/12/2026');
  expect(await within(panel).findByRole('region', { name: 'Morning In' })).toBeInTheDocument();
  expect(callsTo(mock, `GET /api/attendance-detail/${DAY}/TNM001`)).toHaveLength(1);

  fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${DAY}`));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('link chia sẻ có date và person mở sẵn panel; người không có bản ghi ngày đó thấy trạng thái không tìm thấy', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM003`]: () => json({ error: 'Not found.' }, 404),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM003`);
  const panel = await screen.findByRole('dialog', { name: 'Lê Văn C' });
  expect(await within(panel).findByText('No attendance record found')).toBeInTheDocument();
});

test('đổi ngày: tải bảng ngày mới và bỏ person', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [range('2026-12-15')]: () => json({ ...EMPTY, days: [{ date: '2026-12-15', holiday: false }] }),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Select date' }));
  fireEvent.click(screen.getByRole('button', { name: /December 15th, 2026/ }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-15`));
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
});

test('‹ và › ở Day lùi, tiến một ngày và bỏ person', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [range('2026-12-08')]: () => json(EMPTY),
    [range('2026-12-06')]: () => json(EMPTY),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('link', { name: 'Next day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-08`));
  fireEvent.click(screen.getByRole('link', { name: 'Previous day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-07`));
  fireEvent.click(screen.getByRole('link', { name: 'Previous day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-06`));
});

test('‹ và › ở Week lùi, tiến 7 ngày, giữ view', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [WEEK_RANGE]: () => json(EMPTY_WEEK),
    [`GET /api/attendance-detail?from=2026-12-14&to=2026-12-20`]: () =>
      json(emptyWeek(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])),
  });
  const router = renderAt(`${PATH}?date=2026-12-09&view=week`);
  await screen.findByText('No one to show this week');
  fireEvent.click(screen.getByRole('link', { name: 'Next week' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-16&view=week`));
  expect(await screen.findByText('Week 14/12 – 18/12/2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Previous week' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
});

test('Today đưa date về hôm nay, giữ view', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
  mockApi({
    'GET /api/me': () => json(adminMe),
    [`GET /api/attendance-detail?from=2026-11-30&to=2026-12-06`]: () =>
      json(emptyWeek(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])),
    [WEEK_RANGE]: () => json(EMPTY_WEEK),
  });
  const router = renderAt(`${PATH}?date=2026-12-01&view=week`);
  await screen.findByText('No one to show this week');
  fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Today' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
});

test('khoảng đang xem có hôm nay: tín hiệu attendance (người khác chấm công) tải lại bảng ngầm', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  let loads = 0;
  // Lần tải lại: TNM003 không còn trong bảng.
  const mock = mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(loads++ === 0 ? DAY_TABLE : { ...DAY_TABLE, rows: DAY_TABLE.rows.slice(0, 1) }) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByRole('button', { name: 'TNM003 Lê Văn C' })).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('attendance');
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'TNM003 Lê Văn C' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'TNM001 Nguyễn Văn A' })).toBeInTheDocument();
  expect(callsTo(mock, range(DAY))).toHaveLength(2);
});

test('khoảng đã qua: không nghe tín hiệu, tab hiện lại cũng không tải lại', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  const past = '2026-12-01';
  const mock = mockApi({ 'GET /api/me': () => json(adminMe), [range(past)]: () => json(DAY_TABLE) });
  renderAt(`${PATH}?date=${past}`);
  await screen.findByRole('table');
  expect(() => liveEvents()).toThrow();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  visibility.mockRestore();
  await new Promise((r) => setTimeout(r, 50));
  expect(callsTo(mock, range(past))).toHaveLength(1);
});

test('mốc tự bấm hiện IP và User-Agent; mốc chấm hộ không có thiết bị; mốc cũ ghi trước khi có Thiết bị bấm', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const panel = await screen.findByRole('dialog');
  const self = await within(panel).findByRole('region', { name: 'Morning In' });
  expect(within(self).getByText('08:05')).toBeInTheDocument();
  expect(within(self).getByText('Self-punched')).toBeInTheDocument();
  expect(within(self).getByText('198.51.100.4')).toBeInTheDocument();
  expect(within(self).getByText('iPhone · Safari')).toBeInTheDocument();
  // User-Agent thô nằm trong <details> đóng, mở ra bằng "Show raw User-Agent".
  expect(within(self).getByText(IPHONE)).not.toBeVisible();
  fireEvent.click(within(self).getByText('Show raw User-Agent'));
  expect(within(self).getByText(IPHONE)).toBeVisible();

  const proxy = slot('Morning Out');
  expect(within(proxy).getByText('12:00')).toBeInTheDocument();
  expect(within(proxy).getByText('Proxy punch')).toBeInTheDocument();
  expect(within(proxy).getByText('No device: entered by Admin')).toBeInTheDocument();
  expect(within(proxy).queryByText('198.51.100.4')).not.toBeInTheDocument();

  const legacy = slot('Afternoon In');
  expect(within(legacy).getByText('13:31')).toBeInTheDocument();
  expect(within(legacy).getByText('Recorded before device tracking')).toBeInTheDocument();

  expect(within(slot('Afternoon Out')).getByText('Not punched')).toBeInTheDocument();
  // Chỉ xem: panel không có nút sửa nào.
  expect(within(panel).queryByRole('button', { name: /edit|save|delete/i })).not.toBeInTheDocument();
});

test('mốc tự bấm đã quá 3 tháng: ghi thiết bị bấm không còn lưu, vẫn giữ giờ và nguồn', async () => {
  const expired: AttendanceDetailDto = {
    ...DETAIL,
    slots: DETAIL.slots.map((s) => (s.slot === 'inMorning' ? { ...s, device: 'expired' } : s)),
  };
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(expired),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const self = await within(await screen.findByRole('dialog')).findByRole('region', { name: 'Morning In' });
  expect(within(self).getByText('08:05')).toBeInTheDocument();
  expect(within(self).getByText('Self-punched')).toBeInTheDocument();
  expect(within(self).getByText('Device record no longer kept (over 3 months)')).toBeInTheDocument();
  expect(within(self).queryByText('IP')).not.toBeInTheDocument();
});

test('ghi chú mốc hiện cạnh mốc của nó; mốc không có ghi chú hiện như cũ', async () => {
  const withNotes: AttendanceDetailDto = {
    ...DETAIL,
    slots: DETAIL.slots.map((s) => (s.slot === 'outMorning' ? { ...s, note: 'Đi khám bệnh' } : s)),
  };
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(withNotes),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const out = await within(await screen.findByRole('dialog')).findByRole('region', { name: 'Morning Out' });
  expect(within(out).getByText('12:00')).toBeInTheDocument();
  expect(within(out).getByText('Đi khám bệnh')).toBeInTheDocument();
  expect(within(slot('Morning In')).queryByText('Note')).not.toBeInTheDocument();
  expect(within(slot('Morning In')).queryByText('Đi khám bệnh')).not.toBeInTheDocument();
});

test('ngày không có ai trong phạm vi: trạng thái trống thay cho bảng', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(EMPTY) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('Head thấy trang và trạng thái trống khi ngày không có ai thuộc Unit của họ', async () => {
  mockApi({ 'GET /api/me': () => json(headMe), [range(DAY)]: () => json(EMPTY) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Access denied' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' })).toBeInTheDocument();
});

test('Head không có Unit (chỉ có seeAttendanceDetail): có mục trong nav và trạng thái trống, không phải Forbidden', async () => {
  const headNoUnitMe: MeDto = {
    upn: 'head2@x.vn',
    isOwner: false,
    can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true },
    employee: { personnelId: 'TNM011', fullName: 'Võ Head', role: 'Head', unit: null },
  };
  mockApi({ 'GET /api/me': () => json(headNoUnitMe), [range(DAY)]: () => json(EMPTY) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Access denied' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' })).toBeInTheDocument();
});

test('Member mở thẳng URL: trang Forbidden ngay, không gọi API', async () => {
  const mock = mockApi({ 'GET /api/me': () => json(memberMe) });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText('You do not have permission to view attendance details.')).toBeInTheDocument();
  expect(mock.mock.calls).toHaveLength(callsTo(mock, 'GET /api/me').length);
});

test('server vẫn trả 403 dù /api/me có seeAttendanceDetail: trang Forbidden với câu server trả', async () => {
  const text = 'You do not have permission to view attendance details.';
  mockApi({ 'GET /api/me': () => json(headMe), [range(DAY)]: () => json({ error: text }, 403) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText(text)).toBeInTheDocument();
});

test('link Daily / Weekly ghi view lên URL, giữ date; Week tải Thứ 2 đến CN của tuần chứa date, hiện Thứ 2 đến Thứ 6', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [range('2026-12-09')]: () => json(EMPTY), [WEEK_RANGE]: () => json(EMPTY_WEEK) });
  const router = renderAt(`${PATH}?date=2026-12-09`);
  const day = await screen.findByRole('link', { name: 'Daily' });
  expect(day).toHaveAttribute('aria-current', 'page');

  fireEvent.click(screen.getByRole('link', { name: 'Weekly' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
  expect(await screen.findByText('Week 07/12 – 11/12/2026')).toBeInTheDocument();
  expect(await screen.findByText('No one to show this week')).toBeInTheDocument();

  expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: 'Daily' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=day`));
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
});

const blankDay = (date: string) => ({
  date,
  outOfScope: false as const,
  employed: true,
  punches: { inMorning: NONE, outMorning: NONE, inAfternoon: NONE, outAfternoon: NONE },
  shiftStatus: { MORNING: null, AFTERNOON: null },
});

/**
 * Tuần 07–11/12, Thứ 4 là Ngày lễ. TNM001: Thứ 2 có đủ 4 mốc (In sáng Muộn, Out sáng chấm hộ, In chiều có ghi chú mốc),
 * Thứ 3 nghỉ P sáng và Ro chiều, Thứ 4 chưa có bản ghi, Thứ 5 thuộc Unit khác, Thứ 6 chưa tới.
 */
const WEEK: AttendanceTableDto = {
  days: [...WEEK_DAYS.map((date) => ({ date, holiday: date === '2026-12-09' })), ...WEEKEND_DAYS],
  shifts: SHIFT_HOURS,
  rows: [
    {
      personnelId: 'TNM001',
      fullName: 'Nguyễn Văn A',
      shortName: 'AnNV',
      unit: 'Ocean',
      days: [
        {
          date: '2026-12-07',
          outOfScope: false,
          employed: true,
          punches: {
            inMorning: punch('2026-12-07T01:05:00.000Z'),
            outMorning: punch('2026-12-07T05:00:00.000Z', { proxyPunch: true }),
            inAfternoon: punch('2026-12-07T06:31:00.000Z', { hasPunchNote: true }),
            outAfternoon: punch('2026-12-07T10:30:00.000Z'),
          },
          shiftStatus: { MORNING: 'LATE', AFTERNOON: 'ON_TIME' },
        },
        { ...blankDay('2026-12-08'), shiftStatus: { MORNING: 'P', AFTERNOON: 'Ro' } },
        blankDay('2026-12-09'),
        { date: '2026-12-10', outOfScope: true },
        blankDay('2026-12-11'),
        blankDay('2026-12-12'),
        blankDay('2026-12-13'),
      ],
    },
  ],
};

/** Các ô ngày (Thứ 2 đến Thứ 6) của dòng TNM001 trong bảng tuần; ô tên là tiêu đề dòng. */
const weekCells = async () => within((await screen.findByRole('rowheader', { name: /^TNM001/ })).closest('tr')!).getAllByRole('cell');

test('bảng tuần: cột Thứ 2 đến Thứ 6, hôm nay được đánh dấu; ô có giờ hai ca, mã nghỉ, Ro, L ngày lễ và Muộn nổi bật', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(WEEK) });
  renderAt(`${PATH}?date=2026-12-09&view=week`);

  const table = await screen.findByRole('table');
  const heads = within(table).getAllByRole('columnheader');
  expect(heads.map((c) => c.textContent)).toEqual(['Person', 'Mon 07/12', 'Tue 08/12', 'Wed 09/12Holiday', 'Thu 10/12', 'Fri 11/12']);
  expect(heads[3]).toHaveAttribute('aria-current', 'date');
  expect(heads[1]).not.toHaveAttribute('aria-current');

  const [mon, tue, wed, , fri] = await weekCells();
  expect(screen.getByRole('rowheader', { name: /^TNM001/ })).toHaveTextContent('AnNV');
  expect(mon).toHaveTextContent('08:05 – 12:00');
  expect(mon).toHaveTextContent('13:31 – 17:30');
  expect(within(mon!).getByRole('img', { name: 'Proxy punch' })).toBeInTheDocument();
  expect(within(mon!).getByRole('img', { name: 'Has punch note' })).toBeInTheDocument();
  // Chỉ ca sáng Muộn được tô màu cảnh báo, kèm chữ "Late" cho trình đọc màn hình.
  expect(within(mon!).getAllByText('Late')).toHaveLength(1);
  expect(within(mon!).getByRole('button')).toHaveAccessibleDescription(/08:05 – 12:00\s*Late/);
  expect(within(tue!).getByText('P')).toBeInTheDocument();
  expect(within(tue!).getByText('Ro')).toBeInTheDocument();
  expect(tue).not.toHaveTextContent('–');
  expect(within(wed!).getAllByText('L')).toHaveLength(2);
  expect(fri).not.toHaveTextContent(/\d/);
});

test('tuần có Ngày làm thay Thứ 7: thêm cột Thứ 7 cuối với chấm công của ngày đó; CN vẫn ẩn; tiêu đề tuần tới Thứ 7', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
  const [row] = WEEK.rows;
  const swap: AttendanceTableDto = {
    ...WEEK,
    days: WEEK.days.map((d) => (d.date === '2026-12-12' ? { date: d.date, holiday: false } : d)),
    rows: [
      {
        ...row!,
        days: row!.days.map((d) =>
          d.date === '2026-12-12'
            ? { ...blankDay(d.date), punches: { ...blankDay(d.date).punches, inMorning: punch('2026-12-12T01:00:00.000Z') }, shiftStatus: { MORNING: 'ON_TIME', AFTERNOON: 'P' } }
            : d,
        ),
      },
    ],
  };
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(swap) });
  renderAt(`${PATH}?date=2026-12-09&view=week`);

  const table = await screen.findByRole('table', { name: 'Attendance for the week 07/12 – 12/12/2026' });
  expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
    'Person',
    'Mon 07/12',
    'Tue 08/12',
    'Wed 09/12Holiday',
    'Thu 10/12',
    'Fri 11/12',
    'Sat 12/12',
  ]);
  expect(screen.getByText('Week 07/12 – 12/12/2026')).toBeInTheDocument();
  const cells = await weekCells();
  expect(cells).toHaveLength(6);
  expect(cells[5]).toHaveTextContent('08:00');
  expect(within(cells[5]!).getByText('P')).toBeInTheDocument();
});

test('bảng tuần: ô Ngày lễ không có bản ghi của người chưa vào làm hoặc đã nghỉ việc là —, không hiện L', async () => {
  const [row] = WEEK.rows;
  const notEmployed = { ...WEEK, rows: [{ ...row!, days: row!.days.map((d) => (d.date === '2026-12-09' ? { ...blankDay(d.date), employed: false } : d)) }] };
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(notEmployed) });
  renderAt(`${PATH}?date=2026-12-09&view=week`);
  const wed = (await weekCells())[2]!;
  expect(within(wed).queryByText('L')).not.toBeInTheDocument();
  expect(wed).toHaveTextContent(/^——$/);
});

test.each(['07-12-2026', '2026-13-01', '2026-02-30'])('ngày %s sai định dạng hoặc không có trên lịch: trang Not found, không gọi API bảng', async (date) => {
  const mock = mockApi({ 'GET /api/me': () => json(adminMe) });
  renderAt(`${PATH}?date=${date}`);
  expect(await screen.findByText('Page not found.')).toBeInTheDocument();
  // Lượt gọi duy nhất là /api/me của phiên.
  expect(mock.mock.calls).toHaveLength(callsTo(mock, 'GET /api/me').length);
});

test('bảng tuần: ngày thuộc Unit khác hiện "Other Unit", không có giờ và không bấm được', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(WEEK) });
  const router = renderAt(`${PATH}?date=2026-12-09&view=week`);
  const thu = (await weekCells())[3]!;
  expect(thu).toHaveTextContent(/^Other Unit$/);
  expect(within(thu).queryByRole('button')).not.toBeInTheDocument();
  fireEvent.click(thu);
  expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('bảng tuần: bấm một ô ghi date của ô và person lên URL, mở panel ngày đó; không tải lại bảng tuần', async () => {
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    [WEEK_RANGE]: () => json(WEEK),
    [`GET /api/attendance-detail/${MON}/TNM001`]: () => json(DETAIL),
  });
  const router = renderAt(`${PATH}?date=2026-12-09&view=week`);
  const name = 'TNM001 Nguyễn Văn A, Monday, 07/12/2026';
  fireEvent.click(await screen.findByRole('button', { name }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${MON}&view=week&person=TNM001`));
  const panel = await screen.findByRole('dialog', { name: 'Nguyễn Văn A' });
  expect(within(panel).getByText('TNM001 · Ocean · Monday, 07/12/2026')).toBeInTheDocument();
  expect(await within(panel).findByRole('region', { name: 'Morning In' })).toBeInTheDocument();
  expect(callsTo(mock, WEEK_RANGE)).toHaveLength(1);

  fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${MON}&view=week`));
  expect(screen.getByRole('table')).toBeInTheDocument();
});

test('bảng nhóm theo Unit: theo tên Unit, No Unit cuối, trong nhóm theo mã nhân viên; On time là chữ thường', async () => {
  const row = (personnelId: string, fullName: string, unit: string | null): AttendanceTableRowDto => ({
    personnelId,
    fullName,
    shortName: null,
    unit,
    days: [{ ...blankDay(DAY), shiftStatus: { MORNING: 'ON_TIME', AFTERNOON: 'LATE' } }],
  });
  const grouped: AttendanceTableDto = {
    ...EMPTY,
    rows: [row('TNM001', 'Nguyễn Văn A', 'Sky'), row('TNM002', 'Trần Thị B', null), row('TNM003', 'Lê Văn C', 'Ocean'), row('TNM004', 'Đỗ Thị D', 'Sky')],
  };
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(grouped) });
  renderAt(`${PATH}?date=${DAY}`);
  const table = await screen.findByRole('table');
  // Tiêu đề nhóm là tiêu đề dòng của cả nhóm; tiêu đề dòng của người là nút tên.
  const headers = within(table)
    .getAllByRole('rowheader')
    .map((h) => within(h).queryByRole('button')?.getAttribute('aria-label') ?? h.textContent);
  // Dòng nhóm: tên Unit, số người, số người Late (Ro, Leave không có ai nên không hiện).
  expect(headers).toEqual([
    'Ocean · 1 person · 1 Late',
    'TNM003 Lê Văn C',
    'Sky · 2 people · 2 Late',
    'TNM001 Nguyễn Văn A',
    'TNM004 Đỗ Thị D',
    'No Unit · 1 person · 1 Late',
    'TNM002 Trần Thị B',
  ]);
  const [, , morning, , , afternoon] = cellsOf('TNM001 Nguyễn Văn A');
  expect(within(morning!).getByText('On time')).toHaveAttribute('data-variant', 'quiet');
  expect(within(afternoon!).getByText('Late')).toHaveAttribute('data-variant', 'warning');
});

test('Head chỉ thấy một Unit vẫn có dòng tiêu đề nhóm Unit', async () => {
  mockApi({ 'GET /api/me': () => json(headMe), [range(DAY)]: () => json({ ...DAY_TABLE, rows: DAY_TABLE.rows.slice(0, 1) }) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByRole('rowheader', { name: /^Ocean/ })).toHaveTextContent('Ocean · 1 person · 1 Late');
});

test('ca hôm nay chưa có trạng thái và chưa có In: qua giờ bắt đầu ca là No In yet, chưa tới giờ ca là —; ngày khác hôm nay không đoán', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 12:00 giờ VN: đã qua giờ bắt đầu ca sáng (08:00), chưa tới ca chiều (13:30).
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  const noPunch = (date: string): AttendanceTableDto => ({
    days: [{ date, holiday: false }],
    shifts: SHIFT_HOURS,
    rows: [{ personnelId: 'TNM005', fullName: 'Vũ Văn E', shortName: null, unit: 'Ocean', days: [blankDay(date)] }],
  });
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(noPunch(DAY)), [range('2026-12-06')]: () => json(noPunch('2026-12-06')) });
  renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('button', { name: 'TNM005 Vũ Văn E' });
  expect(cellsOf('TNM005 Vũ Văn E').map((x) => x.textContent)).toEqual(['—', '—', 'No In yet', '—', '—', '—']);

  fireEvent.click(screen.getByRole('link', { name: 'Previous day' }));
  await screen.findByRole('table', { name: 'Attendance on Sunday, 06/12/2026' });
  expect(cellsOf('TNM005 Vũ Văn E').map((x) => x.textContent)).toEqual(['—', '—', '—', '—', '—', '—']);
});

test('bảng tuần: ca có mã vẫn hiện mã khi đã có một mốc; ca hôm nay chưa có trạng thái là Open hoặc No In yet, không suy ra Late', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Thứ 3, 14:00 giờ VN: đã qua giờ bắt đầu cả hai ca.
  vi.setSystemTime(new Date('2026-12-08T07:00:00.000Z'));
  const mon = blankDay('2026-12-07');
  const tue = blankDay('2026-12-08');
  const week: AttendanceTableDto = {
    ...EMPTY_WEEK,
    rows: [
      {
        personnelId: 'TNM001',
        fullName: 'Nguyễn Văn A',
        shortName: 'AnNV',
        unit: 'Ocean',
        days: [
          { ...mon, punches: { ...mon.punches, inMorning: punch('2026-12-07T01:00:00.000Z') }, shiftStatus: { MORNING: 'Ro', AFTERNOON: 'P' } },
          // In 08:20 mà ca chưa có trạng thái: không đoán Muộn.
          { ...tue, punches: { ...tue.punches, inMorning: punch('2026-12-08T01:20:00.000Z') } },
          ...WEEK_DAYS.slice(2).map(blankDay),
        ],
      },
    ],
  };
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(week) });
  renderAt(`${PATH}?date=2026-12-08&view=week`);
  const [monCell, tueCell] = await weekCells();
  expect(monCell).toHaveTextContent('08:00 – —');
  expect(within(monCell!).getByText('Ro')).toBeInTheDocument();
  expect(tueCell).toHaveTextContent('08:20 – Open');
  expect(within(tueCell!).getByText('No In yet')).toBeInTheDocument();
  expect(within(tueCell!).queryByText('Late')).not.toBeInTheDocument();
});

test('bảng ngày: Ngày lễ chưa có mã ca hiện L như bảng tuần, không hiện No In yet', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  const holiday: AttendanceTableDto = {
    days: [{ date: DAY, holiday: true }],
    shifts: SHIFT_HOURS,
    rows: [{ personnelId: 'TNM005', fullName: 'Vũ Văn E', shortName: null, unit: 'Ocean', days: [blankDay(DAY)] }],
  };
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(holiday) });
  renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('button', { name: 'TNM005 Vũ Văn E' });
  expect(cellsOf('TNM005 Vũ Văn E').map((x) => x.textContent)).toEqual(['—', '—', 'L', '—', '—', 'L']);
});

/** Nút lọc trong nhóm "Filter by exception". */
const chip = (name: string | RegExp) => within(screen.getByRole('group', { name: 'Filter by exception' })).getByRole('button', { name });
/** Mã nhân viên của các dòng người đang hiện (tiêu đề dòng không phải dòng nhóm Unit). */
const shownPeople = () =>
  screen
    .getAllByRole('rowheader')
    .map((h) => /^TNM\d+/.exec(h.textContent ?? '')?.[0])
    .filter((id) => id !== undefined);

test('thanh lọc: nút All và từng ngoại lệ có số người; bấm một nút chỉ còn đúng số người đó, giữ nhóm Unit', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(DAY_TABLE) });
  renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  const group = screen.getByRole('group', { name: 'Filter by exception' });
  expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'All (2)',
    'Late (1)',
    'Ro (1)',
    'Leave (1)',
    'Proxy (1)',
    'Note (1)',
  ]);
  expect(chip('All (2)')).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(chip('Ro (1)'));
  expect(chip('Ro (1)')).toHaveAttribute('aria-pressed', 'true');
  expect(shownPeople()).toEqual(['TNM003']);
  expect(screen.getByRole('rowheader', { name: /^Sky/ })).toHaveTextContent('Sky · 1 person · 1 Ro · 1 Leave');

  fireEvent.click(chip('Proxy (1)'));
  expect(shownPeople()).toEqual(['TNM001']);
  fireEvent.click(chip('All (2)'));
  expect(shownPeople()).toEqual(['TNM001', 'TNM003']);
});

test('tìm theo tên hoặc mã không phân biệt dấu, kể cả đ; số trên nút lọc tính theo kết quả tìm', async () => {
  const people: AttendanceTableDto = {
    ...EMPTY,
    rows: [
      ...DAY_TABLE.rows,
      { personnelId: 'TNM004', fullName: 'Đỗ Thị D', shortName: 'DoTD', unit: 'Sky', days: [{ ...blankDay(DAY), shiftStatus: { MORNING: 'LATE', AFTERNOON: null } }] },
    ],
  };
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(people) });
  renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  const search = screen.getByRole('searchbox', { name: 'Search by name or ID' });

  fireEvent.change(search, { target: { value: 'do thi' } });
  expect(shownPeople()).toEqual(['TNM004']);
  fireEvent.change(search, { target: { value: 'NGUYEN van' } });
  expect(shownPeople()).toEqual(['TNM001']);
  fireEvent.change(search, { target: { value: 'tnm00' } });
  expect(shownPeople()).toEqual(['TNM001', 'TNM003', 'TNM004']);
  expect(chip(/^Late/)).toHaveTextContent('Late (2)');
  fireEvent.change(search, { target: { value: 'van' } });
  expect(chip(/^Late/)).toHaveTextContent('Late (1)');

  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(search).toHaveValue('');
  expect(shownPeople()).toEqual(['TNM001', 'TNM003', 'TNM004']);
});

test('không ai khớp bộ lọc: trạng thái trống có nút xóa bộ lọc', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(DAY_TABLE) });
  renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name or ID' }), { target: { value: 'zzz' } });
  expect(screen.getByText('No one matches')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByRole('searchbox', { name: 'Search by name or ID' })).toHaveValue('');
  expect(shownPeople()).toEqual(['TNM001', 'TNM003']);
});

test('bộ lọc giữ nguyên khi sang ngày khác', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [range('2026-12-08')]: () => json({ ...DAY_TABLE, days: [{ date: '2026-12-08', holiday: false }] }),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  fireEvent.click(chip('Late (1)'));
  fireEvent.click(screen.getByRole('link', { name: 'Next day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-08`));
  await screen.findByRole('table', { name: 'Attendance on Tuesday, 08/12/2026' });
  expect(chip('Late (1)')).toHaveAttribute('aria-pressed', 'true');
  expect(shownPeople()).toEqual(['TNM001']);
});

test('bảng tuần: số trên nút lọc bằng số người hiện ra khi bấm', async () => {
  const quiet = { personnelId: 'TNM002', fullName: 'Trần Thị B', shortName: null, unit: 'Ocean', days: WEEK_DAYS.map(blankDay) };
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json({ ...WEEK, rows: [...WEEK.rows, quiet] }) });
  renderAt(`${PATH}?date=${MON}&view=week`);
  await weekCells();
  expect(chip(/^All/)).toHaveTextContent('All (2)');
  for (const name of ['Late', 'Ro', 'Leave', 'Proxy', 'Note']) {
    fireEvent.click(chip(new RegExp(`^${name} \\(`)));
    expect(chip(new RegExp(`^${name} \\(`))).toHaveTextContent(`${name} (${shownPeople().length})`);
    expect(shownPeople()).toEqual(['TNM001']);
  }
});

test('panel chi tiết: trạng thái hai ca như trên bảng, nút sang người sau và người trước theo thứ tự trên bảng', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
    [`GET /api/attendance-detail/${DAY}/TNM003`]: () => json({ error: 'Not found.' }, 404),
  });
  const router = renderAt(`${PATH}?date=${DAY}&person=TNM001`);
  const panel = await screen.findByRole('dialog', { name: 'Nguyễn Văn A' });
  const statuses = within(panel).getAllByRole('term').map((t) => `${t.textContent} ${t.nextElementSibling?.textContent}`);
  expect(statuses).toEqual(['Morning Late', 'Afternoon Open']);
  expect(within(panel).getByRole('button', { name: 'Previous person' })).toBeDisabled();

  fireEvent.click(within(panel).getByRole('button', { name: 'Next person: TNM003 Lê Văn C' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${DAY}&person=TNM003`));
  const next = await screen.findByRole('dialog', { name: 'Lê Văn C' });
  expect(within(next).getAllByRole('definition').map((d) => d.textContent)).toEqual(['P', 'Ro']);
  expect(within(next).getByRole('button', { name: 'Next person' })).toBeDisabled();
  expect(within(next).getByRole('button', { name: 'Previous person: TNM001 Nguyễn Văn A' })).toBeEnabled();
});

test('panel chi tiết ở Week: người sau bỏ qua người mà ngày đó thuộc Unit khác', async () => {
  const [row] = WEEK.rows;
  const elsewhere = { ...row!, personnelId: 'TNM002', fullName: 'Trần Thị B', days: row!.days.map((d) => (d.date === MON ? { date: MON, outOfScope: true as const } : d)) };
  const third = { ...row!, personnelId: 'TNM003', fullName: 'Lê Văn C' };
  mockApi({
    'GET /api/me': () => json(adminMe),
    [WEEK_RANGE]: () => json({ ...WEEK, rows: [row!, elsewhere, third] }),
    [`GET /api/attendance-detail/${MON}/TNM001`]: () => json(DETAIL),
  });
  renderAt(`${PATH}?date=${MON}&view=week&person=TNM001`);
  const panel = await screen.findByRole('dialog', { name: 'Nguyễn Văn A' });
  expect(within(panel).getByRole('button', { name: 'Next person: TNM003 Lê Văn C' })).toBeEnabled();
});

test('bảng tuần: ngày chưa tới không có mốc hay mã ca là ô trống, không bấm được; Ngày lễ sắp tới vẫn hiện L', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(WEEK) });
  renderAt(`${PATH}?date=${MON}&view=week`);
  const [, tue, wed, , fri] = await weekCells();
  expect(within(fri!).queryByRole('button')).not.toBeInTheDocument();
  expect(fri).toHaveTextContent(/^$/);
  expect(within(wed!).getByRole('button')).toHaveTextContent('LL');
  expect(within(tue!).getByRole('button')).toBeInTheDocument();
});
