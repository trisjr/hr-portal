import type { LogworkProjectDto, MeDto } from '@hr-portal/contract';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, memberMe, ownerMe } from '@/testing/me';

afterEach(() => vi.unstubAllGlobals());

const PATH = '/admin/du-an-logwork';
const API = '/api/admin/logwork-projects';

const project = (
  id: string,
  name: string,
  active = true,
  code: string | null = null,
  description: string | null = null,
  chatId: string | null = null,
): LogworkProjectDto => ({
  id,
  name,
  active,
  code,
  description,
  chatId,
});

/** Danh sách sống trong mock: mỗi lần ghi thì GET sau trả bản mới. */
function setup(initial: LogworkProjectDto[], me: MeDto = adminMe, extra: Parameters<typeof mockApi>[0] = {}) {
  let list = initial;
  const set = (next: LogworkProjectDto[]) => (list = next);
  const mock = mockApi({ 'GET /api/me': () => json(me), [`GET ${API}`]: () => json(list), ...extra });
  return { mock, set, current: () => list };
}

const table = () => screen.findByRole('region', { name: 'Logwork projects' });
const rowOf = async (name: string) => within(await table()).getByRole('row', { name: new RegExp(`^${name}\\b`) });

test('hiện dự án theo thứ tự với trạng thái', async () => {
  setup([project('1', 'HR Portal'), project('2', 'Internal', false)]);
  renderRoute(PATH);
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]!).getByText('HR Portal')).toBeInTheDocument();
  expect(within(rows[1]!).getByRole('switch', { name: 'Active: HR Portal' })).toBeChecked();
  expect(within(rows[2]!).getByText('Internal')).toBeInTheDocument();
  expect(within(rows[2]!).getByRole('switch', { name: 'Active: Internal' })).not.toBeChecked();
});

test('Member và owner không phải Admin hay CEO nhận 403, không gọi API danh sách', async () => {
  for (const me of [memberMe, ownerMe]) {
    const { mock } = setup([], me);
    const view = renderRoute(PATH);
    expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
    expect(callsTo(mock, `GET ${API}`)).toHaveLength(0);
    view.unmount();
  }
});

test('địa chỉ cũ /admin/hang-muc-logwork chuyển sang /admin/du-an-logwork; tiêu đề, menu, breadcrumb là Logwork projects', async () => {
  setup([project('1', 'HR Portal')]);
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/hang-muc-logwork'] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  expect(await screen.findByRole('heading', { name: 'Logwork projects' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(PATH);
  const link = within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Logwork projects' });
  expect(link).toHaveAttribute('href', PATH);
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Logwork projects')).toBeInTheDocument();
});

test('danh sách rỗng hiện hướng dẫn', async () => {
  setup([]);
  renderRoute(PATH);
  expect(await screen.findByText('No logwork projects yet')).toBeInTheDocument();
});

