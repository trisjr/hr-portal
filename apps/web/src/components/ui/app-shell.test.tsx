import type { MeDto } from '@hr-portal/contract';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '@/session';
import { meDto, ownerMe } from '@/testing/me';
import { AppShell } from './app-shell';

afterEach(() => vi.unstubAllGlobals());

const NONE: MeDto['can'] = { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false, seeMyMonth: false };
const ALL: MeDto['can'] = { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true, seeMyMonth: true };

/** Người xem có hồ sơ nhân viên, mô tả bằng quyền server gửi; vai trong hồ sơ không ảnh hưởng nav. */
const viewer = (can: Partial<MeDto['can']> = {}): MeDto => meDto('Member', { can: { ...NONE, ...can } });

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

test('không có quyền nào: chỉ Today, Logwork và Settings khi có hồ sơ', async () => {
  expect(await renderShell(viewer())).toEqual(['Today', 'Logwork', 'Settings']);
});

test('không có quyền nào và không có hồ sơ: chỉ Today và Settings', async () => {
  expect(await renderShell({ ...viewer(), employee: null })).toEqual(['Today', 'Settings']);
});

test('adminRights mở Approvals, Proxy punch, Export timesheet và Logwork projects', async () => {
  expect(await renderShell(viewer({ adminRights: true }))).toEqual(['Today', 'Logwork', 'Settings', 'Approvals', 'Proxy punch', 'Export timesheet', 'Logwork projects']);
});

test('manageHrData mở Employees, Units và Holidays', async () => {
  expect(await renderShell(viewer({ manageHrData: true }))).toEqual(['Today', 'Logwork', 'Settings', 'Employees', 'Units', 'Holidays']);
});

test('seeReports mở Overview và Reports', async () => {
  expect(await renderShell(viewer({ seeReports: true }))).toEqual(['Today', 'Logwork', 'Settings', 'Overview', 'Reports']);
});

test('seeAttendanceDetail mở Attendance detail', async () => {
  expect(await renderShell(viewer({ seeAttendanceDetail: true }))).toEqual(['Today', 'Logwork', 'Settings', 'Attendance detail']);
});

test('seeMyMonth mở My month ngay sau Logwork, trỏ tới /cong-cua-toi', async () => {
  expect(await renderShell(viewer({ seeMyMonth: true }), '/cong-cua-toi?month=2026-11')).toEqual(['Today', 'Logwork', 'My month', 'Settings']);
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'My month' });
  expect(link).toHaveAttribute('href', '/cong-cua-toi');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('My month')).toBeInTheDocument();
});

test('đủ mọi quyền: mười bốn mục theo thứ tự nhóm', async () => {
  expect(await renderShell(viewer(ALL))).toEqual(['Today', 'Logwork', 'My month', 'Settings', 'Overview', 'Approvals', 'Attendance detail', 'Proxy punch', 'Export timesheet', 'Employees', 'Units', 'Holidays', 'Logwork projects', 'Reports']);
});

test('Attendance detail trỏ tới /chi-tiet-cham-cong, breadcrumb Attendance detail', async () => {
  await renderShell(viewer(ALL), '/chi-tiet-cham-cong?date=2026-12-07');
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Attendance detail' });
  expect(link).toHaveAttribute('href', '/chi-tiet-cham-cong');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Attendance detail')).toBeInTheDocument();
});

test('owner không có employee vẫn thấy Employees và Reports, hiện UPN thay tên', async () => {
  const names = await renderShell(ownerMe);
  expect(names).toEqual(['Today', 'Settings', 'Overview', 'Employees', 'Units', 'Holidays', 'Reports']);
  expect(screen.getByText('owner@x.vn')).toBeInTheDocument();
});

test('Overview nằm trong nhóm Management, trước Approvals, và trỏ tới /tong-quan', async () => {
  await renderShell(viewer(ALL));
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/tong-quan');
  const management = within(nav).getByText('Management').closest('[data-sidebar="group"]') as HTMLElement;
  expect(within(management).getAllByRole('link').map((a) => a.textContent)).toEqual(['Overview', 'Approvals', 'Attendance detail']);
});

test('Logwork trỏ tới /logwork, đang chọn ở mọi tháng, breadcrumb Logwork', async () => {
  await renderShell(viewer(), '/logwork/2026-12');
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Logwork' });
  expect(link).toHaveAttribute('href', '/logwork');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Logwork')).toBeInTheDocument();
});

test('Settings là mục cuối của nhóm Personal', async () => {
  await renderShell(viewer(ALL));
  const personal = screen.getByText('Personal').closest('[data-sidebar="group"]') as HTMLElement;
  expect(within(personal).getAllByRole('link').map((a) => a.textContent)).toEqual(['Today', 'Logwork', 'My month', 'Settings']);
});

test('mục của trang đang mở có aria-current, hiển thị breadcrumb', async () => {
  await renderShell(viewer(ALL), '/admin/cham-ho');
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).getByRole('link', { name: 'Proxy punch' })).toHaveAttribute('aria-current', 'page');
  expect(within(nav).getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current');
  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });
  expect(within(breadcrumb).getByText('HR Admin')).toBeInTheDocument();
  expect(within(breadcrumb).getByText('Proxy punch')).toBeInTheDocument();
});

test('menu tài khoản: bấm Sign out thì gửi form POST /auth/logout', async () => {
  await renderShell(viewer());
  fireEvent.keyDown(screen.getByRole('button', { name: 'Account and appearance' }), { key: 'Enter' });
  const signOut = await screen.findByRole('menuitem', { name: 'Sign out' });
  const form = signOut.closest('form') as HTMLFormElement;
  expect(form).toHaveAttribute('action', '/auth/logout');
  expect(form).toHaveAttribute('method', 'post');
  // Menu đóng trước khi gửi thì form bị gỡ khỏi trang và trình duyệt hủy lượt gửi.
  const submit = vi.fn((event: Event) => event.preventDefault());
  form.addEventListener('submit', submit);
  fireEvent.click(signOut);
  expect(submit).toHaveBeenCalledOnce();
  expect(form).toBeInTheDocument();
});
