import type { LateReminderLineDto, LateReminderMonthDto, LateReminderPersonDto, LateReminderPreviewDto } from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { callsTo, json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, memberMe } from '@/testing/me';

const PAGE = '/admin/nhac-di-muon';
const MONTH = '/api/admin/late-reminders/2026-12';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-31T05:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const line = (over: Partial<LateReminderLineDto> = {}): LateReminderLineDto => ({
  date: '2026-12-08',
  shift: 'MORNING',
  checkIn: '2026-12-08T01:22:00.000Z',
  lateMinutes: 22,
  grace: 'none',
  ...over,
});

const person = (over: Partial<LateReminderPersonDto> = {}): LateReminderPersonDto => ({
  personnelId: 'TNM001',
  fullName: 'Nguyễn Văn A',
  unit: 'Ocean',
  email: 'a@x.vn',
  cc: [{ fullName: 'Phạm Head Ocean', email: 'head@x.vn' }],
  graceWaiting: false,
  lines: [line()],
  ...over,
});

const month = (people: LateReminderPersonDto[], over: Partial<LateReminderMonthDto> = {}): LateReminderMonthDto => ({
  month: '2026-12',
  onTimeWindowMinutes: 15,
  people,
  ...over,
});

const setup = (people: LateReminderPersonDto[], extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({ 'GET /api/me': () => json(adminMe), [`GET ${MONTH}`]: () => json(month(people)), ...extra });

const panel = (name: string) => screen.findByRole('region', { name });
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent);

test('mỗi người có mọi lần đi muộn: ngày, ca, giờ In, phút muộn, ân hạn đã duyệt hay đang chờ, và người được CC', async () => {
  setup([
    person({
      graceWaiting: true,
      lines: [
        line({ grace: 'approved' }),
        line({ date: '2026-12-09', shift: 'AFTERNOON', checkIn: '2026-12-09T06:35:00.000Z', lateMinutes: 5 }),
        line({ date: '2026-12-10', checkIn: '2026-12-10T01:18:00.000Z', lateMinutes: 18, grace: 'pending' }),
      ],
    }),
  ]);
  renderRoute(PAGE);

  const a = await panel('Nguyễn Văn A');
  expect(within(a).getByText('CC Phạm Head Ocean')).toBeInTheDocument();
  const [, ...rows] = within(a).getAllByRole('row');
  expect(rows.map(cells)).toEqual([
    ['08/12/2026', 'Morning', '08:22', '22 min', 'Approved'],
    ['09/12/2026', 'Afternoon', '13:35', '5 min', '—'],
    ['10/12/2026', 'Morning', '08:18', '18 min', 'Pending'],
  ]);
});

test('người có đơn ân hạn đang chờ có cảnh báo kèm link sang Approvals; người khác thì không', async () => {
  setup([person({ graceWaiting: true, lines: [line({ grace: 'pending' })] }), person({ personnelId: 'TNM002', fullName: 'Trần Thị B' })]);
  renderRoute(PAGE);

  const waiting = await panel('Nguyễn Văn A');
  expect(within(waiting).getByText(/grace request is still pending/i)).toBeInTheDocument();
  expect(within(waiting).getByRole('link', { name: 'Approvals' })).toHaveAttribute('href', '/duyet');
  expect(within(await panel('Trần Thị B')).queryByText(/grace request/i)).not.toBeInTheDocument();
});

test('không có người CC thì ghi No CC', async () => {
  setup([person({ unit: null, cc: [] })]);
  renderRoute(PAGE);
  expect(within(await panel('Nguyễn Văn A')).getByText('No CC')).toBeInTheDocument();
});

describe('xem trước mail', () => {
  const PREVIEW = `GET ${MONTH}/TNM001/preview`;
  const mail = (over: Partial<LateReminderPreviewDto> = {}): LateReminderPreviewDto => ({
    to: { fullName: 'Nguyễn Văn A', email: 'a@x.vn' },
    cc: [{ fullName: 'Phạm Head Ocean', email: 'head@x.vn' }],
    subject: 'Tiêu đề của server',
    html: '<p>Nội dung của server</p>',
    ...over,
  });
  const open = async () => {
    renderRoute(PAGE);
    fireEvent.click(within(await panel('Nguyễn Văn A')).getByRole('button', { name: 'Preview mail' }));
    return screen.findByRole('dialog', { name: 'Mail to Nguyễn Văn A' });
  };

  test('có người nhận, CC, tiêu đề và nội dung server dựng; nội dung nằm trong iframe không có quyền gì', async () => {
    const mock = setup([person()], { [PREVIEW]: () => json(mail()) });
    const dialog = await open();
    expect(await within(dialog).findByText('Nguyễn Văn A <a@x.vn>')).toBeInTheDocument();
    expect(within(dialog).getByText('Phạm Head Ocean <head@x.vn>')).toBeInTheDocument();
    expect(within(dialog).getByText('Tiêu đề của server')).toBeInTheDocument();
    const frame = within(dialog).getByTitle('Mail content');
    expect(frame).toHaveAttribute('srcdoc', '<p>Nội dung của server</p>');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(callsTo(mock, PREVIEW)).toHaveLength(1);
  });

  test('không có CC thì ghi No CC', async () => {
    setup([person({ cc: [] })], { [PREVIEW]: () => json(mail({ cc: [] })) });
    expect(await within(await open()).findByText('No CC')).toBeInTheDocument();
  });

  test('người không còn đủ điều kiện: hiện lý do của server, không có nội dung mail', async () => {
    setup([person()], { [PREVIEW]: () => json({ error: 'Nguyễn Văn A has no shift more than 15 minutes late in 12/2026.' }, 404) });
    const dialog = await open();
    expect(await within(dialog).findByText(/has no shift more than 15 minutes late/)).toBeInTheDocument();
    expect(within(dialog).queryByTitle('Mail content')).not.toBeInTheDocument();
  });
});

