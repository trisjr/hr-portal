import type { AttendanceDetailDto, AttendanceTableDto, AttendanceTablePunchDto, MeDto } from '@hr-portal/contract';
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
  employee: { personnelId: 'TNM020', fullName: 'Trần Admin', role: 'Admin', unit: null },
};

const NONE: AttendanceTablePunchDto = { time: null, proxyPunch: false, hasPunchNote: false };
const punch = (time: string, flags: Partial<AttendanceTablePunchDto> = {}) => ({ ...NONE, time, ...flags });

/** TNM001 có mốc (Out sáng chấm hộ, In chiều có ghi chú mốc), ca sáng Muộn, ca chiều đang mở; TNM003 chưa có bản ghi. */
const DAY_TABLE: AttendanceTableDto = {
  days: [{ date: DAY, holiday: false }],
  rows: [
    {
      personnelId: 'TNM001',
      label: 'TNM001 - Nguyễn Văn A (Ocean)',
      fullName: 'Nguyễn Văn A',
      shortName: 'AnNV',
      days: [
        {
          date: DAY,
          outOfScope: false,
          employed: true,
          punches: {
            inMorning: punch('2026-12-07T01:05:00.000Z'),
            outMorning: punch('2026-12-07T05:00:00.000Z', { proxyPunch: true }),
            inAfternoon: punch('2026-12-07T06:31:00.000Z', { hasPunchNote: true }),
            outAfternoon: NONE,
          },
          shiftStatus: { Sáng: 'Muộn', Chiều: null },
        },
      ],
    },
    {
      personnelId: 'TNM003',
      label: 'TNM003 - Lê Văn C (Sky)',
      fullName: 'Lê Văn C',
      shortName: null,
      days: [
        {
          date: DAY,
          outOfScope: false,
          employed: true,
          punches: { inMorning: NONE, outMorning: NONE, inAfternoon: NONE, outAfternoon: NONE },
          shiftStatus: { Sáng: 'Nghỉ phép (P)', Chiều: 'Vắng (Ro)' },
        },
      ],
    },
  ],
};
const EMPTY: AttendanceTableDto = { days: [{ date: DAY, holiday: false }], rows: [] };
const range = (date: string) => `GET /api/attendance-detail?from=${date}&to=${date}`;

const MON = '2026-12-07';
const FRI = '2026-12-11';
const WEEK_RANGE = `GET /api/attendance-detail?from=${MON}&to=${FRI}`;
const WEEK_DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
const EMPTY_WEEK: AttendanceTableDto = { days: WEEK_DAYS.map((date) => ({ date, holiday: false })), rows: [] };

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

test('bảng ngày: mỗi người một dòng với 4 mốc, trạng thái hai ca và dấu chấm hộ, ghi chú mốc; ca đang mở để trống', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(DAY_TABLE) });
  renderAt(PATH);
  expect(await screen.findByRole('button', { name: 'Date' })).toHaveTextContent('07/12/2026');

  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
    'Person',
    'Morning In',
    'Morning Out',
    'Afternoon In',
    'Afternoon Out',
    'Morning',
    'Afternoon',
  ]);
  const [a, c] = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell'));
  expect(within(a![0]!).getByRole('button', { name: 'TNM001 - Nguyễn Văn A (Ocean)' })).toBeInTheDocument();
  // Màn hình hẹp: mã nhân viên rồi Tên ngắn (không có thì họ tên).
  expect(within(a![0]!).getByText('AnNV')).toBeInTheDocument();
  expect(within(c![0]!).getByText('Lê Văn C')).toBeInTheDocument();
  expect(a!.slice(1, 5).map((x) => x.textContent)).toEqual(['08:05', '12:00', '13:31', '']);
  expect(within(a![2]!).getByRole('img', { name: 'Proxy punch' })).toBeInTheDocument();
  expect(within(a![3]!).getByRole('img', { name: 'Has punch note' })).toBeInTheDocument();
  expect(within(a![1]!).queryByRole('img')).not.toBeInTheDocument();
  expect(within(a![5]!).getByText('Late')).toBeInTheDocument();
  expect(a![6]!.textContent).toBe('');
  expect(c!.slice(1, 5).map((x) => x.textContent)).toEqual(['', '', '', '']);
  expect(within(c![5]!).getByText('P')).toBeInTheDocument();
  expect(within(c![6]!).getByText('Ro')).toBeInTheDocument();
});

test('bấm một dòng mở panel 4 mốc và ghi person lên URL; đóng panel thì bỏ person, giữ ngày', async () => {
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(DAY_TABLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  fireEvent.click(await screen.findByRole('button', { name: 'TNM001 - Nguyễn Văn A (Ocean)' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${DAY}&person=TNM001`));
  const panel = await screen.findByRole('dialog', { name: 'TNM001 - Nguyễn Văn A (Ocean)' });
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
  const panel = await screen.findByRole('dialog', { name: 'TNM003 - Lê Văn C (Sky)' });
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
  fireEvent.click(screen.getByRole('button', { name: 'Date' }));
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
  fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-08`));
  fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
  fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-06`));
});

test('‹ và › ở Week lùi, tiến 7 ngày, giữ view', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [WEEK_RANGE]: () => json(EMPTY_WEEK),
    [`GET /api/attendance-detail?from=2026-12-14&to=2026-12-18`]: () => json(EMPTY_WEEK),
  });
  const router = renderAt(`${PATH}?date=2026-12-09&view=week`);
  await screen.findByText('No one to show this week');
  fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-16&view=week`));
  expect(await screen.findByText('Week 14/12 – 18/12/2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
});

test('Today đưa date về hôm nay, giữ view', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
  mockApi({
    'GET /api/me': () => json(adminMe),
    [`GET /api/attendance-detail?from=2026-11-30&to=2026-12-04`]: () => json(EMPTY_WEEK),
    [WEEK_RANGE]: () => json(EMPTY_WEEK),
  });
  const router = renderAt(`${PATH}?date=2026-12-01&view=week`);
  fireEvent.click(await screen.findByRole('button', { name: 'Today' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
});

test('khoảng đang xem có hôm nay: tín hiệu attendance (người khác chấm công) tải lại bảng ngầm', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  let loads = 0;
  // Lần tải lại: TNM003 không còn trong bảng.
  const mock = mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(loads++ === 0 ? DAY_TABLE : { ...DAY_TABLE, rows: DAY_TABLE.rows.slice(0, 1) }) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByRole('button', { name: 'TNM003 - Lê Văn C (Sky)' })).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('attendance');
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'TNM003 - Lê Văn C (Sky)' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'TNM001 - Nguyễn Văn A (Ocean)' })).toBeInTheDocument();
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
  const headMe: MeDto = {
    upn: 'head@x.vn',
    isOwner: false,
    employee: { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', role: 'Head', unit: 'Ocean' },
  };
  mockApi({ 'GET /api/me': () => json(headMe), [range(DAY)]: () => json(EMPTY) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Access denied' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' })).toBeInTheDocument();
});

