import type { MeDto } from '@hr-portal/contract';
import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { routes } from './App';
import { todayVn } from './lib/format';
import { SessionProvider } from './session';
import { json, mockApi } from './test-utils';

afterEach(() => vi.unstubAllGlobals());

const headMe: MeDto = {
  upn: 'h@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'H1', fullName: 'Trần Thị Admin', role: 'Admin', unit: null },
};

/** SSR cũ đặt `<title>${title} - HR</title>` cho mỗi trang; SPA không tải lại trang nên phải tự đặt khi đổi route. */
test('document.title đổi theo trang khi điều hướng, đúng định dạng "<tiêu đề> - HR"', async () => {
  const today = todayVn();
  mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/approvals': () => json({ items: [] }),
    'GET /api/admin/employees': () => json({ error: 'Only Admin and CEO can access this page.' }, 403),
    [`GET /api/reports/ngay/${today}`]: () => json({ title: 'Daily Report — Today (Head)', sections: [] }),
    'GET /api/approvals/X1': () => json({ error: 'Not found.' }, 404),
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/duyet'] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );

  await screen.findByRole('heading', { level: 1, name: 'Approvals' });
  expect(document.title).toBe('Approvals - HR');

  await act(() => router.navigate('/khong-co'));
  await screen.findByRole('heading', { level: 1, name: 'Not found' });
  expect(document.title).toBe('Not found - HR');

  await act(() => router.navigate('/admin/cham-ho'));
  await screen.findByRole('heading', { level: 1, name: 'Access denied' });
  expect(document.title).toBe('Access denied - HR');

  await act(() => router.navigate(`/bao-cao/ngay/${today}`));
  await screen.findByRole('heading', { level: 1, name: 'Daily Report — Today (Head)' });
  expect(document.title).toBe('Daily Report — Today (Head) - HR');

  await act(() => router.navigate('/duyet/X1'));
  await screen.findByRole('heading', { level: 1, name: 'Not found' });
  expect(document.title).toBe('Not found - HR');
});

/** SSR dùng "Duyệt đơn" cho cả danh sách lẫn chi tiết đơn, dù h1 của FE là "Request details". */
test('trang chi tiết đơn giữ tiêu đề tab "Approvals - HR" như SSR', async () => {
  mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/approvals/X1': () => new Promise<Response>(() => {}),
  });
  render(
    <SessionProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/duyet/X1'] })} />
    </SessionProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Request details' });
  expect(document.title).toBe('Approvals - HR');
});
