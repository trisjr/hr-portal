import type { MeDto } from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, ceoMe, headMe, meDto, memberMe, ownerMe } from '@/testing/me';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** Không hồ sơ nhân viên, không quyền nào. */
const unknownMe = meDto('Member', { employee: null });

/** Mở trang thật tại `/cai-dat`. Chỉ khai báo `/api/me`: trang gọi thêm đường dẫn nào là lỗi. */
async function openSettings(me: MeDto) {
  const mock = mockApi({ 'GET /api/me': () => json(me) });
  renderRoute('/cai-dat');
  await screen.findByRole('heading', { level: 1, name: 'Settings' });
  return mock;
}

const primaryNav = () => screen.getByRole('navigation', { name: 'Primary navigation' });

test.each([
  ['Member', memberMe],
  ['owner không có hồ sơ', ownerMe],
  ['người không hồ sơ, không quyền', unknownMe],
])('%s mở được trang: breadcrumb, mục đang chọn và tiêu đề tab đều là Settings', async (_, me) => {
  await openSettings(me);
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Settings')).toBeInTheDocument();
  expect(within(primaryNav()).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  expect(document.title).toBe('Settings - HR');
});

describe('Giao diện', () => {
  const openAccountMenu = async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Account and appearance' }), { key: 'Enter' });
    return screen.findByRole('menu');
  };
  const scheme = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;

  test('chưa chọn gì thì là System; đổi ở Settings thì áp dụng ngay và menu tài khoản theo cùng', async () => {
    await openSettings(unknownMe);
    const appearance = within(screen.getByRole('region', { name: 'Appearance' }));
    expect(appearance.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['System (Light)', 'Light', 'Dark']);
    expect(appearance.getByRole('radio', { name: 'System (Light)' })).toBeChecked();

    fireEvent.click(appearance.getByRole('radio', { name: 'Dark' }));
    expect(appearance.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(scheme()).toBe('dark');
    expect(within(await openAccountMenu()).getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
  });

  test('đổi ở menu tài khoản thì Settings theo cùng', async () => {
    await openSettings(memberMe);
    fireEvent.click(within(await openAccountMenu()).getByRole('menuitemradio', { name: 'Light' }));
    expect(await screen.findByRole('radio', { name: 'Light' })).toBeChecked();
    expect(scheme()).toBe('light');
  });
});

describe('Kết nối hệ thống (Company)', () => {
  const ON = { clickUpArchiveEnabled: true, logworkMcpEnabled: true, timesheetSyncEnabled: true };
  const OFF = { clickUpArchiveEnabled: false, logworkMcpEnabled: false, timesheetSyncEnabled: false };
  const company = () => within(screen.getByRole('region', { name: 'Company' }));
  /** Tên và trạng thái của từng kết nối, theo thứ tự trên trang. */
  const states = () =>
    company()
      .getAllByRole('listitem')
      .map((li) => [within(li).getByRole('heading').textContent, within(li).getByText(/^(On|Off)$/).textContent]);
  const links = () => company().queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

  const UNITS = ['Units', '/admin/don-vi'];
  const EXPORT = ['Export timesheet', '/admin/xuat-cong'];

  test.each([
    ['Admin', adminMe, [UNITS, EXPORT]],
    ['CEO', ceoMe, [UNITS, EXPORT]],
    ['owner', ownerMe, [UNITS]],
  ])('%s thấy cả ba kết nối đang bật và link tới trang mình vào được', async (_, me, expected) => {
    const mock = await openSettings({ ...me, ...ON });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(states()).toEqual([
      ['ClickUp archive', 'On'],
      ['AI agents (MCP)', 'On'],
      ['SharePoint timesheet', 'On'],
    ]);
    expect(links()).toEqual(expected);
  });

  test.each([
    ['Admin', adminMe],
    ['CEO', ceoMe],
    ['owner', ownerMe],
  ])('%s: cả ba đang tắt thì vẫn liệt kê đủ là Off, không có link', async (_, me) => {
    await openSettings({ ...me, ...OFF });
    expect(states()).toEqual([
      ['ClickUp archive', 'Off'],
      ['AI agents (MCP)', 'Off'],
      ['SharePoint timesheet', 'Off'],
    ]);
    expect(links()).toEqual([]);
  });

  test('mỗi kết nối theo đúng cờ của nó', async () => {
    await openSettings({ ...adminMe, ...OFF, timesheetSyncEnabled: true });
    expect(states().map(([, state]) => state)).toEqual(['Off', 'Off', 'On']);
    expect(links()).toEqual([EXPORT]);
  });

  test('nói chỉ người vận hành hệ thống bật tắt được, và không có công tắc', async () => {
    await openSettings({ ...adminMe, ...ON });
    expect(company().getByText(/Only the system operator can turn these on or off/)).toBeInTheDocument();
    expect(company().queryByRole('switch')).not.toBeInTheDocument();
    expect(company().queryByRole('button')).not.toBeInTheDocument();
  });

  test.each([
    ['Member', memberMe],
    ['Head', headMe],
    ['người không hồ sơ, không quyền', unknownMe],
  ])('%s chỉ có Appearance, không có Company, và trang không gọi API nào khác', async (_, me) => {
    const mock = await openSettings({ ...me, ...ON });
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Appearance']);
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe('Điện thoại', () => {
  /** Màn 390px: chỉ các query `max-width` từ 390 trở lên là khớp. */
  const phone = () =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0) >= 390,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

  test.each([
    ['Member', memberMe, ['Today', 'Logwork']],
    ['Head', headMe, ['Today', 'Logwork', 'Overview', 'Attendance', 'Reports']],
    ['Admin', adminMe, ['Today', 'Logwork', 'Overview', 'Approvals', 'More']],
    ['CEO', ceoMe, ['Today', 'Logwork', 'Overview', 'Approvals', 'More']],
    ['owner', ownerMe, ['Today', 'Overview', 'Employees', 'Units', 'More']],
  ])('thanh dưới của %s giữ nguyên, không có Settings', async (_, me, items) => {
    phone();
    await openSettings(me);
    expect(within(primaryNav()).getAllByRole('listitem').map((li) => li.textContent)).toEqual(items);
  });

  test('mở Settings từ nút menu ở góc trên bên trái', async () => {
    phone();
    mockApi({ 'GET /api/me': () => json(unknownMe), 'GET /api/today': () => json({ error: 'x' }, 500) });
    renderRoute('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Toggle navigation sidebar' }));
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'Navigation menu' })).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });
});
