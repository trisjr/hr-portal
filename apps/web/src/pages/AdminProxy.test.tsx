import type { ActionResultDto, AdminEmployeeOptionDto, MeDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};

const people: AdminEmployeeOptionDto[] = [
  { personnelId: 'P1', label: 'P1 - Nguyễn Văn A (Dev)' },
  { personnelId: 'P2', label: 'P2 - Lê Thị B' },
];

const setup = (extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/admin/employees': () => json(people), ...extra });

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Record proxy punch' }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function pickEmployee(optionLabel: string) {
  const trigger = await screen.findByRole('combobox', { name: 'Employee' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: optionLabel }));
}

async function pickDate(dayPattern: RegExp) {
  fireEvent.click(screen.getByLabelText('Date'));
  fireEvent.click(await screen.findByRole('button', { name: dayPattern }));
}

async function fillOne() {
  await pickEmployee('P2 - Lê Thị B');
  const slots = screen.getByRole('radiogroup', { name: 'Punch slot' });
  fireEvent.click(within(slots).getByRole('radio', { name: /Morning Out/ }));
  await pickDate(/November 30th, 2026/);
  fill('Time', '08:30');
  fill('Reason (required)', 'Forgot to punch');
}

test('chấm hộ 1 người gửi đúng body', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T05:00:00.000Z'));
  const mock = setup({
    'POST /api/actions': () =>
      json({ kind: 'view', view: { kind: 'notice', title: 'Proxy punch', lines: ['Recorded.'] } } satisfies ActionResultDto),
  });
  renderRoute('/admin/cham-ho');
  await fillOne();
  submit();
  expect(await screen.findByText('Recorded.')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'proxy',
    mode: 'one',
    personnelId: 'P2',
    slot: 'outMorning',
    workDate: '2026-11-30',
    time: '08:30',
    reason: 'Forgot to punch',
  });
});

test('chọn phạm vi toàn công ty mở hộp xác nhận và gửi mode=all, không kèm nhân viên', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T05:00:00.000Z'));
  const mock = setup({
    'POST /api/actions': () =>
      json({
        kind: 'view',
        view: { kind: 'notice', title: 'Company-wide proxy punch', lines: ['Recorded: 3 people.'] },
      } satisfies ActionResultDto),
  });
  renderRoute('/admin/cham-ho');
  await pickEmployee('P1 - Nguyễn Văn A (Dev)');
  const scope = screen.getByRole('radiogroup', { name: 'Scope' });
  fireEvent.click(within(scope).getByRole('radio', { name: /Company-wide/ }));
  expect(screen.getByRole('combobox', { name: 'Employee' })).toBeDisabled();
  const slots = screen.getByRole('radiogroup', { name: 'Punch slot' });
  fireEvent.click(within(slots).getByRole('radio', { name: /Afternoon In/ }));
  await pickDate(/November 30th, 2026/);
  fill('Time', '13:30');
  fill('Reason (required)', 'Company-wide outage');
  submit();

  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('Confirm company-wide proxy punch?');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm proxy punch' }));

  expect(await screen.findByText('Recorded: 3 people.')).toBeInTheDocument();
  expect(screen.getByText('Company-wide proxy punch')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'proxy',
    mode: 'all',
    personnelId: '',
    slot: 'inAfternoon',
    workDate: '2026-11-30',
    time: '13:30',
    reason: 'Company-wide outage',
  });
});

test('form có phạm vi, chọn nhân viên bằng shadcn Select, bốn mốc, ngày và giờ mặc định là bây giờ', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T03:05:00.000Z')); // 10:05 giờ VN
  setup();
  renderRoute('/admin/cham-ho');
  const combobox = await screen.findByRole('combobox', { name: 'Employee' });
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  const options = await screen.findAllByRole('option');
  expect(options.map((o) => o.textContent)).toEqual([
    'P1 - Nguyễn Văn A (Dev)',
    'P2 - Lê Thị B',
  ]);
  fireEvent.click(options[0]!);

  const scope = screen.getByRole('radiogroup', { name: 'Scope' });
  expect(within(scope).getByRole('radio', { name: /1 employee/ })).toBeChecked();
  const slots = screen.getByRole('radiogroup', { name: 'Punch slot' });
  expect(within(slots).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual([
    'inMorning',
    'outMorning',
    'inAfternoon',
    'outAfternoon',
  ]);
  expect(screen.getByLabelText('Date')).toHaveTextContent('01/12/2026');
  expect(screen.getByLabelText('Time')).toHaveValue('10:05');
  expect(screen.getByLabelText('Reason (required)')).toHaveAttribute('maxlength', '500');
});

test('lý do bắt buộc: để trống hoặc toàn dấu cách thì báo lỗi cạnh ô và không gửi', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T05:00:00.000Z'));
  const mock = setup();
  renderRoute('/admin/cham-ho');
  await fillOne();
  fill('Reason (required)', '   ');
  submit();
  expect(await screen.findByText('Reason is required.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason (required)')).toBeInvalid();
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);
});

test('chấm hộ 1 người mà chưa chọn nhân viên thì báo lỗi và không gửi', async () => {
  const mock = setup();
  renderRoute('/admin/cham-ho');
  await screen.findByRole('combobox', { name: 'Employee' });
  fill('Reason (required)', 'Forgot to punch');
  submit();
  expect(await screen.findByText('Select an employee.')).toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);
});

test('hiện message trả về, form giữ nguyên để chấm tiếp', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T05:00:00.000Z'));
  setup({
    'POST /api/actions': () =>
      json({ kind: 'message', text: 'Cannot record a proxy punch for a future date.' } satisfies ActionResultDto),
  });
  renderRoute('/admin/cham-ho');
  await fillOne();
  submit();
  expect(await within(screen.getByRole('main')).findByText('Cannot record a proxy punch for a future date.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason (required)')).toHaveValue('Forgot to punch');
  expect(screen.getByRole('button', { name: 'Record proxy punch' })).toBeEnabled();
});

test('lỗi gửi hiện câu báo lỗi của API', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T05:00:00.000Z'));
  setup({
    'POST /api/actions': () =>
      json({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' }, 500),
  });
  renderRoute('/admin/cham-ho');
  await fillOne();
  submit();
  expect(
    await within(screen.getByRole('main')).findByText('Bot encountered an error processing your action. Please try again in a few minutes.'),
  ).toBeInTheDocument();
});

test('không phải Admin hiện 403', async () => {
  mockApi({
    'GET /api/me': () =>
      json({
        upn: 'm@x.vn',
        isOwner: false,
        employee: { personnelId: 'P1', fullName: 'A', role: 'Member', unit: null },
      } satisfies MeDto),
    'GET /api/admin/employees': () => json({ error: 'Only Admin and CEO can access this page.' }, 403),
  });
  renderRoute('/admin/cham-ho');
  expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Record proxy punch' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

test('đang tải, rồi lỗi tải có Retry', async () => {
  let n = 0;
  mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/admin/employees': () => (++n === 1 ? json({ error: 'Bot error.' }, 500) : json(people)),
  });
  renderRoute('/admin/cham-ho');
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot error.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Employee' })).toBeInTheDocument());
});

test('đang tải hiện trạng thái đang tải', async () => {
  mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/admin/employees': () => new Promise<Response>(() => undefined),
  });
  renderRoute('/admin/cham-ho');
  expect(within(await screen.findByRole('main')).getByRole('status')).toHaveTextContent('Loading');
});
