import type { ActionResultDto, HolidayDto, SwapWorkdayDto } from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, meDto, memberMe, ownerMe } from '@/testing/me';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ready = (month: string): ActionResultDto => ({
  kind: 'view',
  view: { kind: 'exportReady', month, url: 'https://files.example/bang-cong.xlsx' },
});

/** Lịch nghỉ của năm mà dải tháng đọc. */
const calendar = (year: number, holidays: HolidayDto[] = [], swapWorkdays: SwapWorkdayDto[] = []): Parameters<typeof mockApi>[0] => ({
  [`GET /api/holidays?year=${year}`]: () => json(holidays),
  [`GET /api/swap-workdays?year=${year}`]: () => json(swapWorkdays),
});

const setup = (extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({ 'GET /api/me': () => json(adminMe), ...calendar(2026), ...calendar(2027), ...extra });

const monthInput = () => screen.findByLabelText('Month (MM/YYYY)');
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Export timesheet' }));

test('tháng mặc định là tháng hiện tại theo giờ VN, dạng MM/YYYY', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-31T20:00:00.000Z')); // 03:00 ngày 01/01/2027 giờ VN
  setup();
  renderRoute('/admin/xuat-cong');
  expect(await monthInput()).toHaveValue('01/2027');
});

test('gửi tháng đã nhập thành YYYY-MM tường minh', async () => {
  const mock = setup({ 'POST /api/admin/export': () => json(ready('11/2026')) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '11/2026' } });
  submit();
  await screen.findByRole('link', { name: 'Open timesheet for 11/2026' });
  expect(bodyOf(callsTo(mock, 'POST /api/admin/export')[0]!)).toEqual({ month: '2026-11' });
});

test('tháng một chữ số được thêm số 0', async () => {
  const mock = setup({ 'POST /api/admin/export': () => json(ready('03/2027')) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: ' 3/2027 ' } });
  submit();
  await screen.findByRole('link', { name: /Open timesheet for/ });
  expect(bodyOf(callsTo(mock, 'POST /api/admin/export')[0]!)).toEqual({ month: '2027-03' });
});

test.each(['', '   ', 'abc', '13/2026', '00/2026', '2026-11', '11/26'])('tháng "%s" không hợp lệ: báo lỗi cạnh ô, không gửi', async (value) => {
  const mock = setup();
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value } });
  submit();
  expect(await screen.findByText('Month must be in MM/YYYY format, e.g. 11/2026.')).toBeInTheDocument();
  expect(screen.getByLabelText('Month (MM/YYYY)')).toBeInvalid();
  expect(callsTo(mock, 'POST /api/admin/export')).toHaveLength(0);
});

test('đang tạo hiện "Generating…" rồi link file khi xong', async () => {
  let finish: (r: Response) => void = () => undefined;
  setup({ 'POST /api/admin/export': () => new Promise<Response>((resolve) => (finish = resolve)) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '11/2026' } });
  submit();
  expect(await screen.findByText('Generating…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export timesheet' })).toBeDisabled();
  finish(json(ready('11/2026')));
  const link = await screen.findByRole('link', { name: 'Open timesheet for 11/2026' });
  expect(link).toHaveAttribute('href', 'https://files.example/bang-cong.xlsx');
  expect(screen.queryByText('Generating…')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export timesheet' })).toBeEnabled();
});

test('lỗi hiện message trả về', async () => {
  setup({
    'POST /api/admin/export': () =>
      json({ kind: 'message', text: 'Failed to generate timesheet for 11/2026. Error: Error: SharePoint expired' } satisfies ActionResultDto),
  });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '11/2026' } });
  submit();
  expect(await screen.findByText('Failed to generate timesheet for 11/2026. Error: Error: SharePoint expired')).toBeInTheDocument();
  expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument();
});

test('lỗi HTTP của API hiện câu báo lỗi, kể cả 403 khi gửi', async () => {
  setup({ 'POST /api/admin/export': () => json({ error: 'Only Admin and CEO can access this page.' }, 403) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '11/2026' } });
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('Only Admin and CEO can access this page.');
});

test('lượt sau thay kết quả lượt trước', async () => {
  let n = 0;
  setup({ 'POST /api/admin/export': () => json(ready(++n === 1 ? '10/2026' : '11/2026')) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '10/2026' } });
  submit();
  await screen.findByRole('link', { name: 'Open timesheet for 10/2026' });
  fireEvent.change(screen.getByLabelText('Month (MM/YYYY)'), { target: { value: '11/2026' } });
  submit();
  await screen.findByRole('link', { name: 'Open timesheet for 11/2026' });
  expect(within(screen.getByRole('main')).getAllByRole('link')).toHaveLength(1);
});

test('đổi tháng sau khi xuất thì bỏ kết quả của tháng cũ', async () => {
  setup({ 'POST /api/admin/export': () => json(ready('11/2026')) });
  renderRoute('/admin/xuat-cong');
  fireEvent.change(await monthInput(), { target: { value: '11/2026' } });
  submit();
  await screen.findByRole('link', { name: 'Open timesheet for 11/2026' });
  fireEvent.change(screen.getByLabelText('Month (MM/YYYY)'), { target: { value: '10/2026' } });
  expect(screen.queryByText('Timesheet is ready')).not.toBeInTheDocument();
  expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument();
});

