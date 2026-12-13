import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { routes } from './App';
import { todayVn } from './lib/format';
import { SessionProvider } from './session';
import { callsTo, json, mockApi, renderRoute } from './test-utils';

const me = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false },
  employee: { personnelId: 'P1', fullName: 'Nguyễn Văn A', role: 'Member', unit: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderAt(path: string) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(me), { status: 200 })));
  render(
    <SessionProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </SessionProvider>,
  );
}

test('khung hiển thị tên người xem và form Đăng xuất POST /auth/logout', async () => {
  renderAt('/duyet');
  expect(await screen.findByText('Nguyễn Văn A')).toBeInTheDocument();
  // Member vào trang chỉ Admin dùng: vẫn trong khung, nhận trang 403.
  expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Sign out' });
  expect(button.closest('form')).toHaveAttribute('action', '/auth/logout');
  expect(button.closest('form')).toHaveAttribute('method', 'post');
});

test('route lạ vào NotFound', async () => {
  renderAt('/khong-co');
  expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  expect(screen.getByText('Page not found.')).toBeInTheDocument();
});

test('/bao-cao redirect sang /bao-cao/ngay/<hôm nay>', async () => {
  const today = todayVn();
  const mock = mockApi({
    'GET /api/me': () => json(me),
    [`GET /api/reports/ngay/${today}`]: () => json({ title: 'Báo cáo hôm nay', sections: [] }),
  });
  renderRoute('/bao-cao');
  expect(await screen.findByRole('heading', { name: 'Báo cáo hôm nay' })).toBeInTheDocument();
  expect(callsTo(mock, `GET /api/reports/ngay/${today}`)).toHaveLength(1);
});

test('/tong-quan là trang Overview, không còn chuyển sang báo cáo ngày', async () => {
  const mock = mockApi({
    'GET /api/me': () => json({ ...me, can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true }, employee: { ...me.employee, role: 'Admin' } }),
    'GET /api/overview': () =>
      json({ date: '2027-01-01', generatedAt: '2026-12-31T20:00:00.000Z', unit: null, rightNow: { kind: 'nonWorking', reason: 'holiday', holidayName: null }, trend: { onTime: { value: null } }, repeatViolators: [] }),
  });
  renderRoute('/tong-quan');
  expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/overview')).toHaveLength(1);
});
