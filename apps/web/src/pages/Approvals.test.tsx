import type { ApprovalListDto, MeDto } from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { act } from 'react';
import { callsTo, json, liveEvents, memberMe, mockApi, renderRoute } from '@/test-utils';

afterEach(() => vi.unstubAllGlobals());

const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Trần Thị Admin', role: 'Admin', unit: null },
};

const list: ApprovalListDto = {
  items: [
    { requestId: 'R1', requesterName: 'Nguyễn Văn A', type: 'LATE_GRACE', date: '2026-11-30', shift: 'MORNING' },
    { requestId: 'R/2', requesterName: 'Lê Thị B', type: 'NO_LOGWORK', date: '2026-12-01', shift: null },
  ],
};

test('liệt kê đơn chờ kèm link View', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => json(list) });
  renderRoute('/duyet');
  const table = await screen.findByRole('table', { name: /pending requests/i });
  const rows = within(table).getAllByRole('row');
  // dòng tiêu đề + 2 đơn
  expect(rows).toHaveLength(3);
  expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Requester', 'Request type', 'Date', 'Shift', 'Actions']);
  const first = within(rows[1]!);
  expect(first.getByText('Nguyễn Văn A')).toBeInTheDocument();
  expect(first.getByText('Late grace request')).toBeInTheDocument();
  expect(first.getByText('30/11/2026')).toBeInTheDocument();
  expect(first.getByText('Morning')).toBeInTheDocument();
  expect(first.getByRole('link', { name: /View/ })).toHaveAttribute('href', '/duyet/R1');
  const second = within(rows[2]!);
  expect(second.getByText('Missing logwork explanation')).toBeInTheDocument();
  // Ca trống hiện dấu gạch
  expect(second.getByText('—')).toBeInTheDocument();
  expect(second.getByRole('link', { name: /View/ })).toHaveAttribute('href', '/duyet/R%2F2');
});

test('không có đơn hiện lời nhắn', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => json({ items: [] }) });
  renderRoute('/duyet');
  expect(await screen.findByText('No requests pending your approval.')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('hiện đúng các đơn API trả', async () => {
  const many: ApprovalListDto = {
    items: Array.from({ length: 5 }, (_, i) => ({
      requestId: `R${i}`,
      requesterName: `Người ${i}`,
      type: 'MISSING_PUNCH' as const,
      date: '2026-11-30',
      shift: 'AFTERNOON' as const,
    })),
  };
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => json(many) });
  renderRoute('/duyet');
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('link', { name: /View/ })).toHaveLength(5);
  expect(within(table).getByText('Người 4')).toBeInTheDocument();
});

test('lỗi tải hiện Retry và tải lại được', async () => {
  let n = 0;
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/approvals': () => (++n === 1 ? json({ error: 'Bot error.' }, 500) : json(list)),
  });
  renderRoute('/duyet');
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot error.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('table')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/approvals')).toHaveLength(2);
});

test('đang tải hiện trạng thái đang tải', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => new Promise<Response>(() => undefined) });
  renderRoute('/duyet');
  expect(within(await screen.findByRole('main')).getByRole('status')).toHaveTextContent('Loading');
});

test('người xem không có hồ sơ nhân viên hiện lời nhắn liên hệ HR, không gọi API', async () => {
  const owner: MeDto = { upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };
  const mock = mockApi({ 'GET /api/me': () => json(owner) });
  renderRoute('/duyet');
  expect(await screen.findByText('Account not recognized. Please contact HR.')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/approvals')).toHaveLength(0);
});

test('CEO thấy danh sách đơn chờ như Admin', async () => {
  const ceoMe: MeDto = { ...adminMe, employee: { ...adminMe.employee!, role: 'CEO' } };
  mockApi({ 'GET /api/me': () => json(ceoMe), 'GET /api/approvals': () => json(list) });
  renderRoute('/duyet');
  const table = await screen.findByRole('table', { name: /pending requests/i });
  expect(within(table).getAllByRole('row')).toHaveLength(3);
});

test('Member và Head: trang 403, không gọi API', async () => {
  const viewers = [
    { role: 'Member', can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false } },
    { role: 'Head', can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true } },
  ] as const;
  for (const { role, can } of viewers) {
    const me: MeDto = { ...memberMe, can, employee: { ...memberMe.employee!, role } };
    const mock = mockApi({ 'GET /api/me': () => json(me), 'GET /api/approvals': () => json({ items: [] }) });
    const { unmount } = renderRoute('/duyet');
    expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/approvals')).toHaveLength(0);
    unmount();
    vi.unstubAllGlobals();
  }
});

test('tìm kiếm theo tên và lọc theo loại đơn ngay trên danh sách', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => json(list) });
  renderRoute('/duyet');
  await screen.findByRole('table', { name: /pending requests/i });

  fireEvent.change(screen.getByRole('searchbox', { name: /Search by employee/i }), { target: { value: 'Lê Thị B' } });
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
  expect(within(screen.getByRole('table')).getByText('Lê Thị B')).toBeInTheDocument();

  fireEvent.change(screen.getByRole('searchbox', { name: /Search by employee/i }), { target: { value: 'Không tồn tại' } });
  expect(screen.getByText('No requests match your filter.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
});

test('tín hiệu approvals tải lại ngầm danh sách: đơn mới hiện, đơn Admin khác đã quyết biến mất', async () => {
  let n = 0;
  const later: ApprovalListDto = {
    items: [{ requestId: 'R3', requesterName: 'Phan Văn C', type: 'ABSENT_SHIFT', date: '2026-12-01', shift: 'MORNING' }, list.items[1]!],
  };
  const mock = mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/approvals': () => json(++n === 1 ? list : later) });
  renderRoute('/duyet');
  const table = await screen.findByRole('table', { name: /pending requests/i });
  expect(within(table).getByText('Nguyễn Văn A')).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('approvals');
  });
  expect(await within(table).findByText('Phan Văn C')).toBeInTheDocument();
  expect(within(table).queryByText('Nguyễn Văn A')).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/approvals')).toHaveLength(2);
});