test('Member mở thẳng URL: trang Forbidden', async () => {
  const text = 'You do not have permission to view attendance details.';
  mockApi({
    'GET /api/me': () => json(memberMe),
    [range(DAY)]: () => json({ error: text }, 403),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json({ error: text }, 403),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText(text)).toBeInTheDocument();
});

test('nút Day / Week ghi view lên URL, giữ date; Week tải Thứ 2 đến Thứ 6 của tuần chứa date', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [range('2026-12-09')]: () => json(EMPTY), [WEEK_RANGE]: () => json(EMPTY_WEEK) });
  const router = renderAt(`${PATH}?date=2026-12-09`);
  const day = await screen.findByRole('tab', { name: 'Day' });
  expect(day).toHaveAttribute('aria-selected', 'true');

  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Week' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=week`));
  expect(await screen.findByText('Week 07/12 – 11/12/2026')).toBeInTheDocument();
  expect(await screen.findByText('No one to show this week')).toBeInTheDocument();

  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Day' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-09&view=day`));
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
});

const blankDay = (date: string) => ({
  date,
  outOfScope: false as const,
  employed: true,
  punches: { inMorning: NONE, outMorning: NONE, inAfternoon: NONE, outAfternoon: NONE },
  shiftStatus: { Sáng: null, Chiều: null },
});

/**
 * Tuần 07–11/12, Thứ 4 là Ngày lễ. TNM001: Thứ 2 có đủ 4 mốc (In sáng Muộn, Out sáng chấm hộ, In chiều có ghi chú mốc),
 * Thứ 3 nghỉ P sáng và Ro chiều, Thứ 4 chưa có bản ghi, Thứ 5 thuộc Unit khác, Thứ 6 chưa tới.
 */
const WEEK: AttendanceTableDto = {
  days: WEEK_DAYS.map((date) => ({ date, holiday: date === '2026-12-09' })),
  rows: [
    {
      personnelId: 'TNM001',
      label: 'TNM001 - Nguyễn Văn A (Ocean)',
      fullName: 'Nguyễn Văn A',
      shortName: 'AnNV',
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
          shiftStatus: { Sáng: 'Muộn', Chiều: 'Đúng giờ' },
        },
        { ...blankDay('2026-12-08'), shiftStatus: { Sáng: 'Nghỉ phép (P)', Chiều: 'Vắng (Ro)' } },
        blankDay('2026-12-09'),
        { date: '2026-12-10', outOfScope: true },
        blankDay('2026-12-11'),
      ],
    },
  ],
};

/** Các ô của dòng đầu trong bảng tuần: ô tên rồi Thứ 2 đến Thứ 6. */
const weekCells = async () => within((await screen.findAllByRole('row'))[1]!).getAllByRole('cell');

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

  const [name, mon, tue, wed, , fri] = await weekCells();
  expect(name).toHaveTextContent('AnNV');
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

test('bảng tuần: ô Ngày lễ không có bản ghi của người chưa vào làm hoặc đã nghỉ việc thì trống, không hiện L', async () => {
  const [row] = WEEK.rows;
  const notEmployed = { ...WEEK, rows: [{ ...row!, days: row!.days.map((d) => (d.date === '2026-12-09' ? { ...blankDay(d.date), employed: false } : d)) }] };
  mockApi({ 'GET /api/me': () => json(adminMe), [WEEK_RANGE]: () => json(notEmployed) });
  renderAt(`${PATH}?date=2026-12-09&view=week`);
  const wed = (await weekCells())[3]!;
  expect(within(wed).queryByText('L')).not.toBeInTheDocument();
  expect(wed).toHaveTextContent(/^$/);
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
  const thu = (await weekCells())[4]!;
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
  const name = 'TNM001 - Nguyễn Văn A (Ocean), Monday, 07/12/2026';
  fireEvent.click(await screen.findByRole('button', { name }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${MON}&view=week&person=TNM001`));
  const panel = await screen.findByRole('dialog', { name: 'TNM001 - Nguyễn Văn A (Ocean)' });
  expect(within(panel).getByText('Monday, 07/12/2026')).toBeInTheDocument();
  expect(await within(panel).findByRole('region', { name: 'Morning In' })).toBeInTheDocument();
  expect(callsTo(mock, WEEK_RANGE)).toHaveLength(1);

  fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${MON}&view=week`));
  expect(screen.getByRole('table')).toBeInTheDocument();
});
