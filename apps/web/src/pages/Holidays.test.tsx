import type { HolidayDto, MeDto } from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

const PATH = '/admin/ngay-le';
const adminMe: MeDto = { upn: 'a@x.vn', isOwner: false, employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null } };
const ownerMe: MeDto = { upn: 'o@x.vn', isOwner: true, employee: null };

const day = (date: string, name: string, editable = true): HolidayDto => ({ date, name, editable });

beforeEach(() => {
  // 09/12/2026 12:00 giờ VN.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(years: Record<string, HolidayDto[]>, me: MeDto = adminMe) {
  const handlers = Object.fromEntries(Object.entries(years).map(([y, list]) => [`GET /api/holidays?year=${y}`, () => json(list)]));
  return mockApi({ 'GET /api/me': () => json(me), ...handlers });
}

const table = () => screen.findByRole('region', { name: 'Holiday list' });
const rowOf = async (text: string) => within(await table()).getByText(text).closest('tr') as HTMLElement;

test('mở ở năm hiện tại; ngày liền nhau cùng tên gộp một dòng có khoảng ngày và số ngày', async () => {
  const mock = setup({
    '2026': [
      day('2026-04-30', 'Giải phóng miền Nam', false),
      day('2026-05-01', 'Giải phóng miền Nam', false),
      day('2026-12-31', 'Tất niên'),
    ],
  });
  renderRoute(PATH);
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]!).getByText('30/04/2026 – 01/05/2026')).toBeInTheDocument();
  expect(within(rows[1]!).getByText('2 days')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('31/12/2026')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('1 day')).toBeInTheDocument();
  expect(screen.getByText('2026')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/holidays?year=2026')).toHaveLength(1);
});

test('cùng tên nhưng có khoảng trống giữa các ngày: hai dòng', async () => {
  setup({ '2026': [day('2026-12-29', 'Nghỉ công ty'), day('2026-12-31', 'Nghỉ công ty')] });
  renderRoute(PATH);
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]!).getByText('29/12/2026')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('31/12/2026')).toBeInTheDocument();
});

test('dòng nhiều ngày mở ra liệt kê từng ngày; dòng một ngày không có nút mở', async () => {
  setup({ '2026': [day('2026-12-28', 'Tết'), day('2026-12-29', 'Tết'), day('2026-12-30', 'Tết'), day('2026-12-31', 'Tất niên')] });
  renderRoute(PATH);
  const toggle = within(await rowOf('Tết')).getByRole('button', { name: 'Show days of Tết' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Monday, 28/12/2026')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const d of ['Monday, 28/12/2026', 'Tuesday, 29/12/2026', 'Wednesday, 30/12/2026']) expect(screen.getByText(d)).toBeInTheDocument();
  expect(within(await rowOf('Tất niên')).queryByRole('button')).not.toBeInTheDocument();
});

test('đổi năm tải Ngày lễ của năm đó', async () => {
  const mock = setup({ '2026': [day('2026-12-31', 'Tất niên')], '2027': [day('2027-01-01', 'Tết Dương lịch')], '2025': [] });
  renderRoute(PATH);
  await rowOf('Tất niên');
  fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
  expect(await rowOf('Tết Dương lịch')).toBeInTheDocument();
  expect(screen.queryByText('Tất niên')).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/holidays?year=2027')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
  fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
  expect(await screen.findByText('No holidays in 2025')).toBeInTheDocument();
});

test('năm không có Ngày lễ: EmptyState', async () => {
  setup({ '2026': [] });
  renderRoute(PATH);
  expect(await screen.findByText('No holidays in 2026')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Holiday list' })).not.toBeInTheDocument();
});

test('dòng ngoài khung sửa được ghi Read-only kèm lý do; dòng còn sửa được thì không', async () => {
  setup({ '2026': [day('2026-09-02', 'Quốc khánh', false), day('2026-12-31', 'Tất niên')] });
  renderRoute(PATH);
  const locked = await rowOf('Quốc khánh');
  expect(within(locked).getByText('Read-only')).toBeInTheDocument();
  expect(within(locked).getByText('Before the previous month. Attendance for these days is no longer recomputed.')).toBeInTheDocument();
  expect(within(await rowOf('Tất niên')).queryByText('Read-only')).not.toBeInTheDocument();
});

test('owner không có hồ sơ vào được', async () => {
  setup({ '2026': [day('2026-12-31', 'Tất niên')] }, ownerMe);
  renderRoute(PATH);
  expect(await table()).toBeInTheDocument();
});

test.each([
  ['Member', memberMe],
  ['Head', { ...memberMe, employee: { ...memberMe.employee!, role: 'Head' } }],
  ['CEO', { ...memberMe, employee: { ...memberMe.employee!, role: 'CEO' } }],
] satisfies [string, MeDto][])('%s nhận 403, không gọi API Ngày lễ', async (_role, me) => {
  const mock = setup({}, me);
  renderRoute(PATH);
  expect(await screen.findByText('Only owner and Admin can access this page.')).toBeInTheDocument();
  expect(mock.mock.calls.filter(([url]) => typeof url === 'string' && url.startsWith('/api/holidays'))).toHaveLength(0);
});
