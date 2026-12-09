import type { AttendanceDetailDto, AttendanceOverviewDto, AttendanceOverviewPunchDto, MeDto } from '@hr-portal/contract';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
import { callsTo, json, memberMe, mockApi } from '@/test-utils';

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

const NONE: AttendanceOverviewPunchDto = { time: null, proxyPunch: false, hasPunchNote: false };
const punch = (time: string, flags: Partial<AttendanceOverviewPunchDto> = {}) => ({ ...NONE, time, ...flags });

/** TNM001 có mốc (Out sáng chấm hộ, In chiều có ghi chú mốc), ca sáng Muộn, ca chiều đang mở; TNM003 chưa có bản ghi. */
const OVERVIEW: AttendanceOverviewDto = {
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
          punches: { inMorning: NONE, outMorning: NONE, inAfternoon: NONE, outAfternoon: NONE },
          shiftStatus: { Sáng: 'Nghỉ phép (P)', Chiều: 'Vắng (Ro)' },
        },
      ],
    },
  ],
};
const EMPTY: AttendanceOverviewDto = { days: [{ date: DAY, holiday: false }], rows: [] };
const range = (date: string) => `GET /api/attendance-detail?from=${date}&to=${date}`;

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
  mockApi({ 'GET /api/me': () => json(adminMe), [range(DAY)]: () => json(OVERVIEW) });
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
    [range(DAY)]: () => json(OVERVIEW),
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
    [range(DAY)]: () => json(OVERVIEW),
    [`GET /api/attendance-detail/${DAY}/TNM003`]: () => json({ error: 'Not found.' }, 404),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM003`);
  const panel = await screen.findByRole('dialog', { name: 'TNM003 - Lê Văn C (Sky)' });
  expect(await within(panel).findByText('No attendance record found')).toBeInTheDocument();
});

test('đổi ngày: tải bảng ngày mới và bỏ person', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(OVERVIEW),
    [range('2026-12-15')]: () => json({ ...EMPTY, days: [{ date: '2026-12-15', holiday: false }] }),
  });
  const router = renderAt(`${PATH}?date=${DAY}`);
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Date' }));
  fireEvent.click(screen.getByRole('button', { name: /December 15th, 2026/ }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-15`));
  expect(await screen.findByText('No one to show on this day')).toBeInTheDocument();
});

test('mốc tự bấm hiện IP và User-Agent; mốc chấm hộ không có thiết bị; mốc cũ ghi trước khi có Thiết bị bấm', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [range(DAY)]: () => json(OVERVIEW),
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
    [range(DAY)]: () => json(OVERVIEW),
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
    [range(DAY)]: () => json(OVERVIEW),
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
