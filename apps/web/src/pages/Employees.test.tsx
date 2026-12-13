import type { EmployeeDto, MeDto, UnitDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};
const ownerMe: MeDto = { upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };

const unit = (id: string, name: string, active = true): UnitDto => ({
  id,
  name,
  active,
  used: true,
  heads: [],
  activeMembers: 0,
  needsHead: false,
  clickUpFolderId: null,
});
const UNITS = [unit('u1', 'Ocean'), unit('u2', 'Pixel'), unit('u3', 'Old', false)];

const person = (personnelId: string, patch: Partial<EmployeeDto> = {}): EmployeeDto => ({
  personnelId,
  fullName: `Người ${personnelId}`,
  email: `${personnelId.toLowerCase()}@x.vn`,
  unit: { id: 'u1', name: 'Ocean' },
  role: 'Member',
  attendanceRequired: true,
  logworkRequired: true,
  active: true,
  startDate: '2026-01-01',
  endDate: null,
  shortName: null,
  ...patch,
});

const setup = (people: EmployeeDto[], extra: Parameters<typeof mockApi>[0] = {}, me: MeDto = adminMe) =>
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/employees': () => json(people), 'GET /api/units': () => json(UNITS), ...extra });

const table = () => screen.findByRole('region', { name: 'Employee list' });

test('hiện danh sách: mã, tên, email, đơn vị, vai trò, ngày, trạng thái', async () => {
  setup([person('P1'), person('P2', { active: false, unit: null, role: 'Head', startDate: '2026-03-05' })]);
  renderRoute('/admin/nhan-vien');
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[2]!).getAllByRole('cell').map((c) => c.textContent)).toEqual([
    'Người P2',
    'p2@x.vn',
    '—',
    'Head of Unit',
    '05/03/2026',
    'Inactive',
    '',
  ]);
  expect(within(rows[2]!).getByRole('button', { name: 'Edit Người P2' })).toBeInTheDocument();
  expect(screen.getByText('2 people')).toBeInTheDocument();
});

test('owner không có hồ sơ vào được', async () => {
  setup([person('P1')], {}, ownerMe);
  renderRoute('/admin/nhan-vien');
  expect(await table()).toBeInTheDocument();
});

test('CEO vào được như Admin', async () => {
  setup([person('P1')], {}, { ...adminMe, employee: { ...adminMe.employee!, role: 'CEO' } });
  renderRoute('/admin/nhan-vien');
  expect(await table()).toBeInTheDocument();
});

test('Member nhận 403, không gọi API danh sách', async () => {
  const mock = setup([], {}, memberMe);
  renderRoute('/admin/nhan-vien');
  expect(await screen.findByText('Only owner, Admin and CEO can access this page.')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/employees')).toHaveLength(0);
});

test('danh sách rỗng hiện hướng dẫn', async () => {
  setup([]);
  renderRoute('/admin/nhan-vien');
  expect(await screen.findByText('No employees yet')).toBeInTheDocument();
});

test('thêm nhân viên: thiếu trường bắt buộc thì báo cạnh ô, không gửi', async () => {
  const mock = setup([]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Add employee' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add employee' });
  expect(within(dialog).queryByLabelText(/ClickUp/)).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save employee' }));
  expect(within(dialog).getByText('Enter an employee ID.')).toBeInTheDocument();
  expect(within(dialog).getByText('Enter a full name.')).toBeInTheDocument();
  expect(within(dialog).getByText('Enter a valid login email.')).toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/employees')).toHaveLength(0);
});

async function fillAdd() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T05:00:00.000Z'));
  fireEvent.click(await screen.findByRole('button', { name: 'Add employee' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add employee' });
  const fill = (label: string, value: string) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  fill('Employee ID', 'P9');
  fill('Full name', 'Người Mới');
  fill('Email', 'moi@x.vn');
  fireEvent.click(within(dialog).getByLabelText('Start date'));
  fireEvent.click(await screen.findByRole('button', { name: /December 1st, 2026/ }));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Logwork required/ }));
  return dialog;
}

