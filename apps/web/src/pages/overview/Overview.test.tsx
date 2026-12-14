// Trang Overview (#204): route, phần đầu trang, quyền và tải lại. Mỗi khối có file test riêng.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { callsTo, json, liveEvents, mockApi, renderRoute } from '@/test-utils';
import { FakeEventSource } from '@/test-event-source';
import { adminMe, ceoMe, headMe, ownerMe } from '@/testing/me';
import { overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(me: MeDto, ...pages: OverviewDto[]) {
  let calls = 0;
  return mockApi({
    'GET /api/me': () => json(me),
    'GET /api/overview': () => json(pages[Math.min(calls++, pages.length - 1)] ?? overviewDto()),
  });
}

test('/tong-quan là trang Overview, không chuyển sang báo cáo; header ghi ngày và giờ cập nhật', async () => {
  const mock = setup(adminMe, overviewDto());
  renderRoute('/tong-quan');
  // Tiêu đề có ngay khi còn đang tải: chờ dòng ngày và giờ cập nhật, chỉ có khi dữ liệu đã về.
  expect(await screen.findByText('Wednesday, 09/12/2026 · Updated 09:10')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  // Chỉ /api/me và /api/overview: không gọi báo cáo.
  expect(mock.mock.calls).toHaveLength(2);
  expect(callsTo(mock, 'GET /api/overview')).toHaveLength(1);
});

test('Head thấy phạm vi là Unit mình; Admin và CEO thấy toàn công ty', async () => {
  setup(headMe, overviewDto({ unit: 'Ocean' }));
  renderRoute('/tong-quan');
  expect(await screen.findByText('Unit Ocean')).toBeInTheDocument();

  for (const me of [adminMe, ceoMe]) {
    vi.unstubAllGlobals();
    setup(me, overviewDto());
    const { unmount } = renderRoute('/tong-quan');
    expect(await screen.findByText('Whole company')).toBeInTheDocument();
    unmount();
  }
});

test('server vẫn trả 403 dù /api/me có seeReports: trang 403 với câu server trả', async () => {
  mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/overview': () => json({ error: 'You do not have permission to view the overview.' }, 403),
  });
  renderRoute('/tong-quan');
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.getByText('You do not have permission to view the overview.')).toBeInTheDocument();
});

test('owner không có hồ sơ vào / thì tới thẳng Overview', async () => {
  const mock = setup(ownerMe, overviewDto());
  renderRoute('/');
  expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/overview')).toHaveLength(1);
});

test('tín hiệu attendance và approvals tải lại trang ngầm', async () => {
  const later = overviewDto({ generatedAt: '2026-12-09T02:25:00.000Z' });
  const latest = overviewDto({ generatedAt: '2026-12-09T02:40:00.000Z' });
  const mock = setup(adminMe, overviewDto(), later, latest);
  renderRoute('/tong-quan');
  expect(await screen.findByText(/Updated 09:10/)).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('attendance');
  });
  expect(await screen.findByText(/Updated 09:25/)).toBeInTheDocument();
  act(() => liveEvents().emit('approvals'));
  expect(await screen.findByText(/Updated 09:40/)).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/overview')).toHaveLength(3);
});

test('owner không có hồ sơ: không mở kết nối realtime, tab hiện lại thì tải lại', async () => {
  const mock = setup(ownerMe, overviewDto(), overviewDto({ generatedAt: '2026-12-09T02:25:00.000Z' }));
  renderRoute('/tong-quan');
  expect(await screen.findByText(/Updated 09:10/)).toBeInTheDocument();
  expect(FakeEventSource.instances).toHaveLength(0);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByText(/Updated 09:25/)).toBeInTheDocument();
  await waitFor(() => expect(callsTo(mock, 'GET /api/overview')).toHaveLength(2));
  expect(within(screen.getByRole('main')).queryByRole('link', { name: /See all/ })).not.toBeInTheDocument();
});
