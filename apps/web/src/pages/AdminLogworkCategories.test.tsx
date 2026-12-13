import type { LogworkCategoryDto, MeDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

afterEach(() => vi.unstubAllGlobals());

const PATH = '/admin/hang-muc-logwork';
const API = '/api/admin/logwork-categories';
const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};
const ownerMe: MeDto = { upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };

const cat = (
  id: string,
  name: string,
  active = true,
  code: string | null = null,
  description: string | null = null,
): LogworkCategoryDto => ({
  id,
  name,
  active,
  code,
  description,
});

/** Danh sách sống trong mock: mỗi lần ghi thì GET sau trả bản mới. */
function setup(initial: LogworkCategoryDto[], me: MeDto = adminMe, extra: Parameters<typeof mockApi>[0] = {}) {
  let list = initial;
  const set = (next: LogworkCategoryDto[]) => (list = next);
  const mock = mockApi({ 'GET /api/me': () => json(me), [`GET ${API}`]: () => json(list), ...extra });
  return { mock, set, current: () => list };
}

const table = () => screen.findByRole('region', { name: 'Logwork categories' });
const rowOf = async (name: string) => within(await table()).getByRole('row', { name: new RegExp(`^${name}\\b`) });

test('hiện hạng mục theo thứ tự với trạng thái', async () => {
  setup([cat('1', 'HR Portal'), cat('2', 'Internal', false)]);
  renderRoute(PATH);
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]!).getByText('HR Portal')).toBeInTheDocument();
  expect(within(rows[1]!).getByRole('switch', { name: 'Active: HR Portal' })).toBeChecked();
  expect(within(rows[2]!).getByText('Internal')).toBeInTheDocument();
  expect(within(rows[2]!).getByRole('switch', { name: 'Active: Internal' })).not.toBeChecked();
});

test('CEO thấy danh sách hạng mục như Admin', async () => {
  const ceoMe: MeDto = { ...adminMe, employee: { ...adminMe.employee!, role: 'CEO' } };
  setup([cat('1', 'HR Portal')], ceoMe);
  renderRoute(PATH);
  expect(within(await table()).getByText('HR Portal')).toBeInTheDocument();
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

test('danh sách rỗng hiện hướng dẫn', async () => {
  setup([]);
  renderRoute(PATH);
  expect(await screen.findByText('No logwork categories yet')).toBeInTheDocument();
});

test('thêm hạng mục: gửi tên, đóng dialog, danh sách tải lại', async () => {
  const s = setup([cat('1', 'HR Portal')], adminMe, {
    [`POST ${API}`]: () => {
      s.set([...s.current(), cat('2', 'Internal')]);
      return json(cat('2', 'Internal'));
    },
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Add category' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add category' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }));
  expect(within(dialog).getByText('Enter a category name.')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Internal' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Internal', code: '', description: '' });
  expect(await within(await table()).findByText('Internal')).toBeInTheDocument();
});

test('thêm hạng mục trùng: hiện lỗi server trong dialog', async () => {
  setup([cat('1', 'HR Portal')], adminMe, {
    [`POST ${API}`]: () => json({ error: 'Category "hr portal" already exists.' }, 400),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Add category' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add category' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'hr portal' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }));
  expect(await within(dialog).findByText('Category "hr portal" already exists.')).toBeInTheDocument();
});

