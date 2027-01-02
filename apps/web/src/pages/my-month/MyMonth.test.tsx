// Trang My month (#377): route, quyền, chuyển tháng, tháng đã chốt và tải lại. Mỗi khối có file test riêng.
import type { MyMonthDto } from '@hr-portal/contract';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
import { callsTo, json, liveEvents, mockApi, renderRoute } from '@/test-utils';
import { ceoMe, headMe, memberMe, ownerMe } from '@/testing/me';
import { dayDto, myMonthDto } from './testing';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Tháng `month` với một ngày công giữa tháng. */
const monthOf = (month: string, over: Partial<MyMonthDto> = {}) => myMonthDto({ month, days: [dayDto(`${month}-16`)], ...over });

const setup = (handlers: Parameters<typeof mockApi>[0]) => mockApi({ 'GET /api/me': () => json(memberMe), ...handlers });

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
const main = () => within(screen.getByRole('main'));

test('/cong-cua-toi mở tháng này theo giờ VN', async () => {
  // 23:30 UTC ngày 31/12 đã là 01/01 giờ VN.
  vi.setSystemTime(new Date('2026-12-31T23:30:00.000Z'));
  setup({ 'GET /api/my-month/2027-01': () => json(monthOf('2027-01')) });
  renderAt('/cong-cua-toi');
  expect(await screen.findByText('Sat 16/01')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'My month' })).toBeInTheDocument();
  expect(main().getByText('January 2027')).toBeInTheDocument();
});

test('CEO không phải chấm công và owner không có hồ sơ: không có mục trong menu, mở thẳng URL là Access denied', async () => {
  for (const me of [ceoMe, ownerMe]) {
    const mock = setup({ 'GET /api/me': () => json(me) });
    const { unmount } = renderRoute('/cong-cua-toi');
    expect(await screen.findByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).queryByRole('link', { name: 'My month' })).not.toBeInTheDocument();
    expect(mock.mock.calls).toHaveLength(callsTo(mock, 'GET /api/me').length);
    unmount();
  }
});

test('server vẫn trả 403 dù /api/me có seeMyMonth: trang 403 với câu server trả', async () => {
  setup({ 'GET /api/me': () => json(headMe), 'GET /api/my-month/2026-12': () => json({ error: 'My month is only for people who must punch in and out.' }, 403) });
  renderAt('/cong-cua-toi');
  expect(await screen.findByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText('My month is only for people who must punch in and out.')).toBeInTheDocument();
});

test('lùi từng tháng tới tháng đầu tiên rồi thôi; tháng nằm trên URL nên Back giữ tháng', async () => {
  setup({
    'GET /api/my-month/2026-12': () => json(monthOf('2026-12')),
    'GET /api/my-month/2026-11': () => json(monthOf('2026-11')),
    'GET /api/my-month/2026-10': () => json(monthOf('2026-10')),
  });
  const router = renderAt('/cong-cua-toi');
  await screen.findByText('Wed 16/12');
  fireEvent.click(main().getByRole('link', { name: 'Previous month' }));
  expect(await screen.findByText('Mon 16/11')).toBeInTheDocument();
  expect(screen.queryByText('Wed 16/12')).not.toBeInTheDocument();
  expect(urlOf(router)).toBe('/cong-cua-toi?month=2026-11');

  fireEvent.click(main().getByRole('link', { name: 'Previous month' }));
  expect(await screen.findByText('Fri 16/10')).toBeInTheDocument();
  expect(main().queryByRole('link', { name: 'Previous month' })).not.toBeInTheDocument();
  expect(main().getByRole('button', { name: 'Previous month' })).toBeDisabled();

  await act(() => router.navigate(-1));
  expect(await screen.findByText('Mon 16/11')).toBeInTheDocument();
});

