import type { ActionResultDto, CheckInViewDto, CheckOutViewDto, ViewDto } from '@hr-portal/contract';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast, Toaster } from 'sonner';
import { afterEach, expect, test, vi } from 'vitest';
import { checkInView, checkOutView, doneIn, doneOut } from '@/testing/today';
import { ViewCard } from './ViewCard';

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** `fetch` giả; trả về mock để kiểm body đã gửi. */
function stubFetch(...responses: Response[]) {
  const mock = vi.fn();
  for (const r of responses) mock.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', mock);
  return mock;
}

function postedBody(mock: ReturnType<typeof vi.fn>, call = 0): unknown {
  const init = mock.mock.calls[call]![1] as RequestInit;
  return JSON.parse(init.body as string);
}

const onResult = vi.fn<(r: ActionResultDto) => void>();
const onError = vi.fn<() => void>();

function renderCard(view: ViewDto) {
  onResult.mockClear();
  onError.mockClear();
  return render(<ViewCard view={view} returnTo="/" onResult={onResult} onError={onError} />);
}

/** Dòng chữ (thẻ p) có đúng nội dung, kể cả khi giờ nằm trong thẻ con. */
const line = (text: string) =>
  screen.getByText((_, el) => el instanceof HTMLElement && el.tagName === 'P' && el.textContent === text);

// Thẻ của ngày 30/11/2026; Check-out mặc định là ca chiều.
const checkInCard = (state: CheckInViewDto['state'], over: Partial<CheckInViewDto> = {}): ViewDto => ({
  kind: 'checkIn',
  view: checkInView({ workDate: '2026-11-30', state, ...over }),
});

const checkOutCard = (state: CheckOutViewDto['state'], over: Partial<CheckOutViewDto> = {}): ViewDto => ({
  kind: 'checkOut',
  view: checkOutView({ workDate: '2026-11-30', shift: 'AFTERNOON', state, ...over }),
});

// 01:05Z = 08:05 giờ VN
const IN_AT = '2026-11-30T01:05:00.000Z';
const OUT_AT = '2026-11-30T10:30:00.000Z';