test('thêm nhân viên: gửi đủ body, đóng dialog và tải lại danh sách', async () => {
  let list = [person('P1')];
  const mock = setup([], {
    'GET /api/employees': () => json(list),
    'POST /api/employees': () => {
      list = [...list, person('P9', { fullName: 'Người Mới' })];
      return json(list[1]);
    },
  });
  renderRoute('/admin/nhan-vien');
  const dialog = await fillAdd();
  fireEvent.change(within(dialog).getByLabelText('Short name'), { target: { value: 'NguoiMoi' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save employee' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(mock, 'POST /api/employees')[0]!)).toEqual({
    personnelId: 'P9',
    fullName: 'Người Mới',
    email: 'moi@x.vn',
    unitId: '',
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: false,
    active: true,
    startDate: '2026-12-01',
    endDate: '',
    shortName: 'NguoiMoi',
  });
  expect(await within(await table()).findByText('Người Mới')).toBeInTheDocument();
});

test('thêm nhân viên: lỗi server hiện trong dialog, dialog vẫn mở', async () => {
  setup([], { 'POST /api/employees': () => json({ error: 'Employee ID "P9" already exists.', errors: ['Employee ID "P9" already exists.'] }, 400) });
  renderRoute('/admin/nhan-vien');
  const dialog = await fillAdd();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save employee' }));
  expect(await within(dialog).findByText('Employee ID "P9" already exists.')).toBeInTheDocument();
});

test('sửa nhân viên: dialog điền sẵn, mã nhân viên khóa', async () => {
  setup([person('P1'), person('P2', { unit: null, role: 'Head', endDate: '2026-12-31', logworkRequired: false })]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P2' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  expect(within(dialog).getByLabelText('Employee ID')).toHaveValue('P2');
  expect(within(dialog).getByLabelText('Employee ID')).toBeDisabled();
  expect(within(dialog).getByLabelText('Full name')).toHaveValue('Người P2');
  expect(within(dialog).getByLabelText('Unit')).toHaveTextContent('No Unit');
  expect(within(dialog).queryByLabelText(/ClickUp/)).not.toBeInTheDocument();
  expect(within(dialog).getByLabelText('Full name')).toHaveAttribute('placeholder', 'Enter full name');
  expect(within(dialog).getByLabelText('Email')).toHaveAttribute('placeholder', 'name@tenomad.vn');
  expect(within(dialog).getByLabelText('Role')).toHaveTextContent('Head of Unit');
  expect(within(dialog).getByLabelText('End date')).toHaveTextContent('31/12/2026');
  expect(within(dialog).getByRole('checkbox', { name: /^Logwork required/ })).not.toBeChecked();
  expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
});

test('sửa nhân viên: Unit hiện tại được chọn sẵn', async () => {
  setup([person('P1')]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P1' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  expect(within(dialog).getByLabelText('Unit')).toHaveTextContent('Ocean');
});

test('dropdown Unit chỉ liệt kê Unit đang dùng, kèm No Unit', async () => {
  setup([]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Add employee' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add employee' });
  const trigger = within(dialog).getByLabelText('Unit');
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
  expect(options).toEqual(['No Unit', 'Ocean', 'Pixel']);
});

test('sửa người thuộc Unit ngừng dùng: dropdown vẫn có Unit đó, kể cả sau khi chọn Unit khác', async () => {
  setup([person('P1', { active: false, unit: { id: 'u3', name: 'Old' } })]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P1' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  const trigger = within(dialog).getByLabelText('Unit');
  await waitFor(() => expect(trigger).toHaveTextContent('Old'));
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Ocean' }));
  await waitFor(() => expect(trigger).toHaveTextContent('Ocean'));
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
  expect(options).toEqual(['No Unit', 'Ocean', 'Pixel', 'Old (inactive)']);
});

test('sửa nhân viên: gửi PUT không kèm mã, đóng dialog và tải lại danh sách', async () => {
  let list = [person('P1'), person('P2', { shortName: 'BinhT' })];
  const mock = setup([], {
    'GET /api/employees': () => json(list),
    'PUT /api/employees/P2': () => {
      list = [list[0]!, person('P2', { fullName: 'Tên Mới' })];
      return json(list[1]);
    },
  });
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P2' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Tên Mới' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(mock, 'PUT /api/employees/P2')[0]!)).toEqual({
    fullName: 'Tên Mới',
    email: 'p2@x.vn',
    unitId: 'u1',
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: '2026-01-01',
    endDate: '',
    shortName: 'BinhT',
  });
  expect(await within(await table()).findByText('Tên Mới')).toBeInTheDocument();
});

test('sửa xong rồi bấm Add employee: form trống lại', async () => {
  setup([person('P1')]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P1' }));
  const edit = await screen.findByRole('dialog', { name: 'Edit employee' });
  fireEvent.click(within(edit).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Add employee' }));
  const add = await screen.findByRole('dialog', { name: 'Add employee' });
  expect(within(add).getByLabelText('Employee ID')).toHaveValue('');
  expect(within(add).getByLabelText('Employee ID')).toBeEnabled();
});

async function openAdd() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add employee' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add employee' });
  const fill = (label: string, value: string) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  return { dialog, fill, save: () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save employee' })) };
}

test('thêm nhân viên: lưu khi thiếu trường thì focus vào ô lỗi đầu tiên', async () => {
  setup([]);
  renderRoute('/admin/nhan-vien');
  const { dialog, save } = await openAdd();
  save();
  expect(within(dialog).getByLabelText('Employee ID')).toHaveFocus();
});

test('thêm nhân viên: mã hoặc email đã có thì báo cạnh ô, không gửi', async () => {
  const mock = setup([person('P1'), person('P2')]);
  renderRoute('/admin/nhan-vien');
  await table();
  const { dialog, fill, save } = await openAdd();
  fill('Employee ID', 'P1');
  fill('Full name', 'Người Mới');
  fill('Email', 'P2@X.VN');
  save();
  expect(within(dialog).getByText('Employee ID "P1" already exists.')).toBeInTheDocument();
  expect(within(dialog).getByText('This email is already used by Người P2 (P2).')).toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/employees')).toHaveLength(0);
});

test('thêm nhân viên: tên ngắn có khoảng trắng hoặc trùng người khác (không phân biệt hoa thường) thì báo cạnh ô, không gửi', async () => {
  const mock = setup([person('P1', { shortName: 'TrisJr' })]);
  renderRoute('/admin/nhan-vien');
  await table();
  const { dialog, fill, save } = await openAdd();
  fill('Employee ID', 'P9');
  fill('Full name', 'Người Mới');
  fill('Email', 'moi@x.vn');
  fill('Short name', 'Tris Jr');
  save();
  expect(within(dialog).getByText('Short name cannot contain spaces.')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Short name')).toHaveFocus();
  fill('Short name', 'trisjr');
  save();
  expect(within(dialog).getByText('This short name is already used by Người P1 (P1).')).toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/employees')).toHaveLength(0);
});

test('sửa nhân viên: giữ nguyên tên ngắn của chính mình thì vẫn lưu', async () => {
  const mock = setup([person('P1', { shortName: 'TrisJr' })], { 'PUT /api/employees/P1': () => json(person('P1', { shortName: 'TrisJr' })) });
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P1' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  expect(within(dialog).getByLabelText('Short name')).toHaveValue('TrisJr');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(callsTo(mock, 'PUT /api/employees/P1')).toHaveLength(1));
});

test('Head không có Unit thì báo ở ô Unit, focus vào đó, không gửi', async () => {
  const mock = setup([]);
  renderRoute('/admin/nhan-vien');
  const { dialog, fill, save } = await openAdd();
  fill('Employee ID', 'P9');
  fill('Full name', 'Người Mới');
  fill('Email', 'moi@x.vn');
  fireEvent.keyDown(within(dialog).getByLabelText('Role'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Head of Unit' }));
  save();
  expect(within(dialog).getByText('Choose a Unit for this Head.')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Unit')).toHaveFocus();
  expect(callsTo(mock, 'POST /api/employees')).toHaveLength(0);
});

test('không tải được danh sách Unit: báo ở ô Unit, khóa ô, Retry tải lại', async () => {
  let fail = true;
  setup([], { 'GET /api/units': () => (fail ? json({ error: 'Lỗi' }, 500) : json(UNITS)) });
  renderRoute('/admin/nhan-vien');
  const { dialog } = await openAdd();
  expect(await within(dialog).findByText("Couldn't load the Unit list.")).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Unit')).toBeDisabled();
  fail = false;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(within(dialog).getByLabelText('Unit')).toBeEnabled());
  expect(within(dialog).queryByText("Couldn't load the Unit list.")).not.toBeInTheDocument();
});

test('form đã sửa thì Esc không đóng dialog; form chưa sửa thì Esc đóng', async () => {
  setup([]);
  renderRoute('/admin/nhan-vien');
  const first = await openAdd();
  first.fill('Full name', 'Người Mới');
  fireEvent.keyDown(first.dialog, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Add employee' })).toBeInTheDocument();
  fireEvent.click(within(first.dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const second = await openAdd();
  fireEvent.keyDown(second.dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('sửa nhân viên: mô tả ghi mã và tên, con trỏ ở cuối ô Full name, không bôi đen', async () => {
  setup([person('P1')]);
  renderRoute('/admin/nhan-vien');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Người P1' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit employee' });
  expect(dialog).toHaveAccessibleDescription('P1 · Người P1');
  const fullName = within(dialog).getByLabelText<HTMLInputElement>('Full name');
  await waitFor(() => expect(fullName).toHaveFocus());
  expect([fullName.selectionStart, fullName.selectionEnd]).toEqual([fullName.value.length, fullName.value.length]);
});

async function openImport() {
  fireEvent.click(await screen.findByRole('button', { name: 'Import CSV/Excel' }));
  return screen.findByRole('dialog', { name: 'Import employees' });
}

test('import: chưa chọn file thì báo, không gửi', async () => {
  const mock = setup([]);
  renderRoute('/admin/nhan-vien');
  const dialog = await openImport();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import file' }));
  expect(within(dialog).getByText('Select a .csv or .xlsx file.')).toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/employees/import')).toHaveLength(0);
});

test('import: gửi multipart với trường file, xong thì đóng và tải lại', async () => {
  const mock = setup([], { 'POST /api/employees/import': () => json({ created: 2, updated: 1 }) });
  renderRoute('/admin/nhan-vien');
  const dialog = await openImport();
  const file = new File(['a'], 'nv.xlsx');
  fireEvent.change(within(dialog).getByLabelText('Employee file'), { target: { files: [file] } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import file' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const body = callsTo(mock, 'POST /api/employees/import')[0]![1]!.body as FormData;
  expect(body.get('file')).toBe(file);
  expect(callsTo(mock, 'GET /api/employees').length).toBeGreaterThanOrEqual(2);
});

test('import: file có nhiều lỗi thì liệt kê từng dòng', async () => {
  setup([], {
    'POST /api/employees/import': () =>
      json({ error: '2 errors found, nothing was saved.', errors: ['3: FullName bị trống', '4: Email "x" không hợp lệ'] }, 400),
  });
  renderRoute('/admin/nhan-vien');
  const dialog = await openImport();
  fireEvent.change(within(dialog).getByLabelText('Employee file'), { target: { files: [new File(['a'], 'nv.csv')] } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import file' }));
  expect(await within(dialog).findByText('2 errors found, nothing was saved.')).toBeInTheDocument();
  expect(within(dialog).getByText('3: FullName bị trống')).toBeInTheDocument();
  expect(within(dialog).getByText('4: Email "x" không hợp lệ')).toBeInTheDocument();
});

test('import: có link tải file mẫu CSV', async () => {
  setup([]);
  renderRoute('/admin/nhan-vien');
  const dialog = await openImport();
  const link = within(dialog).getByRole('link', { name: 'Download template' });
  expect(link).toHaveAttribute('download', 'employees-template.csv');
  expect(decodeURIComponent(link.getAttribute('href')!)).toContain('PersonnelID,FullName,Email');
  expect(decodeURIComponent(link.getAttribute('href')!)).toContain(',ShortName');
});