test('không tiến quá tháng này; tháng cũ có link về tháng này', async () => {
  setup({
    'GET /api/my-month/2026-12': () => json(monthOf('2026-12')),
    'GET /api/my-month/2026-11': () => json(monthOf('2026-11')),
  });
  const router = renderAt('/cong-cua-toi?month=2026-11');
  await screen.findByText('Mon 16/11');
  expect(main().getByRole('link', { name: 'This month' })).toHaveAttribute('href', '/cong-cua-toi');
  fireEvent.click(main().getByRole('link', { name: 'Next month' }));
  expect(await screen.findByText('Wed 16/12')).toBeInTheDocument();
  expect(urlOf(router)).toBe('/cong-cua-toi?month=2026-12');
  expect(main().queryByRole('link', { name: 'Next month' })).not.toBeInTheDocument();
  expect(main().getByRole('button', { name: 'Next month' })).toBeDisabled();
  expect(main().queryByRole('link', { name: 'This month' })).not.toBeInTheDocument();
});

test.each(['2026-13', '2026-1', 'abc', '0000-05', '9999-12'])('tháng sai dạng %s: trang Not found, không gọi API', async (month) => {
  const mock = setup({});
  renderAt(`/cong-cua-toi?month=${month}`);
  expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
  expect(mock.mock.calls).toHaveLength(callsTo(mock, 'GET /api/me').length);
});

test('tháng đã chốt ghi giờ chốt và bảng công của HR là bản cuối; tháng chưa chốt thì không', async () => {
  const closed = { closed: true, closesAt: '2026-12-01T03:30:00.000Z' };
  setup({
    'GET /api/my-month/2026-11': () => json(monthOf('2026-11', closed)),
    'GET /api/my-month/2026-12': () => json(monthOf('2026-12')),
  });
  renderAt('/cong-cua-toi?month=2026-11');
  expect(await screen.findByText("November 2026 closed on 01/12/2026 10:30. HR's timesheet is the final version.")).toBeInTheDocument();
  fireEvent.click(main().getByRole('link', { name: 'Next month' }));
  await screen.findByText('Wed 16/12');
  expect(screen.queryByText(/final version/)).not.toBeInTheDocument();
});

test('tháng đã chốt mà không có ngày nào vẫn ghi giờ chốt; tháng trước tháng đầu tiên xem được thì không', async () => {
  const empty = { closed: true, closesAt: '2026-11-01T03:30:00.000Z', issues: undefined, days: [] };
  setup({
    'GET /api/my-month/2026-10': () => json(monthOf('2026-10', empty)),
    'GET /api/my-month/2026-09': () => json(monthOf('2026-09', { ...empty, closesAt: '2026-10-01T03:30:00.000Z', summary: null })),
  });
  const router = renderAt('/cong-cua-toi?month=2026-10');
  expect(await screen.findByText("October 2026 closed on 01/11/2026 10:30. HR's timesheet is the final version.")).toBeInTheDocument();
  await act(() => router.navigate('/cong-cua-toi?month=2026-09'));
  await screen.findByText('No attendance in September 2026');
  expect(screen.queryByText(/final version/)).not.toBeInTheDocument();
});

test('tín hiệu today, tab hiện lại và có mạng lại: tải lại ngầm', async () => {
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map((d) => myMonthDto({ days: [dayDto(d)] }));
  let calls = 0;
  setup({ 'GET /api/my-month/2026-12': () => json(days[calls++]) });
  renderAt('/cong-cua-toi');
  expect(await screen.findByText('Mon 07/12')).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('today');
  });
  expect(await screen.findByText('Tue 08/12')).toBeInTheDocument();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByText('Wed 09/12')).toBeInTheDocument();
  window.dispatchEvent(new Event('online'));
  expect(await screen.findByText('Thu 10/12')).toBeInTheDocument();
});

test('đang tải có trạng thái tải; lỗi thì có Retry và tải lại được', async () => {
  let respond: (res: Response) => void = () => undefined;
  setup({ 'GET /api/my-month/2026-12': () => new Promise<Response>((resolve) => (respond = resolve)) });
  renderAt('/cong-cua-toi');
  expect(within(await screen.findByRole('main')).getByRole('status')).toHaveTextContent('Loading');
  act(() => respond(json({ error: 'Server is down.' }, 500)));
  expect(await main().findByRole('alert')).toHaveTextContent('Server is down.');
  fireEvent.click(main().getByRole('button', { name: 'Retry' }));
  expect(main().getByRole('status')).toHaveTextContent('Loading');
  act(() => respond(json(monthOf('2026-12'))));
  expect(await screen.findByText('Wed 16/12')).toBeInTheDocument();
});