describe('File của tháng gồm gì', () => {
  const at = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  };
  const contents = (name: string) => screen.findByRole('region', { name });
  const legend = (panel: HTMLElement) => within(panel).getAllByRole('listitem').map((li) => li.textContent);

  test('tháng đang chạy: đếm ngày đã có trong file, Ngày lễ và Ngày làm thay theo lịch, ngày sau hôm nay để trống', async () => {
    at('2026-12-16T05:00:00.000Z'); // Thứ Tư 16/12, giờ VN
    setup(
      calendar(
        2026,
        [
          { date: '2026-12-10', name: 'Nghỉ bù', editable: true },
          { date: '2026-12-13', name: 'Lễ rơi vào Chủ nhật', editable: true },
        ],
        [{ date: '2026-12-12', name: 'Làm thay', editable: true }],
      ),
    );
    renderRoute('/admin/xuat-cong');
    const panel = await contents('December 2026');
    expect(within(panel).getByText('In progress')).toBeInTheDocument();
    expect(within(panel).getByText(/The month closes on 01\/01\/2027 10:30/)).toBeInTheDocument();
    // T2–T6 từ 01 tới 16/12 là 12 ngày, trừ lễ 10/12, thêm Thứ 7 12/12 làm thay; Chủ nhật 13/12 vẫn là cuối tuần.
    await vi.waitFor(() =>
      expect(legend(panel)).toEqual([
        'Working days in the file12',
        'Holidays, coded L1',
        'Not reached yet11',
        'Weekend7',
      ]),
    );
  });

  test('tháng trước chỉ là đã chốt từ 10:30 ngày 1', async () => {
    at('2026-12-01T03:29:00.000Z'); // 10:29 giờ VN
    setup();
    const { unmount } = renderRoute('/admin/xuat-cong');
    fireEvent.click(await screen.findByRole('button', { name: 'Last month (11/2026)' }));
    expect(within(await contents('November 2026')).getByText('In progress')).toBeInTheDocument();
    unmount();

    at('2026-12-01T03:30:00.000Z');
    renderRoute('/admin/xuat-cong');
    fireEvent.click(await screen.findByRole('button', { name: 'Last month (11/2026)' }));
    const panel = await contents('November 2026');
    expect(within(panel).getByText('Closed')).toBeInTheDocument();
    expect(within(panel).getByText(/Closed on 01\/12\/2026 10:30/)).toBeInTheDocument();
  });

  test('tháng chưa tới báo file trống; tháng sai dạng thì chưa có tháng', async () => {
    at('2026-12-16T05:00:00.000Z');
    setup();
    renderRoute('/admin/xuat-cong');
    fireEvent.change(await monthInput(), { target: { value: '01/2027' } });
    expect(within(await contents('January 2027')).getByText('Not started')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Month (MM/YYYY)'), { target: { value: '01/20' } });
    expect(await contents('No month selected')).toBeInTheDocument();
  });

  test('không tải được lịch nghỉ: không vẽ dải tháng, vẫn xuất được', async () => {
    at('2026-12-16T05:00:00.000Z');
    setup({
      'GET /api/holidays?year=2026': () => json({ error: 'down' }, 500),
      'POST /api/admin/export': () => json(ready('12/2026')),
    });
    renderRoute('/admin/xuat-cong');
    const panel = await contents('December 2026');
    expect(await within(panel).findByText(/Unable to load the holiday calendar/)).toBeInTheDocument();
    expect(within(panel).queryByRole('listitem')).not.toBeInTheDocument();
    submit();
    expect(await screen.findByRole('link', { name: 'Open timesheet for 12/2026' })).toBeInTheDocument();
  });
});

test('không phải Admin hiện 403, không có form', async () => {
  const mock = mockApi({
    'GET /api/me': () => json(memberMe),
  });
  renderRoute('/admin/xuat-cong');
  expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Export timesheet' })).not.toBeInTheDocument();
  expect(callsTo(mock, 'POST /api/admin/export')).toHaveLength(0);
});

test('owner không có hồ sơ cũng nhận 403', async () => {
  mockApi({ 'GET /api/me': () => json(ownerMe) });
  renderRoute('/admin/xuat-cong');
  expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
});

test('nút chọn nhanh Last month điền đúng tháng liền trước', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-15T05:00:00.000Z'));
  setup();
  renderRoute('/admin/xuat-cong');
  expect(await monthInput()).toHaveValue('01/2027');
  fireEvent.click(screen.getByRole('button', { name: 'Last month (12/2026)' }));
  expect(screen.getByLabelText('Month (MM/YYYY)')).toHaveValue('12/2026');
});

describe('Sync Bảng giờ tay', () => {
  const syncMe = meDto('Admin', { timesheetSyncEnabled: true });
  const setupSync = (extra: Parameters<typeof mockApi>[0] = {}) => setup({ 'GET /api/me': () => json(syncMe), ...extra });
  const syncButton = () => screen.findByRole('button', { name: 'Sync now' });

  test('server chưa bật sync Bảng giờ: không có nút', async () => {
    setup();
    renderRoute('/admin/xuat-cong');
    await monthInput();
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
  });

  test('bấm Sync now: gọi API một lần, báo đã bắt đầu và kết quả gửi vào Teams', async () => {
    const mock = setupSync({ 'POST /api/admin/timesheet-sync': () => json({ status: 'started' }, 202) });
    renderRoute('/admin/xuat-cong');
    fireEvent.click(await syncButton());
    expect(await screen.findByText('Timesheet sync started. The result will be posted to the Admin group on Teams.')).toBeInTheDocument();
    expect(callsTo(mock, 'POST /api/admin/timesheet-sync')).toHaveLength(1);
  });

  test('đang có lượt sync chạy: báo lỗi của server', async () => {
    setupSync({
      'POST /api/admin/timesheet-sync': () => json({ error: 'A timesheet sync is already running. Try again when it finishes.' }, 409),
    });
    renderRoute('/admin/xuat-cong');
    fireEvent.click(await syncButton());
    expect(await screen.findByText('A timesheet sync is already running. Try again when it finishes.')).toBeInTheDocument();
  });
});