test('sửa: dialog điền sẵn tên, gửi PUT với tên mới', async () => {
  const s = setup([cat('1', 'HR Portal')], adminMe, {
    [`PUT ${API}/1`]: () => {
      s.set([cat('1', 'Payroll')]);
      return json(cat('1', 'Payroll'));
    },
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('HR Portal')).getByRole('button', { name: 'Edit HR Portal' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
  const input = within(dialog).getByLabelText('Name');
  expect(input).toHaveValue('HR Portal');
  fireEvent.change(input, { target: { value: 'Payroll' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Payroll', code: '', description: '' });
  expect(await within(await table()).findByText('Payroll')).toBeInTheDocument();
});

test('ngừng dùng và dùng lại gửi PUT active', async () => {
  const s = setup([cat('1', 'HR Portal'), cat('2', 'Internal', false)], adminMe, {
    [`PUT ${API}/1`]: () => json(cat('1', 'HR Portal', false)),
    [`PUT ${API}/2`]: () => json(cat('2', 'Internal')),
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
  const s = setup([cat('1', 'A'), cat('2', 'B'), cat('3', 'C', false)], adminMe, {
    [`POST ${API}/reorder`]: () => {
      s.set([cat('2', 'B'), cat('1', 'A'), cat('3', 'C', false)]);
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
  test('danh sách có cột Code, trống khi hạng mục chưa có mã', async () => {
    setup([cat('1', 'Backend Development', true, 'BE'), cat('2', 'Internal')]);
    renderRoute(PATH);
    const t = await table();
    expect(within(t).getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    const codeCell = (row: HTMLElement) => within(row).getAllByRole('cell')[0]!;
    expect(codeCell(await rowOf('Backend Development'))).toHaveTextContent(/^BE$/);
    expect(codeCell(await rowOf('Internal'))).toHaveTextContent(/^$/);
  });

  test('thêm hạng mục kèm mã: gửi tên và mã', async () => {
    const s = setup([], adminMe, { [`POST ${API}`]: () => json(cat('1', 'Backend', true, 'BE')) });
    renderRoute(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Add category' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add category' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Backend' } });
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: ' BE ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Backend', code: 'BE', description: '' });
  });

  test('sửa: dialog điền sẵn mã; xóa mã gửi chuỗi rỗng', async () => {
    const s = setup([cat('1', 'Backend', true, 'BE')], adminMe, { [`PUT ${API}/1`]: () => json(cat('1', 'Backend')) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    const code = within(dialog).getByLabelText('Code');
    expect(code).toHaveValue('BE');
    fireEvent.change(code, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Backend', code: '', description: '' });
  });

  test('mã trùng: hiện lỗi server trong dialog', async () => {
    const error = 'Code "be" is already used by another category.';
    setup([cat('1', 'Backend', true, 'BE'), cat('2', 'Bridge')], adminMe, { [`PUT ${API}/2`]: () => json({ error }, 400) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Bridge')).getByRole('button', { name: 'Edit Bridge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: 'be' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText(error)).toBeInTheDocument();
  });
});

describe('Mô tả (#245)', () => {
  test('hạng mục có mô tả hiện mô tả dưới tên; không có thì chỉ có tên', async () => {
    setup([cat('1', 'Backend', true, 'BE', 'API, database và job.'), cat('2', 'Internal')]);
    renderRoute(PATH);
    const nameCell = (row: HTMLElement) => within(row).getByRole('rowheader');
    const backend = nameCell(await rowOf('Backend'));
    expect(within(backend).getByText('Backend')).toBeInTheDocument();
    expect(within(backend).getByText('API, database và job.')).toBeInTheDocument();
    expect(nameCell(await rowOf('Internal'))).toHaveTextContent(/^Internal$/);
  });

  test('thêm hạng mục kèm mô tả: gửi mô tả đã cắt khoảng trắng', async () => {
    const s = setup([], adminMe, { [`POST ${API}`]: () => json(cat('1', 'Backend', true, null, 'Server')) });
    renderRoute(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Add category' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add category' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Backend' } });
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: '  API, database.\nKhông gồm deploy. ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({
      name: 'Backend',
      code: '',
      description: 'API, database.\nKhông gồm deploy.',
    });
  });

  test('sửa: dialog điền sẵn mô tả; xóa mô tả gửi chuỗi rỗng', async () => {
    const s = setup([cat('1', 'Backend', true, 'BE', 'Server')], adminMe, { [`PUT ${API}/1`]: () => json(cat('1', 'Backend', true, 'BE')) });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Backend')).getByRole('button', { name: 'Edit Backend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    const description = within(dialog).getByLabelText('Description');
    expect(description).toHaveValue('Server');
    fireEvent.change(description, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Backend', code: 'BE', description: '' });
  });
});
