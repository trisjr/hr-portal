import type { AttendanceDetailDto, AttendanceDetailPersonDto, MeDto } from '@hr-portal/contract';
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

const PEOPLE: AttendanceDetailPersonDto[] = [
  { personnelId: 'TNM001', label: 'TNM001 - Nguyễn Văn A (Ocean)' },
  { personnelId: 'TNM003', label: 'TNM003 - Lê Văn C (Sky)' },
];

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
const slot = (name: string) => screen.getByRole('region', { name });

test('chọn ngày trước (mặc định hôm nay), rồi chọn người: URL giữ lựa chọn; đổi ngày thì bỏ người', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T05:00:00.000Z'));
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    [`GET /api/attendance-detail/${DAY}`]: () => json(PEOPLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
    'GET /api/attendance-detail/2026-12-15': () => json([]),
  });
  const router = renderAt(PATH);
  expect(await screen.findByRole('button', { name: 'Date' })).toHaveTextContent('07/12/2026');

  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Person' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'TNM001 - Nguyễn Văn A (Ocean)' }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=${DAY}&person=TNM001`));
  expect(await screen.findByRole('region', { name: 'Morning In' })).toBeInTheDocument();
  expect(callsTo(mock, `GET /api/attendance-detail/${DAY}/TNM001`)).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Date' }));
  fireEvent.click(screen.getByRole('button', { name: /December 15th, 2026/ }));
  await waitFor(() => expect(urlOf(router)).toBe(`${PATH}?date=2026-12-15`));
  expect(await screen.findByText('No attendance records on this day')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Morning In' })).not.toBeInTheDocument();
});

test('mốc tự bấm hiện IP và User-Agent; mốc chấm hộ không có thiết bị; mốc cũ ghi trước khi có Thiết bị bấm', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    [`GET /api/attendance-detail/${DAY}`]: () => json(PEOPLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(DETAIL),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const self = await screen.findByRole('region', { name: 'Morning In' });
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
  // Chỉ xem: không có nút sửa nào trong nội dung trang ngoài bộ chọn.
  expect(within(screen.getByRole('main')).queryByRole('button', { name: /edit|save|delete/i })).not.toBeInTheDocument();
});

test('mốc tự bấm đã quá 3 tháng: ghi thiết bị bấm không còn lưu, vẫn giữ giờ và nguồn', async () => {
  const expired: AttendanceDetailDto = {
    ...DETAIL,
    slots: DETAIL.slots.map((s) => (s.slot === 'inMorning' ? { ...s, device: 'expired' } : s)),
  };
  mockApi({
    'GET /api/me': () => json(adminMe),
    [`GET /api/attendance-detail/${DAY}`]: () => json(PEOPLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(expired),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const self = await screen.findByRole('region', { name: 'Morning In' });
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
    [`GET /api/attendance-detail/${DAY}`]: () => json(PEOPLE),
    [`GET /api/attendance-detail/${DAY}/TNM001`]: () => json(withNotes),
  });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);

  const out = await screen.findByRole('region', { name: 'Morning Out' });
  expect(within(out).getByText('12:00')).toBeInTheDocument();
  expect(within(out).getByText('Đi khám bệnh')).toBeInTheDocument();
  expect(within(slot('Morning In')).queryByText('Note')).not.toBeInTheDocument();
  expect(within(slot('Morning In')).queryByText('Đi khám bệnh')).not.toBeInTheDocument();
});

test('ngày không có ai có bản ghi: trạng thái trống, không có bộ chọn người', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [`GET /api/attendance-detail/${DAY}`]: () => json([]) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No attendance records on this day')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Person' })).not.toBeInTheDocument();
});

test('Head thấy trang và trạng thái trống khi ngày không có ai thuộc Unit của họ', async () => {
  const headMe: MeDto = {
    upn: 'head@x.vn',
    isOwner: false,
    employee: { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', role: 'Head', unit: 'Ocean' },
  };
  mockApi({ 'GET /api/me': () => json(headMe), [`GET /api/attendance-detail/${DAY}`]: () => json([]) });
  renderAt(`${PATH}?date=${DAY}`);
  expect(await screen.findByText('No attendance records on this day')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Access denied' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' })).toBeInTheDocument();
});

test('Member mở thẳng URL: trang Forbidden', async () => {
  const text = 'You do not have permission to view attendance details.';
  mockApi({ 'GET /api/me': () => json(memberMe), [`GET /api/attendance-detail/${DAY}`]: () => json({ error: text }, 403) });
  renderAt(`${PATH}?date=${DAY}&person=TNM001`);
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText(text)).toBeInTheDocument();
});
