import type { ActionResultDto, ApprovalViewDto, HrRequestDto, MeDto, ViewDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { act } from 'react';
import { bodyOf, callsTo, json, liveEvents, mainButtons, mockApi, renderRoute } from '@/test-utils';

afterEach(() => vi.unstubAllGlobals());

const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Trần Thị Admin', role: 'Admin', unit: null },
};

const PATH = '/duyet/R1';
const GET = 'GET /api/approvals/R1';

// 02:15Z = 09:15 giờ VN
const request = (over: Partial<HrRequestDto> = {}): HrRequestDto => ({
  requestId: 'R1',
  type: 'LATE_GRACE',
  personnelId: 'P1',
  workDate: '2026-11-30',
  shift: 'MORNING',
  reason: 'Kẹt xe',
  note: null,
  status: 'OPEN',
  approver: 'A1',
  decidedBy: null,
  decidedAt: null,
  submitDeadline: null,
  createdAt: '2026-11-30T01:00:00.000Z',
  version: 3,
  absence: null,
  ...over,
});

const approval = (
  state: ApprovalViewDto['state'] = { kind: 'pending', approveBlocked: null, heldBy: null },
  over: Partial<ApprovalViewDto> = {},
  req: Partial<HrRequestDto> = {},
): ViewDto => ({
  kind: 'approval',
  view: {
    request: request(req),
    requester: { personnelId: 'P1', fullName: 'Nguyễn Văn A', unit: 'Dev' },
    punches: {
      inMorning: '2026-11-30T02:15:00.000Z',
      outMorning: null,
      inAfternoon: null,
      outAfternoon: null,
    },
    state,
    ...over,
  },
});

const setup = (view: ViewDto, extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({ 'GET /api/me': () => json(adminMe), [GET]: () => json(view), ...extra });

const result = (view: ViewDto): ActionResultDto => ({ kind: 'view', view });
const decided = (status: 'ACCEPTED' | 'REJECTED', over: Partial<Extract<ApprovalViewDto['state'], { kind: 'decided' }>> = {}) =>
  approval({ kind: 'decided', status, decidedByName: 'Trần Thị Admin', decidedAt: '2026-11-30T03:30:00.000Z', canReopen: false, ...over });

test('hiện tóm tắt đơn', async () => {
  setup(approval(undefined, {}, { shift: 'MORNING' }));
  renderRoute(PATH);
  expect(await screen.findByText('Late grace request')).toBeInTheDocument();
  const main = within(screen.getByRole('main'));
  expect(main.getByText('Requester').nextElementSibling).toHaveTextContent('Nguyễn Văn A (P1) · Dev');
  expect(main.getByText('Date').nextElementSibling).toHaveTextContent('30/11/2026');
  expect(main.getByText('Shift').nextElementSibling).toHaveTextContent('Morning');
  expect(main.getByText('Reason').nextElementSibling).toHaveTextContent('Kẹt xe');
});

test('lý do trống hiện dấu gạch và không ca thì ẩn dòng', async () => {
  setup(approval(undefined, {}, { reason: '', shift: null }));
  renderRoute(PATH);
  const main = within(await screen.findByRole('main'));
  expect((await main.findByText('Reason')).nextElementSibling).toHaveTextContent('—');
  expect(main.queryByText('Shift')).not.toBeInTheDocument();
});

test('hiện ghi chú và các mốc', async () => {
  setup(approval(undefined, {}, { type: 'MISSING_PUNCH', note: 'Làm cuối tuần' }));
  renderRoute(PATH);
  const main = within(await screen.findByRole('main'));
  expect(await main.findByRole('heading', { level: 2, name: 'Missing punch explanation' })).toBeInTheDocument();
  expect(main.getByText('Note').nextElementSibling).toHaveTextContent('Làm cuối tuần');
  expect(main.getByText('Morning In').nextElementSibling).toHaveTextContent('09:15');
  expect(main.getByText('Morning Out').nextElementSibling).toHaveTextContent('—');
  expect(main.getByText('Afternoon In').nextElementSibling).toHaveTextContent('—');
  expect(main.getByText('Afternoon Out').nextElementSibling).toHaveTextContent('—');
});

test('chưa có bản ghi chấm công', async () => {
  setup(approval(undefined, { punches: null }));
  renderRoute(PATH);
  const main = within(await screen.findByRole('main'));
  expect((await main.findByText('Punches')).nextElementSibling).toHaveTextContent('No attendance record yet');
  expect(main.queryByText('Morning In')).not.toBeInTheDocument();
  expect(main.getByText('Note').nextElementSibling).toHaveTextContent('—');
});

test('Accept gọi POST /api/actions đúng body và hiện trạng thái đã duyệt, không còn nút', async () => {
  const mock = setup(approval(), { 'POST /api/actions': () => json(result(decided('ACCEPTED'))) });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Accepted by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'decide',
    requestId: 'R1',
    decision: 'approve',
    note: '',
    from: 'approval',
    version: '3',
  });
  expect(mainButtons()).toHaveLength(0);
});

