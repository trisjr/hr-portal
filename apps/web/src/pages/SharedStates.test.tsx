import type { MeDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

afterEach(() => vi.unstubAllGlobals());

const adminMe: MeDto = {
  upn: 'ad@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};

const ALL: MeDto['can'] = { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true };

function expectNotFound() {
  expect(screen.getByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
  const main = within(screen.getByRole('main'));
  expect(main.getByText('Page not found.')).toBeInTheDocument();
  expect(main.getByRole('link', { name: 'Back to Today' })).toHaveAttribute('href', '/');
}

function expectForbidden(message: string) {
  expect(screen.getByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  const main = within(screen.getByRole('main'));
  expect(main.getByText(message)).toBeInTheDocument();
  expect(main.getByRole('link', { name: 'Back to Today' })).toHaveAttribute('href', '/');
  // 403 không có Retry: thử lại không đổi quyền
  expect(main.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
}

test.each(['/khong-co', '/duyet/a/b', '/bao-cao/thang/2026-11-30', '/admin/khong-co'])('đường dẫn lạ %s vào NotFound dùng chung', async (path) => {
  mockApi({ 'GET /api/me': () => json(memberMe) });
  renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Not found' });
  expectNotFound();
});

test('NotFound vẫn nằm trong khung: có điều hướng và tên người xem', async () => {
  mockApi({ 'GET /api/me': () => json(memberMe) });
  renderRoute('/khong-co');
  await screen.findByRole('heading', { level: 1, name: 'Not found' });
  expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
  expect(screen.getByText('Nguyễn Văn A')).toBeInTheDocument();
});

test('404 của API ở Duyệt, Báo cáo dùng cùng một NotFound', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/approvals/R9': () => json({ error: 'Not found.' }, 404),
  });
  renderRoute('/duyet/R9');
  await screen.findByRole('heading', { level: 1, name: 'Not found' });
  expectNotFound();
});

test('403 của trang admin và của báo cáo dùng cùng một Forbidden', async () => {
  mockApi({ 'GET /api/me': () => json(memberMe) });
  const first = renderRoute('/admin/xuat-cong');
  await screen.findByRole('heading', { level: 1, name: 'Access denied' });
  expectForbidden('Only Admin and CEO can access this page.');
  first.unmount();

  mockApi({
    'GET /api/me': () => json(memberMe),
    'GET /api/admin/employees': () => json({ error: 'Only Admin and CEO can access this page.' }, 403),
  });
  const second = renderRoute('/admin/cham-ho');
  await screen.findByRole('heading', { level: 1, name: 'Access denied' });
  expectForbidden('Only Admin and CEO can access this page.');
  second.unmount();

  mockApi({
    'GET /api/me': () => json(memberMe),
    'GET /api/reports/ngay/2026-11-30': () => json({ error: 'You do not have permission to view this report.' }, 403),
  });
  renderRoute('/bao-cao/ngay/2026-11-30');
  await screen.findByRole('heading', { level: 1, name: 'Access denied' });
  expectForbidden('You do not have permission to view this report.');
});

test.each([
  ['/duyet', 'adminRights', 'Only Admin and CEO can access this page.'],
  ['/admin/cham-ho', 'adminRights', 'Only Admin and CEO can access this page.'],
  ['/admin/xuat-cong', 'adminRights', 'Only Admin and CEO can access this page.'],
  ['/admin/hang-muc-logwork', 'adminRights', 'Only Admin and CEO can access this page.'],
  ['/admin/nhan-vien', 'manageHrData', 'Only owner, Admin and CEO can access this page.'],
  ['/admin/don-vi', 'manageHrData', 'Only owner, Admin and CEO can access this page.'],
  ['/admin/ngay-le', 'manageHrData', 'Only owner, Admin and CEO can access this page.'],
  ['/tong-quan', 'seeReports', 'You do not have permission to view the overview.'],
  ['/bao-cao/ngay/2026-11-30', 'seeReports', 'You do not have permission to view this report.'],
  ['/chi-tiet-cham-cong?date=2026-12-07', 'seeAttendanceDetail', 'You do not have permission to view attendance details.'],
] satisfies [string, keyof MeDto['can'], string][])('%s thiếu quyền %s: Forbidden ngay, không gọi API của trang', async (path, flag, message) => {
  const mock = mockApi({ 'GET /api/me': () => json({ ...adminMe, can: { ...ALL, [flag]: false } }) });
  renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Access denied' });
  expectForbidden(message);
  expect(mock.mock.calls).toHaveLength(callsTo(mock, 'GET /api/me').length);
});