test('bấm Check-in gọi POST /api/actions với workDate của view', async () => {
  const done = checkInCard(doneIn({ inAt: IN_AT }));
  const mock = stubFetch(json({ kind: 'view', view: done } satisfies ActionResultDto));
  renderCard(checkInCard({ kind: 'open' }, { workDate: '2026-11-27' }));
  expect(screen.getByText('Date 27/11/2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByText(/Checked in at/)).toBeInTheDocument();
  expect(mock).toHaveBeenCalledWith('/api/actions', expect.objectContaining({ method: 'POST' }));
  expect(postedBody(mock)).toEqual({
    verb: 'punch',
    personnelId: 'P1',
    workDate: '2026-11-27',
    shift: 'MORNING',
    card: 'CHECK_IN',
    choice: 'confirm',
  });
  expect(onResult).toHaveBeenCalledWith({ kind: 'view', view: done });
  expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
});

test('nút khóa lúc đang gửi', async () => {
  let release: (r: Response) => void = () => undefined;
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((r) => (release = r))));
  renderCard(checkInCard({ kind: 'open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled());
  release(json({ kind: 'message', text: 'Done' }));
  await screen.findByText('Done');
  expect(screen.getByRole('button', { name: 'Check in' })).toBeEnabled();
});

test('kết quả message hiện ngay, thẻ giữ nguyên', async () => {
  stubFetch(json({ kind: 'message', text: 'You have already checked in.' }));
  renderCard(checkInCard({ kind: 'open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('You have already checked in.')).toBeInTheDocument();
});

test('inAt null không hiện Invalid Date', () => {
  renderCard(checkInCard(doneIn({ inAt: null as unknown as string })));
  expect(line('Checked in at —')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('Invalid Date');
});

test('check-in xong: giờ VN, <time> có dateTime', () => {
  renderCard(checkInCard(doneIn({ inAt: IN_AT })));
  expect(line('Checked in at 08:05')).toBeInTheDocument();
  expect(screen.getByText('08:05')).toHaveAttribute('datetime', IN_AT);
});

test('hỏi lý do muộn gửi verb=lateReason', async () => {
  const mock = stubFetch(json({ kind: 'message', text: 'Submitted.' }));
  renderCard(checkInCard(doneIn({ inAt: IN_AT, late: { kind: 'askReason', lateMinutes: 12 } })));
  expect(line('You are 12 minutes late. Enter a reason to request grace from Admin (optional).')).toBeInTheDocument();
  const box = screen.getByLabelText('Reason for being late');
  expect(box).toHaveAttribute('maxlength', '500');
  fireEvent.change(box, { target: { value: 'Kẹt xe' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit reason' }));
  await screen.findByText('Submitted.');
  expect(postedBody(mock)).toEqual({
    verb: 'lateReason',
    personnelId: 'P1',
    workDate: '2026-11-30',
    shift: 'MORNING',
    reason: 'Kẹt xe',
  });
});

test('late ineligible hai lý do', () => {
  const state = (why: 'TOO_LATE' | 'WEEK_USED') => doneIn({ inAt: IN_AT, late: { kind: 'ineligible', lateMinutes: 40, why }, acceptsNote: true });
  const { unmount } = renderCard(checkInCard(state('TOO_LATE')));
  expect(line('You are 40 minutes late. Arrivals 30+ minutes late are not eligible for grace.')).toBeInTheDocument();
  unmount();
  renderCard(checkInCard(state('WEEK_USED')));
  expect(line('You are 40 minutes late. You have already used your weekly grace allowance.')).toBeInTheDocument();
});

test('late graceRequested và reasonSkipped', () => {
  const state = (late: Extract<CheckInViewDto['state'], { kind: 'done' }>['late']) => doneIn({ inAt: IN_AT, late });
  const b = renderCard(checkInCard(state({ kind: 'graceRequested', lateMinutes: 10 })));
  expect(line('You are 10 minutes late. Your reason has been sent to Admin for grace approval.')).toBeInTheDocument();
  b.unmount();
  renderCard(checkInCard(state({ kind: 'reasonSkipped', lateMinutes: 10 })));
  expect(line('You are 10 minutes late. No reason provided, so no grace request was sent.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Reason for being late')).not.toBeInTheDocument();
});

test('check-in xong không có nút Leave early', () => {
  renderCard(checkInCard(doneIn({ inAt: IN_AT })));
  expect(screen.queryByRole('button', { name: 'Leave early' })).not.toBeInTheDocument();
});

test('xác nhận check-out gửi choice=confirm', async () => {
  const mock = stubFetch(json({ kind: 'message', text: 'Ok' }));
  renderCard(checkOutCard({ kind: 'open' }, { shift: 'MORNING' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check out' }));
  await screen.findByText('Ok');
  expect(postedBody(mock)).toEqual({
    verb: 'punch',
    personnelId: 'P1',
    workDate: '2026-11-30',
    shift: 'MORNING',
    card: 'CHECK_OUT',
    choice: 'confirm',
  });
});

test('Out sớm (trước giờ hết ca): huy hiệu "Early", không phải "Open"', () => {
  renderCard(checkOutCard({ kind: 'early', endsAt: OUT_AT }));
  expect(screen.getByText('Early')).toBeInTheDocument();
  expect(screen.queryByText('Open')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check out early' }));
  expect(screen.getByRole('button', { name: 'Check out early' })).toBeDisabled();
});

test('check-out xong: giờ ra, không nút', () => {
  renderCard(checkOutCard(doneOut({ outAt: OUT_AT })));
  expect(line('Checked out at 17:30')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('hết hạn giữ mốc đã ghi, không nút', () => {
  const { unmount } = renderCard(checkInCard({ kind: 'expired', inAt: IN_AT, outAt: OUT_AT }));
  expect(screen.getByText('Not recorded. Ask Admin to add it, or this shift stays incomplete.')).toBeInTheDocument();
  expect(line('Checked in at 08:05')).toBeInTheDocument();
  expect(line('Left early at 17:30')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  unmount();
  renderCard(checkOutCard({ kind: 'expired', outAt: OUT_AT }));
  expect(screen.getByText('Not recorded. Ask Admin to add it, or this shift stays incomplete.')).toBeInTheDocument();
  expect(line('Checked out at 17:30')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('hết hạn không có mốc thì chỉ có câu hết hạn', () => {
  renderCard(checkInCard({ kind: 'expired', inAt: null, outAt: null }));
  expect(screen.getByText('Not recorded. Ask Admin to add it, or this shift stays incomplete.')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('Checked in at');
});

test('lỗi gửi hiện alert', async () => {
  stubFetch(json({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' }, 500));
  renderCard(checkInCard({ kind: 'open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot encountered an error processing your action. Please try again in a few minutes.');
  expect(onResult).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Check in' })).toBeEnabled();
});

test('bấm lần hai khi lần đầu còn đang gửi thì chỉ có một request', async () => {
  let release: (r: Response) => void = () => undefined;
  const mock = vi.fn().mockReturnValue(new Promise<Response>((r) => (release = r)));
  vi.stubGlobal('fetch', mock);
  renderCard(checkInCard({ kind: 'open' }));
  const button = screen.getByRole('button', { name: 'Check in' });
  // Hai click liền nhau trước khi React kịp vẽ lại nút bị khóa (fireEvent bọc act nên vẽ lại giữa hai lần).
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  release(json({ kind: 'message', text: 'Done' }));
  await screen.findByText('Done');
  expect(mock).toHaveBeenCalledTimes(1);
});

test('lỗi mạng hiện alert lỗi và toast lỗi', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  onError.mockClear();
  const { container } = render(
    <>
      <ViewCard view={checkInCard({ kind: 'open' })} returnTo="/" onResult={onResult} onError={onError} />
      <Toaster />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  const toasts = await waitFor(() => {
    const list = container.querySelector('[data-sonner-toaster]');
    expect(list).not.toBeNull();
    return list as HTMLElement;
  });
  expect(await within(toasts).findByText('Failed to fetch')).toBeInTheDocument();
  expect(container.querySelector('[data-sonner-toast]')).toHaveAttribute('data-type', 'error');
  expect(screen.getAllByRole('alert').some((a) => a.textContent === 'Failed to fetch')).toBe(true);
  expect(onError).toHaveBeenCalledTimes(1);
  toast.dismiss();
});

test('bấm mốc xong: toast ghi rõ mốc và giờ, focus ở lại thẻ', async () => {
  stubFetch(json({ kind: 'view', view: checkInCard(doneIn({ inAt: IN_AT })) } satisfies ActionResultDto));
  const { container } = render(
    <>
      <ViewCard view={checkInCard({ kind: 'open' })} returnTo="/" onResult={onResult} />
      <Toaster />
    </>,
  );
  const button = screen.getByRole('button', { name: 'Check in' });
  button.focus();
  fireEvent.click(button);
  expect(await screen.findByText('Morning Check-in recorded at 08:05.')).toBeInTheDocument();
  expect(document.activeElement).not.toBe(document.body);
  expect(container.firstElementChild).toHaveFocus();
  toast.dismiss();
});

test('trong panel ca: lỗi hiện tại chỗ, không lặp ở toast', async () => {
  stubFetch(json({ error: 'Server did not respond.' }, 500));
  const { container } = render(
    <>
      <ViewCard view={checkOutCard({ kind: 'open' })} returnTo="/" onResult={onResult} inPanel />
      <Toaster />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Check out' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Server did not respond.');
  expect(container.querySelector('[data-sonner-toast]')).toBeNull();
});

test('verb lạ hiện thẻ không hợp lệ', async () => {
  stubFetch(json({ error: 'This card is invalid or no longer usable.' }, 400));
  renderCard(checkInCard({ kind: 'open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This card is invalid or no longer usable.');
});

test('đổi view từ ngoài (tải lại) thay cho kết quả đã giữ', async () => {
  const done = checkInCard(doneIn({ inAt: IN_AT }));
  stubFetch(json({ kind: 'view', view: done } satisfies ActionResultDto));
  const open = checkInCard({ kind: 'open' });
  const { rerender } = renderCard(open);
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  await screen.findByText(/Checked in at/);
  const expired = checkInCard({ kind: 'expired', inAt: IN_AT, outAt: null });
  rerender(<ViewCard view={expired} returnTo="/" onResult={onResult} />);
  expect(screen.getByText('Not recorded. Ask Admin to add it, or this shift stays incomplete.')).toBeInTheDocument();
});

test('notice', () => {
  renderCard({ kind: 'notice', title: 'Notice', lines: ['Line one', 'Line two'] });
  expect(screen.getByText('Notice')).toBeInTheDocument();
  expect(screen.getByText('Line one')).toBeInTheDocument();
  expect(screen.getByText('Line two')).toBeInTheDocument();
});

test('exportReady hiện link file', () => {
  renderCard({ kind: 'exportReady', month: '11/2026', url: 'https://x.vn/f.xlsx' });
  expect(screen.getByRole('link', { name: 'Open timesheet for 11/2026' })).toHaveAttribute('href', 'https://x.vn/f.xlsx');
});