test('từ chối gửi decision=reject kèm note', async () => {
  const mock = setup(approval(), { 'POST /api/actions': () => json(result(decided('REJECTED'))) });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
  const dialog = await screen.findByRole('dialog');
  const note = within(dialog).getByLabelText('Rejection note (optional)');
  expect(note).toHaveAttribute('maxlength', '500');
  fireEvent.change(note, { target: { value: 'Thiếu minh chứng' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm rejection' }));
  expect(await screen.findByText('Rejected by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'decide',
    requestId: 'R1',
    decision: 'reject',
    note: 'Thiếu minh chứng',
    from: 'approval',
    version: '3',
  });
  expect(mainButtons()).toHaveLength(0);
});

test('từ chối không ghi chú vẫn gửi được (ghi chú không bắt buộc)', async () => {
  const mock = setup(approval(), { 'POST /api/actions': () => json(result(decided('REJECTED'))) });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm rejection' }));
  await screen.findByText('Rejected by Trần Thị Admin at 10:30');
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toMatchObject({ decision: 'reject', note: '' });
});

test('hủy hộp từ chối thì không gửi gì', async () => {
  const mock = setup(approval());
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);
  expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
});

test('WEEK_USED khóa nút Accept, hiện cảnh báo, Pending và Reject vẫn bấm được', async () => {
  setup(approval({ kind: 'pending', approveBlocked: 'WEEK_USED', heldBy: null }));
  renderRoute(PATH);
  expect(await screen.findByRole('button', { name: 'Accept' })).toBeDisabled();
  expect(screen.getByText('Grace has already been used this week, so this cannot be accepted. You can still reject it.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pending' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
});

test('đơn decided hiện trạng thái, không còn nút', async () => {
  setup(decided('ACCEPTED'));
  renderRoute(PATH);
  expect(await screen.findByText('Accepted by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('đơn do người khác duyệt lúc mở trang: kết quả POST hiện trạng thái trả về, không giả định còn chờ', async () => {
  setup(approval(), {
    'POST /api/actions': () => json(result(decided('REJECTED', { decidedByName: 'Phạm Văn Khác' }))),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  // Chính người bấm Approve, nhưng đơn đã bị người khác từ chối trước đó.
  expect(await screen.findByText('Rejected by Phạm Văn Khác at 10:30')).toBeInTheDocument();
  expect(screen.queryByText(/Accepted by/)).not.toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('retry hiện nút thử lại và gửi lại decision=approve', async () => {
  const mock = setup(approval(), {
    'POST /api/actions': (() => {
      let n = 0;
      return () => json(result(n++ === 0 ? decided('ACCEPTED', { retry: true }) : decided('ACCEPTED')));
    })(),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Failed to update attendance record; click again to retry.')).toBeInTheDocument();
  expect(screen.getByText('Accepted by Trần Thị Admin at 10:30')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry update' }));
  await waitFor(() => expect(screen.queryByText('Failed to update attendance record; click again to retry.')).not.toBeInTheDocument());
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(2);
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[1]!)).toEqual({
    verb: 'decide',
    requestId: 'R1',
    decision: 'approve',
    note: '',
    from: 'approval',
    version: '3',
  });
  expect(mainButtons()).toHaveLength(0);
});

test('forbidden không có nút', async () => {
  setup(approval({ kind: 'forbidden' }));
  renderRoute(PATH);
  expect(await screen.findByText('You do not have permission to decide on this request.')).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('404 vào trang không tìm thấy', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), [GET]: () => json({ error: 'Not found.' }, 404) });
  renderRoute(PATH);
  expect(await screen.findByText('Page not found.')).toBeInTheDocument();
});

test('lỗi tải khác hiện Retry', async () => {
  let n = 0;
  mockApi({
    'GET /api/me': () => json(adminMe),
    [GET]: () => (++n === 1 ? json({ error: 'Bot error.' }, 500) : json(approval())),
  });
  renderRoute(PATH);
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot error.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
});

test('mã đơn được encode trong đường dẫn API', async () => {
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/approvals/R%2F2': () => json(approval(undefined, {}, { requestId: 'R/2' })),
  });
  renderRoute('/duyet/R%2F2');
  await screen.findByRole('button', { name: 'Accept' });
  expect(callsTo(mock, 'GET /api/approvals/R%2F2')).toHaveLength(1);
});

test('người xem không có hồ sơ nhân viên hiện lời nhắn liên hệ HR, không gọi API', async () => {
  const mock = mockApi({ 'GET /api/me': () => json({ upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null } satisfies MeDto) });
  renderRoute(PATH);
  expect(await screen.findByText('Account not recognized. Please contact HR.')).toBeInTheDocument();
  expect(callsTo(mock, GET)).toHaveLength(0);
});

test('kết quả message hiện ngay và tải lại đơn (đơn có thể đã đổi)', async () => {
  let n = 0;
  const mock = setup(approval(), {
    [GET]: () => json(++n === 1 ? approval() : decided('ACCEPTED', { decidedByName: 'Phạm Văn Khác' })),
    'POST /api/actions': () => json({ kind: 'message', text: 'You do not have permission to decide on this request.' } satisfies ActionResultDto),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Accepted by Phạm Văn Khác at 10:30')).toBeInTheDocument();
  expect(within(screen.getByRole('main')).getByText('You do not have permission to decide on this request.')).toBeInTheDocument();
  expect(callsTo(mock, GET)).toHaveLength(2);
});

test('lỗi khi gửi vẫn tải lại đơn (server có thể đã ghi) và giữ alert lỗi', async () => {
  let n = 0;
  const mock = setup(approval(), {
    [GET]: () => json(++n === 1 ? approval() : decided('ACCEPTED')),
    'POST /api/actions': () => json({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' }, 500),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Accepted by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Bot encountered an error processing your action');
  expect(callsTo(mock, GET)).toHaveLength(2);
  expect(mainButtons()).toHaveLength(0);
});

test('mốc hoặc giờ quyết null/sai không hiện Invalid Date', async () => {
  setup(
    approval(
      { kind: 'decided', status: 'ACCEPTED', decidedByName: 'Trần Thị Admin', decidedAt: 'không phải ngày', canReopen: false },
      { punches: { inMorning: null, outMorning: 'hỏng', inAfternoon: null, outAfternoon: null } },
    ),
  );
  renderRoute(PATH);
  expect(await screen.findByText('Accepted by Trần Thị Admin at —')).toBeInTheDocument();
  expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument();
});

test('Pending gửi decision=pending và đơn vẫn mở, hiện người để Pending', async () => {
  const held = approval({ kind: 'pending', approveBlocked: null, heldBy: { name: 'Trần Thị Admin', at: '2026-11-30T03:30:00.000Z' } }, {}, { status: 'PENDING', version: 4 });
  const mock = setup(approval(), { 'POST /api/actions': () => json(result(held)) });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Pending' }));
  expect(await screen.findByText('Pending by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'decide',
    requestId: 'R1',
    decision: 'pending',
    note: '',
    from: 'approval',
    version: '3',
  });
  // Đơn Pending vẫn quyết được tiếp, gửi kèm phiên bản mới.
  expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
});

test('Admin kia đã quyết: hiện "Already decided by …" và tải lại đơn', async () => {
  let n = 0;
  setup(approval(), {
    [GET]: () => json(++n === 1 ? approval() : decided('ACCEPTED', { decidedByName: 'Phạm Admin Khác' })),
    'POST /api/actions': () => json({ kind: 'message', text: 'Already decided by Phạm Admin Khác at 10:30 (Accepted).' } satisfies ActionResultDto),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm rejection' }));
  expect(await screen.findByText('Accepted by Phạm Admin Khác at 10:30')).toBeInTheDocument();
  expect(within(screen.getByRole('main')).getByText('Already decided by Phạm Admin Khác at 10:30 (Accepted).')).toBeInTheDocument();
});

test('mở lại: bắt buộc lý do, gửi verb reopen kèm phiên bản, đơn về mở', async () => {
  const mock = setup(decided('ACCEPTED', { canReopen: true }), { 'POST /api/actions': () => json(result(approval(undefined, {}, { version: 4 }))) });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Confirm reopen' });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: '   ' } });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Nhân viên gửi thêm bằng chứng' } });
  fireEvent.click(confirm);
  expect(await screen.findByRole('button', { name: 'Accept' })).toBeEnabled();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'reopen',
    requestId: 'R1',
    reason: 'Nhân viên gửi thêm bằng chứng',
    version: '3',
  });
});

test('đơn đã quyết mà người xem không mở lại được: không có nút Reopen', async () => {
  setup(decided('REJECTED', { canReopen: false }));
  renderRoute(PATH);
  await screen.findByText('Rejected by Trần Thị Admin at 10:30');
  expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
});

test('ca vắng ca sáng: chọn KL, Full day, vi phạm nội quy rồi Confirm gửi decideAbsence; có nút chấm hộ đúng người, ngày, mốc', async () => {
  const absentView = approval(undefined, {}, { type: 'ABSENT_SHIFT', reason: '' });
  const decidedView = approval(
    { kind: 'decided', status: 'ACCEPTED', decidedByName: 'Trần Thị Admin', decidedAt: '2026-11-30T03:30:00.000Z', canReopen: true },
    {},
    { type: 'ABSENT_SHIFT', status: 'ACCEPTED', absence: { code: 'KL', fullDay: true, ruleBreach: true } },
  );
  const mock = setup(absentView, { 'POST /api/actions': () => json(result(decidedView)) });
  renderRoute(PATH);
  const main = within(await screen.findByRole('main'));
  expect(await main.findByRole('link', { name: 'Proxy punch' })).toHaveAttribute(
    'href',
    '/admin/cham-ho?personnelId=P1&workDate=2026-11-30&slot=inMorning',
  );
  expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: /Unpaid leave \(KL\)/ }));
  fireEvent.click(screen.getByRole('radio', { name: 'Full day' }));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Unpaid leave (KL), full day, time-rule breach by Trần Thị Admin at 10:30')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'decideAbsence',
    requestId: 'R1',
    decision: 'KL',
    fullDay: 'true',
    ruleBreach: 'true',
    version: '3',
  });
});

test('Admin khác quyết đơn đang mở: tín hiệu approvals tải lại ngầm, hiện đã quyết và hết nút', async () => {
  let n = 0;
  const mock = mockApi({
    'GET /api/me': () => json(adminMe),
    [GET]: () => json(++n === 1 ? approval() : decided('REJECTED', { decidedByName: 'Phạm Văn Khác' })),
  });
  renderRoute(PATH);
  expect(await screen.findByRole('button', { name: 'Accept' })).toBeEnabled();
  act(() => {
    liveEvents().open();
    liveEvents().emit('approvals');
  });
  expect(await screen.findByText('Rejected by Phạm Văn Khác at 10:30')).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
  expect(callsTo(mock, 'GET /api/approvals/R1')).toHaveLength(2);
});

test('vừa quyết mà cập nhật chấm công lỗi: tín hiệu approvals dội lại không làm mất nút thử lại', async () => {
  let n = 0;
  mockApi({
    'GET /api/me': () => json(adminMe),
    [GET]: () => json(++n === 1 ? approval() : decided('ACCEPTED')),
    'POST /api/actions': () => json(result(decided('ACCEPTED', { retry: true }))),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Failed to update attendance record; click again to retry.')).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('approvals');
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.getByText('Failed to update attendance record; click again to retry.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry update' })).toBeEnabled();
});

test('tín hiệu approvals của chính lượt quyết về trước kết quả POST: vẫn giữ nút thử lại', async () => {
  let n = 0;
  let answer!: (r: Response) => void;
  mockApi({
    'GET /api/me': () => json(adminMe),
    [GET]: () => json(++n === 1 ? approval() : decided('ACCEPTED')),
    'POST /api/actions': () => new Promise<Response>((resolve) => (answer = resolve)),
  });
  renderRoute(PATH);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  act(() => {
    liveEvents().open();
    liveEvents().emit('approvals');
  });
  expect(await screen.findByText('Accepted by Trần Thị Admin at 10:30')).toBeInTheDocument();
  act(() => answer(json(result(decided('ACCEPTED', { retry: true })))));
  expect(await screen.findByText('Failed to update attendance record; click again to retry.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry update' })).toBeEnabled();
});
