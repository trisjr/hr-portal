import type { MeDto } from '@hr-portal/contract';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '@/session';
import { AppShell } from './app-shell';

afterEach(() => vi.unstubAllGlobals());

/** Quyền server gửi cho từng vai trong các test dưới (`/api/me`). */
const CAN: Record<'Member' | 'Head' | 'HeadNoUnit' | 'Admin' | 'CEO', MeDto['can']> = {
  Member: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false },
  Head: { adminRights: false, manageHrData: false, seeReports: true, seeAttendanceDetail: true },
  HeadNoUnit: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true },
  Admin: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  CEO: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
};

const employee = (role: 'Member' | 'Head' | 'Admin' | 'CEO', unit: string | null = 'Kỹ thuật'): MeDto => ({
  upn: 'a@x.vn',
  isOwner: false,
  can: CAN[role === 'Head' && unit === null ? 'HeadNoUnit' : role],
  employee: { personnelId: 'P1', fullName: 'Nguyễn Văn A', role, unit },
});

async function renderShell(me: MeDto, path = '/') {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(me), { status: 200 })));
  const router = createMemoryRouter([{ element: <AppShell />, children: [{ path: '*', element: <h1>Trang</h1> }] }], { initialEntries: [path] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
  return within(nav).getAllByRole('link').map((a) => a.textContent);
}

test('Member thấy Today và Logwork', async () => {
  expect(await renderShell(employee('Member'))).toEqual(['Today', 'Logwork']);
});

test('Head có Unit thấy Reports, không thấy Approvals hay trang Admin', async () => {
  expect(await renderShell(employee('Head'))).toEqual(['Today', 'Logwork', 'Overview', 'Attendance detail', 'Reports']);
});

test('Head không có Unit không có Reports (khớp quyền của API)', async () => {
  expect(await renderShell(employee('Head', null))).toEqual(['Today', 'Logwork', 'Attendance detail']);
});

test('Admin thấy đủ mười hai mục', async () => {
  expect(await renderShell(employee('Admin'))).toEqual(['Today', 'Logwork', 'Overview', 'Approvals', 'Attendance detail', 'Proxy punch', 'Export timesheet', 'Employees', 'Units', 'Holidays', 'Logwork categories', 'Reports']);
});

test('CEO không có Unit có đủ quyền Admin: thấy Approvals và mọi trang HR Admin, cùng Reports và Attendance detail', async () => {
  expect(await renderShell(employee('CEO', null))).toEqual(['Today', 'Logwork', 'Overview', 'Approvals', 'Attendance detail', 'Proxy punch', 'Export timesheet', 'Employees', 'Units', 'Holidays', 'Logwork categories', 'Reports']);
});

test('Attendance detail trỏ tới /chi-tiet-cham-cong, breadcrumb Attendance detail', async () => {
  await renderShell(employee('Admin'), '/chi-tiet-cham-cong?date=2026-12-07');
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' });
  expect(link).toHaveAttribute('href', '/chi-tiet-cham-cong');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Attendance detail')).toBeInTheDocument();
});

test('owner không có employee vẫn thấy Employees và Reports, hiện UPN thay tên', async () => {
  const names = await renderShell({ upn: 'owner@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null });
  expect(names).toEqual(['Today', 'Overview', 'Employees', 'Units', 'Holidays', 'Reports']);
  expect(screen.getByText('owner@x.vn')).toBeInTheDocument();
});

test('Overview nằm trong nhóm Management, trước Approvals, và trỏ tới /tong-quan', async () => {
  await renderShell(employee('Admin'));
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/tong-quan');
  const management = within(nav).getByText('Management').closest('[data-sidebar="group"]') as HTMLElement;
  expect(within(management).getAllByRole('link').map((a) => a.textContent)).toEqual(['Overview', 'Approvals', 'Attendance detail']);
});

test('Logwork trỏ tới /logwork, đang chọn ở mọi tháng, breadcrumb Logwork', async () => {
  await renderShell(employee('Member'), '/logwork/2026-12');
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Logwork' });
  expect(link).toHaveAttribute('href', '/logwork');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Logwork')).toBeInTheDocument();
});

test('mục của trang đang mở có aria-current, hiển thị breadcrumb và form Sign out POST /auth/logout', async () => {
  await renderShell(employee('Admin'), '/admin/cham-ho');
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).getByRole('link', { name: 'Proxy punch' })).toHaveAttribute('aria-current', 'page');
  expect(within(nav).getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current');
  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });
  expect(within(breadcrumb).getByText('HR Admin')).toBeInTheDocument();
  expect(within(breadcrumb).getByText('Proxy punch')).toBeInTheDocument();
  const form = screen.getByRole('button', { name: 'Sign out' }).closest('form');
  expect(form).toHaveAttribute('action', '/auth/logout');
  expect(form).toHaveAttribute('method', 'post');
});