test('thêm dự án: gửi tên, đóng dialog, danh sách tải lại', async () => {
  const s = setup([project('1', 'HR Portal')], adminMe, {
    [`POST ${API}`]: () => {
      s.set([...s.current(), project('2', 'Internal')]);
      return json(project('2', 'Internal'));
    },
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add project' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
  expect(within(dialog).getByText('Enter a project name.')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Internal' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Internal', code: '', description: '', chatId: '' });
  expect(await within(await table()).findByText('Internal')).toBeInTheDocument();
});

test('thêm dự án trùng: hiện lỗi server trong dialog', async () => {
  setup([project('1', 'HR Portal')], adminMe, {
    [`POST ${API}`]: () => json({ error: 'Project "hr portal" already exists.' }, 400),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add project' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'hr portal' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
  expect(await within(dialog).findByText('Project "hr portal" already exists.')).toBeInTheDocument();
});

test('sửa: dialog điền sẵn tên, gửi PUT với tên mới', async () => {
  const s = setup([project('1', 'HR Portal')], adminMe, {
    [`PUT ${API}/1`]: () => {
      s.set([project('1', 'Payroll')]);
      return json(project('1', 'Payroll'));
    },
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('HR Portal')).getByRole('button', { name: 'Edit HR Portal' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
  const input = within(dialog).getByLabelText('Name');
  expect(input).toHaveValue('HR Portal');
  fireEvent.change(input, { target: { value: 'Payroll' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Payroll', code: '', description: '', chatId: '' });
  expect(await within(await table()).findByText('Payroll')).toBeInTheDocument();
});

test('ngừng dùng và dùng lại gửi PUT active', async () => {
  const s = setup([project('1', 'HR Portal'), project('2', 'Internal', false)], adminMe, {
    [`PUT ${API}/1`]: () => json(project('1', 'HR Portal', false)),
    [`PUT ${API}/2`]: () => json(project('2', 'Internal')),
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('HR Portal')).getByRole('switch', { name: 'Active: HR Portal' }));
  await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ active: false });
  fireEvent.click(within(await rowOf('Internal')).getByRole('switch', { name: 'Active: Internal' }));
  await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/2`)).toHaveLength(1));
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/2`)[0]!)).toEqual({ active: true });
});

test('sắp xếp: chuyển xuống gửi đủ id theo thứ tự mới; dòng đầu không lên, dòng cuối không xuống', async () => {
  const s = setup([project('1', 'A'), project('2', 'B'), project('3', 'C', false)], adminMe, {
    [`POST ${API}/reorder`]: () => {
      s.set([project('2', 'B'), project('1', 'A'), project('3', 'C', false)]);
      return json(s.current());
    },
  });
  renderRoute(PATH);
  expect(within(await rowOf('A')).getByRole('button', { name: 'Move A up' })).toBeDisabled();
  expect(within(await rowOf('C')).getByRole('button', { name: 'Move C down' })).toBeDisabled();
  fireEvent.click(within(await rowOf('A')).getByRole('button', { name: 'Move A down' }));
  await waitFor(() => expect(callsTo(s.mock, `POST ${API}/reorder`)).toHaveLength(1));
  expect(bodyOf(callsTo(s.mock, `POST ${API}/reorder`)[0]!)).toEqual({ ids: ['2', '1', '3'] });
  await waitFor(async () => expect(within(within(await table()).getAllByRole('row')[1]!).getByText('B')).toBeInTheDocument());
});

describe('Mã ClickUp (#244)', () => {
  test('danh sách có cột Code, ghi "No code" khi dự án chưa có mã', async () => {
    setup([project('1', 'Backend Development', true, 'BE'), project('2', 'Internal')]);
    renderRoute(PATH);
    const t = await table();
    expect(within(t).getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    const codeCell = (row: HTMLElement) => within(row).getAllByRole('cell')[0]!;
    expect(codeCell(await rowOf('Backend Development'))).toHaveTextContent(/^BE$/);
    expect(codeCell(await rowOf('Internal'))).toHaveTextContent(/^No code$/);
  });

  test('thêm dự án kèm mã: gửi tên và mã', async () => {
    const s = setup([], adminMe, { [`POST ${API}`]: () => json(project('1', 'Backend', true, 'BE')) });
    renderRoute(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add project' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Backend' } });
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: ' BE ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Backend', code: 'BE', description: '', chatId: '' });
  });

  test('sửa: dialog điền sẵn mã; xóa mã gửi chuỗi rỗng', async () => {
    const s = setup([project('1', 'Backend', true, 'BE')], adminMe, { [`PUT ${API}/1`]: () => json(project('1', 'Backend')) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
    const code = within(dialog).getByLabelText('Code');
    expect(code).toHaveValue('BE');
    fireEvent.change(code, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Backend', code: '', description: '', chatId: '' });
  });

  test('mã trùng: hiện lỗi server trong dialog', async () => {
    const error = 'Code "be" is already used by another project.';
    setup([project('1', 'Backend', true, 'BE'), project('2', 'Bridge')], adminMe, { [`PUT ${API}/2`]: () => json({ error }, 400) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Bridge')).getByRole('button', { name: 'Edit Bridge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: 'be' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText(error)).toBeInTheDocument();
  });
});

describe('Mô tả (#245)', () => {
  test('dự án có mô tả hiện mô tả dưới tên; không có thì chỉ có tên', async () => {
    setup([project('1', 'Backend', true, 'BE', 'API, database và job.'), project('2', 'Internal')]);
    renderRoute(PATH);
    const nameCell = (row: HTMLElement) => within(row).getByRole('rowheader');
    const backend = nameCell(await rowOf('Backend'));
    expect(within(backend).getByText('Backend')).toBeInTheDocument();
    expect(within(backend).getByText('API, database và job.')).toBeInTheDocument();
    expect(nameCell(await rowOf('Internal'))).toHaveTextContent(/^Internal$/);
  });

  test('thêm dự án kèm mô tả: gửi mô tả đã cắt khoảng trắng', async () => {
    const s = setup([], adminMe, { [`POST ${API}`]: () => json(project('1', 'Backend', true, null, 'Server')) });
    renderRoute(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add project' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Backend' } });
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: '  API, database.\nKhông gồm deploy. ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({
      name: 'Backend',
      code: '',
      description: 'API, database.\nKhông gồm deploy.',
      chatId: '',
    });
  });

  test('sửa: dialog điền sẵn mô tả; xóa mô tả gửi chuỗi rỗng', async () => {
    const s = setup([project('1', 'Backend', true, 'BE', 'Server')], adminMe, { [`PUT ${API}/1`]: () => json(project('1', 'Backend', true, 'BE')) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
    const description = within(dialog).getByLabelText('Description');
    expect(description).toHaveValue('Server');
    fireEvent.change(description, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Backend', code: 'BE', description: '', chatId: '' });
  });
});

describe('Nhóm dự án (#325)', () => {
  const CHAT = '19:0123456789abcdef0123456789abcdef@thread.v2';

  test('danh sách cho biết dự án nào có nhóm chat', async () => {
    setup([project('1', 'Backend', true, 'BE', null, CHAT), project('2', 'Internal')]);
    renderRoute(PATH);
    expect(within(await rowOf('Backend')).getByText('Connected')).toBeInTheDocument();
    expect(within(await rowOf('Internal')).queryByText('Connected')).not.toBeInTheDocument();
  });

  test('thêm dự án kèm link nhóm chat: gửi nguyên link, server tách ID', async () => {
    const s = setup([], adminMe, { [`POST ${API}`]: () => json(project('1', 'Backend', true, null, null, CHAT)) });
    renderRoute(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Add project' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add project' });
    const link = `https://teams.microsoft.com/l/chat/${encodeURIComponent(CHAT)}/conversations`;
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Backend' } });
    fireEvent.change(within(dialog).getByLabelText('Teams group chat'), { target: { value: ` ${link} ` } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Backend', code: '', description: '', chatId: link });
  });

  test('sửa: dialog điền sẵn ID; xóa thì gửi chuỗi rỗng', async () => {
    const s = setup([project('1', 'Backend', true, null, null, CHAT)], adminMe, { [`PUT ${API}/1`]: () => json(project('1', 'Backend')) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
    const chat = within(dialog).getByLabelText('Teams group chat');
    expect(chat).toHaveValue(CHAT);
    fireEvent.change(chat, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Backend', code: '', description: '', chatId: '' });
  });

  test('server từ chối ID: hiện lý do trong dialog, dialog vẫn mở', async () => {
    const error = 'This is the Admin group chat. Choose another group chat.';
    setup([project('1', 'Backend')], adminMe, { [`PUT ${API}/1`]: () => json({ error }, 400) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit project' });
    fireEvent.change(within(dialog).getByLabelText('Teams group chat'), { target: { value: CHAT } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText(error)).toBeInTheDocument();
  });
});