test('không ai đủ điều kiện: trang ghi rõ tháng và ngưỡng', async () => {
  setup([]);
  renderRoute(PAGE);
  expect(await screen.findByText('Nobody to remind in 12/2026')).toBeInTheDocument();
  expect(screen.getByText(/more than 15 minutes late/)).toBeInTheDocument();
});

test('mặc định tháng hiện tại, lùi được về tháng trước và quay lại; không đi quá tháng hiện tại', async () => {
  const mock = setup([], { 'GET /api/admin/late-reminders/2026-11': () => json(month([person()], { month: '2026-11' })) });
  renderRoute(PAGE);
  await screen.findByText('Nobody to remind in 12/2026');
  expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  expect(screen.queryByRole('link', { name: 'This month' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('link', { name: 'Previous month' }));
  await panel('Nguyễn Văn A');
  expect(screen.getByText('11/2026')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/admin/late-reminders/2026-11')).toHaveLength(1);

  fireEvent.click(screen.getByRole('link', { name: 'This month' }));
  await screen.findByText('Nobody to remind in 12/2026');
});

test('tháng trên địa chỉ được mở lại, kể cả qua năm trước; sai dạng hoặc sau tháng hiện tại thì về tháng hiện tại', async () => {
  setup([], { 'GET /api/admin/late-reminders/2026-01': () => json(month([], { month: '2026-01' })) });
  const first = renderRoute(`${PAGE}?month=2026-01`);
  await screen.findByText('Nobody to remind in 01/2026');
  expect(screen.getByRole('link', { name: 'Previous month' })).toHaveAttribute('href', `${PAGE}?month=2025-12`);
  first.unmount();

  for (const bad of ['2026-13', 'abc', '2027-01', '0000-01']) {
    const view = renderRoute(`${PAGE}?month=${bad}`);
    await screen.findByText('Nobody to remind in 12/2026');
    view.unmount();
  }
});

test('tháng trống đã qua: câu mô tả không gọi đó là tháng này', async () => {
  setup([], { 'GET /api/admin/late-reminders/2026-11': () => json(month([], { month: '2026-11' })) });
  renderRoute(`${PAGE}?month=2026-11`);
  await screen.findByText('Nobody to remind in 11/2026');
  expect(screen.getByText('No one has a shift more than 15 minutes late.')).toBeInTheDocument();
});

test('lỗi tải: hiện câu của server và Retry tải lại được', async () => {
  let failed = false;
  setup([], {
    [`GET ${MONTH}`]: () => {
      if (failed) return json(month([]));
      failed = true;
      return json({ error: 'Something broke.' }, 500);
    },
  });
  renderRoute(PAGE);
  expect(await screen.findByText('Something broke.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Nobody to remind in 12/2026')).toBeInTheDocument();
});

test.each([
  ['Member', memberMe],
  ['Head', headMe],
])('%s: không có trong menu, vào thẳng địa chỉ thì bị từ chối và không gọi API', async (_role, me) => {
  const mock = mockApi({ 'GET /api/me': () => json(me) });
  renderRoute(PAGE);
  expect(await screen.findByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).queryByRole('link', { name: 'Late reminders' })).not.toBeInTheDocument();
  expect(callsTo(mock, `GET ${MONTH}`)).toHaveLength(0);
});

test('Admin thấy Late reminders trong nhóm HR Admin của menu, kèm breadcrumb', async () => {
  setup([]);
  renderRoute(PAGE);
  await screen.findByRole('heading', { level: 1, name: 'Late reminders' });
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  const group = within(nav).getByText('HR Admin').closest('[data-sidebar="group"]') as HTMLElement;
  expect(within(group).getByRole('link', { name: 'Late reminders' })).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Late reminders')).toBeInTheDocument();
});
