import type {
  ActionResultDto,
  ApprovalListItemDto,
  CheckInViewDto,
  CheckOutViewDto,
  LogworkEditorDto,
  MeDto,
  TodayDto,
  TodayPunchDto,
} from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import { toast } from 'sonner';
import { bodyOf, callsTo, json, liveEvents, mainButtons, mockApi, onDesktop, renderRoute } from '@/test-utils';
import { logworkEditor } from '@/testing/logwork';
import { adminMe, headMe, meDto, memberMe, ownerMe } from '@/testing/me';
import { checkIn, checkOut, doneIn, doneOut, notOpen, todayDto as today } from '@/testing/today';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const DAY = '2026-12-01';
// 05:00Z = 12:00 giờ VN
const NOON = '2026-12-01T05:00:00.000Z';

// 06:05Z = 13:05 giờ VN: giờ In chiều; In sáng lấy mặc định của `doneIn` (08:05).
const AFTERNOON_IN = '2026-12-01T06:05:00.000Z';

function setup(todayBody: TodayDto | (() => Response), me: MeDto = memberMe, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/me': () => json(me),
    'GET /api/today': () => (typeof todayBody === 'function' ? todayBody() : json(todayBody)),
    ...extra,
  });
}

test('hiển thị thẻ chấm công theo thứ tự', async () => {
  setup(
    today({
      punches: [
        checkIn('MORNING', { kind: 'expired', inAt: null, outAt: null }),
        checkOut('MORNING', { kind: 'expired', outAt: null }),
        checkIn('AFTERNOON', { kind: 'open' }),
        checkOut('AFTERNOON', notOpen(NOON)),
      ],
    }),
  );
  renderRoute('/');
  await screen.findByRole('heading', { name: 'Morning Check-in' });
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(headings).toEqual(['Morning Check-in', 'Morning Check-out', 'Afternoon Check-in', 'Afternoon Check-out']);
});

test('khung đang mở có nút Check-in', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })] }));
  renderRoute('/');
  expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
});

test('khung chưa mở hiện "Opens at 12:00" và không có nút', async () => {
  setup(today({ punches: [checkIn('AFTERNOON', notOpen(NOON))] }));
  renderRoute('/');
  await screen.findByRole('heading', { name: 'Afternoon Check-in' });
  expect(
    screen.getByText((_, el) => el instanceof HTMLElement && el.tagName === 'P' && el.textContent === 'Opens at 12:00'),
  ).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('không có thẻ nào thì hiện không có ca', async () => {
  setup(today());
  renderRoute('/');
  expect(await screen.findByText('No shifts today')).toBeInTheDocument();
});

test.each(['P', 'Ô', 'KL'] as const)('ca sáng nghỉ phép %s hiện panel mờ ghi loại nghỉ, không có mốc', async (type) => {
  setup(
    today({
      punches: [checkIn('AFTERNOON', { kind: 'open' }), checkOut('AFTERNOON', notOpen(NOON))],
      shiftsOnLeave: [{ shift: 'MORNING', type }],
    }),
  );
  renderRoute('/');
  const morning = await screen.findByRole('region', { name: 'Morning shift' });
  expect(within(morning).getByText(`On leave (${type})`)).toBeInTheDocument();
  expect(within(morning).queryByRole('heading')).not.toBeInTheDocument();
  expect(within(morning).queryByRole('button')).not.toBeInTheDocument();
  const afternoon = screen.getByRole('region', { name: 'Afternoon shift' });
  expect(within(afternoon).getByRole('heading', { name: 'Afternoon Check-in' })).toBeInTheDocument();
  expect(within(afternoon).queryByText(/On leave/)).not.toBeInTheDocument();
});

test('nghỉ cả hai nửa ngày: hai panel nghỉ phép, không hiện không có ca', async () => {
  setup(
    today({
      shiftsOnLeave: [
        { shift: 'MORNING', type: 'P' },
        { shift: 'AFTERNOON', type: 'KL' },
      ],
    }),
  );
  renderRoute('/');
  expect(within(await screen.findByRole('region', { name: 'Morning shift' })).getByText('On leave (P)')).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Afternoon shift' })).getByText('On leave (KL)')).toBeInTheDocument();
  expect(screen.queryByText('No shifts today')).not.toBeInTheDocument();
});

test.each([
  [{ kind: 'holiday', name: 'Giỗ Tổ Hùng Vương' }, 'Giỗ Tổ Hùng Vương'],
  [{ kind: 'weekend' }, 'Weekend'],
  [{ kind: 'leave', type: 'P' }, 'On leave (P)'],
  [{ kind: 'leave', type: 'Ô' }, 'On leave (Ô)'],
  [{ kind: 'leave', type: 'KL' }, 'On leave (KL)'],
] as const)('ngày nghỉ %o hiện "%s" thay cho không có ca', async (dayOff, text) => {
  setup(today({ dayOff }));
  renderRoute('/');
  expect(await screen.findByRole('heading', { name: text })).toBeInTheDocument();
  expect(screen.queryByText('No shifts today')).not.toBeInTheDocument();
  // Không biết đợt nghỉ dài tới đâu (`timeOff` null).
  expect(screen.queryByRole('heading', { name: /^Back on/ })).not.toBeInTheDocument();
});

test('đợt nghỉ: dòng thời gian từ hôm nay tới ngày đi làm lại, và vòng đợt nghỉ', async () => {
  setup(
    today({
      dayOff: { kind: 'holiday', name: 'Giỗ Tổ Hùng Vương' },
      // Nghỉ phép sáng Thứ 6 04/12 nên vào ca 13:30; đang là 11:30 ngày 01/12 (giờ VN).
      timeOff: {
        from: DAY,
        to: '2026-12-03',
        ahead: [
          { from: DAY, to: DAY, reason: { kind: 'holiday', name: 'Giỗ Tổ Hùng Vương' } },
          { from: '2026-12-02', to: '2026-12-03', reason: { kind: 'leave', types: ['P', 'KL'] } },
        ],
        next: { startsAt: '2026-12-04T06:30:00.000Z', checkInOpensAt: '2026-12-04T06:15:00.000Z', shifts: ['AFTERNOON'] },
      },
      now: '2026-12-01T04:30:00.000Z',
    }),
  );
  renderRoute('/');
  const panel = within(await screen.findByRole('region', { name: 'Full day' }));
  expect(panel.getByText('Back in 3 days')).toBeInTheDocument();
  expect(panel.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'TodayGiỗ Tổ Hùng VươngPublic holiday. No punches or logwork needed today.',
    'Wed 02/12 – Thu 03/12On leave (P, KL)',
    'Fri 04/12Back on FridayAfternoon check-in opens at 13:15.Afternoon shift13:3017:30',
  ]);
  expect(screen.getByRole('img', { name: 'Time off: day 1 of 3, 3d 2h left. Next shift Fri 04/12 13:30' })).toBeInTheDocument();
});

test('Ngày lễ sắp tới: các ngày liền nhau cùng tên là một dòng, bỏ Ngày lễ đang nghỉ', async () => {
  const days = (name: string, ...dates: string[]) => dates.map((date) => ({ date, name }));
  setup(
    today({
      dayOff: { kind: 'holiday', name: 'Nghỉ bù' },
      holidays: [
        ...days('Nghỉ bù', DAY, '2026-12-02'),
        ...days('Tết Nguyên Đán', '2027-02-05', '2027-02-06'),
        ...days('Giỗ Tổ Hùng Vương', '2027-04-16'),
      ],
    }),
  );
  renderRoute('/');
  const rows = within(await screen.findByRole('region', { name: 'Upcoming holidays' })).getAllByRole('listitem');
  expect(rows.map((r) => r.textContent)).toEqual([
    'Tết Nguyên ĐánFri 05/02 – Sat 06/022 days',
    'Giỗ Tổ Hùng VươngFri 16/041 day',
  ]);
});

test('chưa có Ngày lễ nào sắp tới: chỉ người nhập được Ngày lễ có link Add holidays', async () => {
  setup(today({ dayOff: { kind: 'weekend' } }), adminMe);
  const { unmount } = renderRoute('/');
  expect(await screen.findByRole('link', { name: 'Add holidays' })).toHaveAttribute('href', '/admin/ngay-le');
  unmount();
  setup(today({ dayOff: { kind: 'weekend' } }));
  renderRoute('/');
  expect(await screen.findByText('None announced yet.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Add holidays' })).not.toBeInTheDocument();
});

const PENDING: ApprovalListItemDto[] = [
  { requestId: 'R1', requesterName: 'Lê Thị B', type: 'LATE_GRACE', date: '2026-11-30', shift: 'MORNING' },
  { requestId: 'R/2', requesterName: 'Trần Văn C', type: 'NO_LOGWORK', date: '2026-12-01', shift: null },
];

const manyPending = (n: number): ApprovalListItemDto[] =>
  Array.from({ length: n }, (_, i) => ({ requestId: `R${i}`, requesterName: `Người ${i}`, type: 'MISSING_PUNCH', date: DAY, shift: 'AFTERNOON' }));

const pendingApprovals = async () => screen.findByRole('region', { name: 'Waiting for your approval' });
const linksIn = (list: HTMLElement) => within(list).getAllByRole('link');

test('khối đơn chờ duyệt: mỗi dòng ghi người nộp, loại đơn, ngày, ca và link tới đơn', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: PENDING }), adminMe);
  renderRoute('/');
  const block = await pendingApprovals();
  const links = linksIn(within(block).getByRole('list'));
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['/duyet/R1', '/duyet/R%2F2']);
  expect(links[0]).toHaveTextContent('Lê Thị B');
  expect(links[0]).toHaveTextContent('Late grace request');
  expect(links[0]).toHaveTextContent('30/11/2026');
  expect(links[0]).toHaveTextContent('Morning');
  expect(links[1]).toHaveTextContent('Trần Văn C');
  expect(links[1]).toHaveTextContent('Missing logwork explanation');
  expect(within(block).queryByRole('link', { name: /View all/ })).not.toBeInTheDocument();
});

test('hơn 5 đơn chờ: ghi tổng số, hiện 5 đơn chờ lâu nhất và View all tới Approvals', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: manyPending(7) }), adminMe);
  renderRoute('/');
  const block = await pendingApprovals();
  const links = linksIn(within(block).getByRole('list'));
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['/duyet/R0', '/duyet/R1', '/duyet/R2', '/duyet/R3', '/duyet/R4']);
  expect(within(block).getByText('7 requests')).toBeInTheDocument();
  expect(within(block).getByRole('link', { name: 'View all' })).toHaveAttribute('href', '/duyet');
});

test('pending rỗng thì không hiện khối đơn chờ duyệt', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: [] }), memberMe);
  renderRoute('/');
  await screen.findByRole('button', { name: 'Check in' });
  expect(screen.queryByRole('region', { name: 'Waiting for your approval' })).not.toBeInTheDocument();
});

test('ca có hai mốc hết hạn: mỗi mốc ghi Not recorded, việc cần làm chỉ nói một lần', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'expired', inAt: null, outAt: null }), checkOut('MORNING', { kind: 'expired', outAt: null })] }));
  renderRoute('/');
  const region = within(await screen.findByRole('region', { name: 'Morning shift' }));
  expect(region.getByText('2 missing')).toBeInTheDocument();
  expect(region.getAllByText('Not recorded')).toHaveLength(2);
  expect(region.getAllByText('Ask Admin to add the missing punch, or this shift stays incomplete.')).toHaveLength(1);
});

test('đơn chờ duyệt lấy thẳng từ pending server gửi, web không lọc lại theo vai trò', async () => {
  // Server mới là nơi quyết ai nhận pending; web hiện đúng những gì nhận được.
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: PENDING }), headMe);
  renderRoute('/');
  const block = await pendingApprovals();
  const links = linksIn(within(block).getByRole('list'));
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['/duyet/R1', '/duyet/R%2F2']);
});

test('thẻ chấm công đứng trước khối đơn chờ duyệt', async () => {
  setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: PENDING }), headMe);
  renderRoute('/');
  const block = await pendingApprovals();
  const punch = screen.getByRole('button', { name: 'Check in' });
  expect(punch.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

describe('Điểm cần xử lý', () => {
  // 03:30Z = 10:30 giờ VN
  const DEC_CLOSES_AT = '2027-01-01T03:30:00.000Z';
  const fixLink = () => screen.queryByRole('link', { name: /to fix before/ });

  test.each(['điện thoại', 'desktop'])('%s: một dòng dưới các thẻ chấm công ghi số điểm và giờ chốt, mở My month', async (width) => {
    if (width === 'desktop') onDesktop();
    setup(today({ punches: [checkIn('MORNING', { kind: 'open' })], issues: { count: 2, closesAt: DEC_CLOSES_AT } }));
    renderRoute('/');
    const punch = await screen.findByRole('button', { name: 'Check in' });
    const link = screen.getByRole('link', { name: '2 items to fix before 10:30, 01/01' });
    expect(link).toHaveAttribute('href', '/cong-cua-toi');
    expect(punch.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('ngày nghỉ vẫn có dòng này; một điểm ghi "1 item"', async () => {
    setup(today({ dayOff: { kind: 'holiday', name: 'Tết Dương lịch' }, issues: { count: 1, closesAt: DEC_CLOSES_AT } }));
    renderRoute('/');
    await screen.findByRole('heading', { name: 'Tết Dương lịch' });
    expect(screen.getByRole('link', { name: '1 item to fix before 10:30, 01/01' })).toBeInTheDocument();
  });

  test('Admin chấm hộ xong, tín hiệu today tới: dòng này mất mà không phải tải lại trang', async () => {
    let calls = 0;
    setup(() => json(today({ punches: [checkIn('MORNING', { kind: 'open' })], issues: calls++ === 0 ? { count: 1, closesAt: DEC_CLOSES_AT } : null })));
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    expect(fixLink()).toBeInTheDocument();
    act(() => {
      liveEvents().open();
      liveEvents().emit('today');
    });
    await waitFor(() => expect(fixLink()).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });
});

test('employee null hiện lời nhắn liên hệ HR', async () => {
  const mock = setup(today(), meDto('Member', { upn: 'la@x.vn', employee: null }));
  renderRoute('/');
  expect(await screen.findByText('Account not recognized. Please contact HR.')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/today')).toHaveLength(0);
});

test('owner không có hồ sơ vào / thì tới Overview, không còn màn hai nút', async () => {
  const mock = setup(today(), ownerMe, {
    'GET /api/overview': () =>
      json({ date: '2026-12-01', generatedAt: '2026-12-01T05:00:00.000Z', unit: null, rightNow: { kind: 'nonWorking', reason: 'weekend', holidayName: null }, trend: { onTime: { value: null } }, repeatViolators: [] }),
  });
  renderRoute('/');
  expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: "Today's report" })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: "This week's report" })).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/today')).toHaveLength(0);
});

test('owner có hồ sơ vẫn thấy thẻ chấm công ở /', async () => {
  setup(
    today({ punches: [checkIn('MORNING', { kind: 'open' })] }),
    meDto('owner', { employee: { personnelId: 'P9', fullName: 'Chủ A', role: 'Member', unit: null } }),
  );
  renderRoute('/');
  expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
});

test('đang tải hiện trạng thái đang tải', async () => {
  mockApi({
    'GET /api/me': () => json(memberMe),
    'GET /api/today': () => new Promise<Response>(() => undefined),
  });
  renderRoute('/');
  expect(within(await screen.findByRole('main')).getByRole('status')).toHaveTextContent('Loading');
});

test('lỗi tải hiện Retry', async () => {
  let n = 0;
  const mock = setup(() => (n++ === 0 ? json({ error: 'Server error.' }, 500) : json(today({ punches: [checkIn('MORNING', { kind: 'open' })] }))));
  renderRoute('/');
  expect(await screen.findByRole('alert')).toHaveTextContent('Server error.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
});

test('bấm Check-in gọi POST /api/actions đúng body và hiện view trả về, rồi tải lại /api/today', async () => {
  const done = checkIn('MORNING', doneIn()).view;
  let n = 0;
  const mock = setup(() => json(n++ === 0 ? today({ punches: [checkIn('MORNING', { kind: 'open' })] }) : today({ punches: [checkIn('MORNING', doneIn())] })), memberMe, {
    'POST /api/actions': () => json({ kind: 'view', view: done } satisfies ActionResultDto),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('In at')).toBeInTheDocument();
  const posts = callsTo(mock, 'POST /api/actions');
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0] as never)).toEqual({
    verb: 'punch',
    personnelId: 'P1',
    workDate: DAY,
    shift: 'MORNING',
    card: 'CHECK_IN',
    choice: 'confirm',
  });
  await waitFor(() => expect(callsTo(mock, 'GET /api/today')).toHaveLength(2));
});

test('trang cũ bấm Check-in khi khung chưa mở: thẻ thay bằng thẻ chưa mở server trả, hiện giờ mở, không còn nút', async () => {
  const stale = checkIn('AFTERNOON', { kind: 'open' });
  const fresh = checkIn('AFTERNOON', notOpen(NOON));
  let n = 0;
  setup(() => json(today({ punches: [n++ === 0 ? stale : fresh] })), memberMe, {
    'POST /api/actions': () => json({ kind: 'view', view: fresh.view } satisfies ActionResultDto),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Check in' }));
  expect(
    await screen.findByText((_, el) => el instanceof HTMLElement && el.tagName === 'P' && el.textContent === 'Opens at 12:00'),
  ).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('sau lượt bấm tải lại /api/today và thẻ Check-out sáng hiện mốc server trả (12:00)', async () => {
  const afterNoon = (): TodayDto =>
    today({
      punches: [
        checkIn('MORNING', doneIn()),
        checkOut('MORNING', doneOut()),
        checkIn('AFTERNOON', doneIn({ inAt: AFTERNOON_IN })),
        checkOut('AFTERNOON', { kind: 'open' }),
      ],
    });
  let n = 0;
  const mock = setup(
    () =>
      json(
        n++ === 0
          ? today({
              punches: [
                checkIn('MORNING', doneIn()),
                checkOut('MORNING', { kind: 'expired', outAt: null }),
                checkIn('AFTERNOON', { kind: 'open' }),
                checkOut('AFTERNOON', { kind: 'open' }),
              ],
            })
          : afterNoon(),
      ),
    memberMe,
    {
      'POST /api/actions': () =>
        json({
          kind: 'view',
          view: checkIn('AFTERNOON', doneIn({ inAt: AFTERNOON_IN })).view,
        } satisfies ActionResultDto),
    },
  );
  renderRoute('/');
  await screen.findByText('Not recorded', { selector: 'p' });
  const buttons = screen.getAllByRole('button', { name: 'Check in' });
  fireEvent.click(buttons[0]!);
  expect(
    await screen.findByText((_, el) => el instanceof HTMLElement && el.tagName === 'P' && el.textContent === 'Out at 12:00'),
  ).toBeInTheDocument();
  expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
});

test('bấm khi khung vừa đóng hiện hết hạn kèm các mốc đã ghi', async () => {
  const expiredState: CheckInViewDto['state'] = { kind: 'expired', inAt: '2026-12-01T01:05:00.000Z', outAt: null };
  const expired: ActionResultDto = {
    kind: 'view',
    view: checkIn('MORNING', expiredState).view,
  };
  let n = 0;
  setup(() => json(today({ punches: [checkIn('MORNING', n++ === 0 ? { kind: 'open' } : expiredState)] })), memberMe, {
    'POST /api/actions': () => json(expired),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('Not recorded', { selector: 'p' })).toBeInTheDocument();
  expect(screen.getByText(/Checked in at/)).toBeInTheDocument();
  expect(mainButtons()).toHaveLength(0);
});

test('inAt null không hiện Invalid Date', async () => {
  // JSON có thể mang null dù kiểu khai báo là chuỗi.
  const state = { kind: 'done', inAt: null, late: { kind: 'none' }, outAt: null } as unknown as CheckInViewDto['state'];
  setup(today({ punches: [checkIn('MORNING', state)] }));
  renderRoute('/');
  await screen.findByText('In at');
  expect(document.body).not.toHaveTextContent('Invalid Date');
});

test('lỗi khi gửi vẫn tải lại /api/today (server có thể đã ghi một phần) và giữ alert lỗi', async () => {
  const ERROR = 'Bot encountered an error processing your action. Please try again in a few minutes.';
  // Server ghi mốc check-in rồi bước sau ném lỗi: POST trả 500 nhưng lần tải lại thấy đã check-in.
  let n = 0;
  const mock = setup(
    () => json(today({ punches: [checkIn('MORNING', n++ === 0 ? { kind: 'open' } : doneIn())] })),
    memberMe,
    { 'POST /api/actions': () => json({ error: ERROR }, 500) },
  );
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('In at')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(ERROR);
  expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
});

const fullDay = [
  checkIn('MORNING', doneIn()),
  checkOut('MORNING', doneOut()),
  checkIn('AFTERNOON', doneIn({ inAt: AFTERNOON_IN })),
  checkOut('AFTERNOON', doneOut({ outAt: '2026-12-01T10:30:00.000Z' })),
];

test('ngày có mốc Admin chấm hộ: hiện ghi chú, không cờ thì không', async () => {
  const NOTE = 'Some punches were recorded by Admin';
  setup(today({ punches: fullDay, sources: { hasProxyPunch: true } }));
  const { unmount } = renderRoute('/');
  expect(await screen.findByText(NOTE)).toBeInTheDocument();
  unmount();
  setup(today({ punches: fullDay }));
  renderRoute('/');
  await screen.findByRole('region', { name: 'Morning shift' });
  expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
});

const editor = (entries: LogworkEditorDto['entries'] = [], required = true) => logworkEditor({ required, entries });
const afternoonCheckOut = (state: CheckOutViewDto['state'], lw: LogworkEditorDto | null) =>
  today({
    punches: [
      checkIn('MORNING', doneIn()),
      checkOut('MORNING', doneOut()),
      checkIn('AFTERNOON', doneIn({ inAt: AFTERNOON_IN })),
      checkOut('AFTERNOON', state, { logworkEditor: lw }),
    ],
  });
const checkOutResult = (lw: LogworkEditorDto): ActionResultDto => ({
  kind: 'view',
  view: checkOut('AFTERNOON', { kind: 'open' }, { logworkEditor: lw }).view,
});
/** Mở dialog thêm dòng từ panel ca, trả form trong dialog. */
async function openAddForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add line' }));
  return screen.findByRole('form', { name: 'Add logwork' });
}
/** Đóng dialog thêm dòng, về lại panel ca. */
const closeAddForm = () => fireEvent.click(within(screen.getByRole('form', { name: 'Add logwork' })).getByRole('button', { name: 'Close' }));
const NO_LOGWORK_YET = 'At least 1 line needed';
const LINE = {
  lineId: 'L1',
  addedAt: '2026-12-01T02:10:00.000Z',
  project: 'Dev',
  content: 'Build the logwork form',
  links: ['https://github.com/tenomad/hr-portal/pull/1118'],
  detail: null,
};

test('logwork trống: hiện cảnh báo, không có Check logwork, nút Check-out vẫn bấm được', async () => {
  setup(afternoonCheckOut({ kind: 'open' }, editor()));
  renderRoute('/');
  expect(await screen.findByText(NO_LOGWORK_YET)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Check logwork' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Check out' })).toBeEnabled();
});

test('thêm dòng logwork gửi addLogwork với dự án, nội dung và link đã cắt khoảng trắng; dòng mới hiện, cảnh báo mất', async () => {
  const added = editor([{ lineId: 'L1', addedAt: '2026-12-01T09:00:00.000Z', project: 'Review', content: 'Fix login bug', links: [], detail: null }]);
  let n = 0;
  const mock = setup(() => json(afternoonCheckOut({ kind: 'open' }, n++ === 0 ? editor() : added)), memberMe, {
    'POST /api/actions': () => json(checkOutResult(added)),
  });
  renderRoute('/');
  await screen.findByRole('button', { name: 'Add line' });
  expect(screen.queryByRole('form', { name: 'Add logwork' })).not.toBeInTheDocument();
  const form = await openAddForm();
  fireEvent.keyDown(within(form).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Review' }));
  fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: '  Fix login bug  ' } });
  // Ô Details (Chi tiết dòng logwork, #291) nằm giữa Content và Links, có bộ đếm /5000.
  expect(within(form).getAllByRole('textbox').map((t) => t.getAttribute('name'))).toEqual(['content', 'detail', 'links']);
  fireEvent.change(within(form).getByRole('textbox', { name: 'Details' }), { target: { value: ' Session hết hạn\nĐã thêm refresh ' } });
  // Bộ đếm tính chữ đã cắt khoảng trắng hai đầu, như server.
  expect(within(form).getByText('31/5000')).toBeInTheDocument();
  expect(within(form).queryByRole('radio')).not.toBeInTheDocument();
  fireEvent.click(within(form).getByRole('button', { name: 'Add line' }));
  await waitFor(() => expect(callsTo(mock, 'GET /api/today')).toHaveLength(2));
  const posts = callsTo(mock, 'POST /api/actions');
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0] as never)).toEqual({
    verb: 'addLogwork',
    personnelId: 'P1',
    workDate: DAY,
    project: 'Review',
    content: 'Fix login bug',
    links: '',
    detail: 'Session hết hạn\nĐã thêm refresh',
  });
  // Dialog vẫn mở để ghi dòng tiếp: form trống, giữ dự án vừa chọn.
  const next = within(screen.getByRole('form', { name: 'Add logwork' }));
  expect(next.getByRole('textbox', { name: 'Content' })).toHaveValue('');
  expect(next.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Review');
  closeAddForm();
  expect(screen.queryByText('Not added yet:')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /Today's logwork/ }));
  const list = await screen.findByRole('list', { name: "Today's logwork" });
  expect(within(list).getByText('Fix login bug')).toBeInTheDocument();
  expect(within(list).getByText('Review')).toBeInTheDocument();
  expect(screen.queryByText(NO_LOGWORK_YET)).not.toBeInTheDocument();
});

describe('Check-out chiều khi dialog Add logwork đã đóng mà còn chữ chưa thêm', () => {
  const PUNCH = { verb: 'punch', personnelId: 'P1', workDate: DAY, shift: 'AFTERNOON', card: 'CHECK_OUT', choice: 'confirm' };
  const doneResult: ActionResultDto = {
    kind: 'view',
    view: checkOut('AFTERNOON', doneOut(), { logworkEditor: editor() }).view,
  };

  async function typeLine() {
    const form = await openAddForm();
    fireEvent.keyDown(within(form).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Review' }));
    fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: '  Fix login bug  ' } });
    closeAddForm();
  }

  test('đóng dialog: panel báo dòng chưa thêm, mở lại còn nguyên và thêm được', async () => {
    const mock = setup(afternoonCheckOut({ kind: 'open' }, editor()), memberMe, { 'POST /api/actions': () => json(doneResult) });
    renderRoute('/');
    await typeLine();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add line' })).toHaveFocus());
    expect(screen.getByText('Not added yet:').parentElement).toHaveTextContent('Not added yet: Fix login bug');
    expect(screen.getByText('Checking out adds this line too.')).toBeInTheDocument();
    const form = await openAddForm();
    expect(within(form).getByRole('textbox', { name: 'Content' })).toHaveValue('Fix login bug');
    expect(within(form).getByRole('combobox', { name: 'Project' })).toHaveTextContent('Review');
    fireEvent.click(within(form).getByRole('button', { name: 'Add line' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toMatchObject({ verb: 'addLogwork', project: 'Review', content: 'Fix login bug' });
  });

  test('server từ chối dòng thêm ở dialog: lời báo hiện trong dialog, chữ còn nguyên, dự án vừa ngừng dùng rời danh sách', async () => {
    const rejected: ActionResultDto = { kind: 'message', text: 'Choose a project from the list.' };
    let lw = editor();
    setup(() => json(afternoonCheckOut({ kind: 'open' }, lw)), memberMe, {
      'POST /api/actions': () => {
        lw = logworkEditor({ projects: lw.projects.filter((p) => p.name !== 'Review') });
        return json(rejected);
      },
    });
    renderRoute('/');
    await typeLine();
    const form = await openAddForm();
    fireEvent.click(within(form).getByRole('button', { name: 'Add line' }));
    expect(await within(screen.getByRole('dialog')).findByText(rejected.text)).toBeInTheDocument();
    expect(screen.getAllByText(rejected.text)).toHaveLength(1);
    expect(within(form).getByRole('textbox', { name: 'Content' })).toHaveValue('Fix login bug');
    fireEvent.keyDown(within(form).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    expect(await screen.findByRole('option', { name: 'Dev' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Review' })).not.toBeInTheDocument();
  });

  test('dòng khác vừa về thì dòng gõ dở còn; chính dòng đó về, như khi Check out lưu kèm, thì hết', async () => {
    const other = { ...LINE, lineId: 'L9', content: 'Added by my agent' };
    const mine = { ...LINE, lineId: 'L10', project: 'Review', content: 'Fix login bug' };
    let entries: LogworkEditorDto['entries'] = [];
    setup(() => json(afternoonCheckOut({ kind: 'open' }, editor(entries))), memberMe, {
      'POST /api/actions': () => {
        entries = [other, mine];
        return json({ kind: 'view', view: checkOut('AFTERNOON', doneOut(), { logworkEditor: editor(entries) }).view } satisfies ActionResultDto);
      },
    });
    renderRoute('/');
    await typeLine();
    entries = [other];
    act(() => {
      liveEvents().open();
      liveEvents().emit('today');
    });
    expect(await screen.findByRole('button', { name: /Today's logwork/ })).toHaveTextContent('1 item');
    expect(screen.getByText('Not added yet:')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(screen.queryByText('Not added yet:')).not.toBeInTheDocument());
  });

  test('Check out gửi một punch kèm dòng logwork đang gõ', async () => {
    const mock = setup(afternoonCheckOut({ kind: 'open' }, editor()), memberMe, { 'POST /api/actions': () => json(doneResult) });
    renderRoute('/');
    await typeLine();
    fireEvent.click(screen.getByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual({
      ...PUNCH,
      project: 'Review',
      content: 'Fix login bug',
      links: '',
      detail: '',
    });
  });

  test('Check out early gửi punch kèm ghi chú và dòng logwork đang gõ', async () => {
    const mock = setup(afternoonCheckOut({ kind: 'early', endsAt: '2026-12-01T10:30:00.000Z' }, editor()), memberMe, {
      'POST /api/actions': () => json(doneResult),
    });
    renderRoute('/');
    await typeLine();
    fireEvent.click(screen.getByRole('button', { name: 'Check out early' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Reason for leaving early/ }), { target: { value: 'Đi khám' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check out early' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual({
      ...PUNCH,
      note: 'Đi khám',
      project: 'Review',
      content: 'Fix login bug',
      links: '',
      detail: '',
    });
  });

  test('server từ chối dòng gửi kèm Check out: lời báo ngay dưới nút, dòng gõ dở còn', async () => {
    const rejected: ActionResultDto = { kind: 'message', text: 'Not checked out. Your logwork line was not saved: Choose a project from the list.' };
    const mock = setup(afternoonCheckOut({ kind: 'open' }, editor()), memberMe, { 'POST /api/actions': () => json(rejected) });
    renderRoute('/');
    await typeLine();
    fireEvent.click(screen.getByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    const button = screen.getByRole('button', { name: 'Check out' });
    // Nút, rồi lời từ chối, rồi mới tới hàng logwork; panel ca không lặp lời báo ở toast.
    const message = await screen.findByText(/Your logwork line was not saved/);
    const leftover = screen.getByText('Not added yet:');
    expect(button.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(message.compareDocumentPosition(leftover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('form trống: Check out chỉ gửi punch, không có trường logwork', async () => {
    const mock = setup(afternoonCheckOut({ kind: 'open' }, editor()), memberMe, { 'POST /api/actions': () => json(doneResult) });
    renderRoute('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual(PUNCH);
  });
});

test('form logwork của Check-out chiều: chọn dự án có mô tả thì mô tả hiện dưới ô chọn; dự án không có mô tả thì không hiện gì', async () => {
  const projects = [
    { name: 'Dev', description: 'Viết và sửa code' },
    { name: 'Meeting', description: null },
  ];
  setup(afternoonCheckOut({ kind: 'open' }, logworkEditor({ projects })));
  renderRoute('/');
  const form = within(await openAddForm());
  const pick = async (name: string) => {
    fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name }));
  };
  expect(form.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Choose a project');
  expect(form.queryByText('Viết và sửa code')).not.toBeInTheDocument();

  await pick('Dev');
  expect(form.getByText('Viết và sửa code')).toBeInTheDocument();

  await pick('Meeting');
  expect(form.queryByText('Viết và sửa code')).not.toBeInTheDocument();
});

test('danh sách logwork mặc định thu gọn, bấm tiêu đề để mở và đóng', async () => {
  setup(afternoonCheckOut({ kind: 'open' }, editor([LINE])));
  renderRoute('/');
  const toggle = await screen.findByRole('button', { name: /Today's logwork/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveTextContent('1 item');
  expect(screen.queryByRole('list', { name: "Today's logwork" })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(screen.getByRole('list', { name: "Today's logwork" })).getByText('Build the logwork form')).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.queryByRole('list', { name: "Today's logwork" })).not.toBeInTheDocument();
});

test('người ghi tự nguyện (required false), logwork trống: có nút thêm dòng, không cảnh báo', async () => {
  setup(afternoonCheckOut({ kind: 'open' }, editor([], false)));
  renderRoute('/');
  expect(await screen.findByRole('button', { name: 'Add line' })).toBeEnabled();
  expect(screen.getByText('0 items')).toBeInTheDocument();
  expect(screen.queryByText(NO_LOGWORK_YET)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Check out' })).toBeEnabled();
});

test('logworkEditor null: không thêm được logwork, không cảnh báo, chỉ có nút Check-out', async () => {
  setup(afternoonCheckOut({ kind: 'open' }, null));
  renderRoute('/');
  expect(await screen.findByRole('button', { name: 'Check out' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Check logwork' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
  expect(screen.queryByText(NO_LOGWORK_YET)).not.toBeInTheDocument();
});

test('sửa dòng logwork gửi editLogwork với lineId và các trường mới', async () => {
  const edited = editor([{ ...LINE, content: 'Build and test the logwork form', links: [] }]);
  let n = 0;
  const mock = setup(() => json(afternoonCheckOut({ kind: 'open' }, n++ === 0 ? editor([LINE]) : edited)), memberMe, {
    'POST /api/actions': () => json(checkOutResult(edited)),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: /Today's logwork/ }));
  const list = await screen.findByRole('list', { name: "Today's logwork" });
  fireEvent.click(within(list).getByRole('button', { name: 'Edit line' }));
  const form = screen.getByRole('form', { name: 'Edit logwork line' });
  const content = within(form).getByRole('textbox', { name: 'Content' });
  expect(content).toHaveValue('Build the logwork form');
  expect(within(form).getByRole('combobox', { name: 'Project' })).toHaveTextContent('Dev');
  const links = within(form).getByRole('textbox', { name: 'Links' });
  expect(links).toHaveValue('https://github.com/tenomad/hr-portal/pull/1118');
  expect(within(form).getByRole('textbox', { name: 'Details' })).toHaveValue('');
  fireEvent.change(content, { target: { value: 'Build and test the logwork form' } });
  fireEvent.change(links, { target: { value: '' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(callsTo(mock, 'GET /api/today')).toHaveLength(2));
  const posts = callsTo(mock, 'POST /api/actions');
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0] as never)).toEqual({
    verb: 'editLogwork',
    personnelId: 'P1',
    workDate: DAY,
    lineId: 'L1',
    project: 'Dev',
    content: 'Build and test the logwork form',
    links: '',
    detail: '',
  });
  expect(within(screen.getByRole('list', { name: "Today's logwork" })).getByText('Build and test the logwork form')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit logwork line' })).not.toBeInTheDocument();
});

test('xóa dòng logwork gửi deleteLogwork với lineId sau khi xác nhận', async () => {
  let n = 0;
  const mock = setup(() => json(afternoonCheckOut({ kind: 'open' }, n++ === 0 ? editor([LINE]) : editor())), memberMe, {
    'POST /api/actions': () => json(checkOutResult(editor())),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: /Today's logwork/ }));
  const list = await screen.findByRole('list', { name: "Today's logwork" });
  fireEvent.click(within(list).getByRole('button', { name: 'Delete line' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(callsTo(mock, 'GET /api/today')).toHaveLength(2));
  const posts = callsTo(mock, 'POST /api/actions');
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0] as never)).toEqual({ verb: 'deleteLogwork', personnelId: 'P1', workDate: DAY, lineId: 'L1' });
  expect(await screen.findByText(NO_LOGWORK_YET)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: "Today's logwork" })).not.toBeInTheDocument();
});

test('không có dự án đang dùng: form hiện thông báo, không thêm được dòng (#67)', async () => {
  setup(afternoonCheckOut({ kind: 'open' }, logworkEditor({ projects: [] })));
  renderRoute('/');
  const form = await openAddForm();
  expect(within(form).getByText('No logwork projects yet. Ask Admin to add one.')).toBeInTheDocument();
  expect(within(form).getByRole('combobox', { name: 'Project' })).toBeDisabled();
  expect(within(form).getByRole('button', { name: 'Add line' })).toBeDisabled();
});

test('sửa dòng có dự án ngừng dùng: form giữ dự án đó và gửi lại được (#67)', async () => {
  const old = { ...LINE, project: 'Legacy' };
  const mock = setup(() => json(afternoonCheckOut({ kind: 'open' }, editor([old]))), memberMe, {
    'POST /api/actions': () => json(checkOutResult(editor([{ ...old, content: 'Changed' }]))),
  });
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: /Today's logwork/ }));
  const list = await screen.findByRole('list', { name: "Today's logwork" });
  fireEvent.click(within(list).getByRole('button', { name: 'Edit line' }));
  const form = screen.getByRole('form', { name: 'Edit logwork line' });
  expect(within(form).getByRole('combobox', { name: 'Project' })).toHaveTextContent('Legacy');
  fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: 'Changed' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toMatchObject({ verb: 'editLogwork', project: 'Legacy', content: 'Changed' });
});

test('đã check-out: khối logwork vẫn hiện để thêm dòng; dòng có giờ và link PR rút gọn', async () => {
  setup(afternoonCheckOut(doneOut({ outAt: '2026-12-01T10:30:00.000Z' }), editor([LINE])));
  renderRoute('/');
  fireEvent.click(await screen.findByRole('button', { name: /Today's logwork/ }));
  const list = await screen.findByRole('list', { name: "Today's logwork" });
  expect(within(list).getByText('Build the logwork form')).toBeInTheDocument();
  expect(within(list).getByText('09:10')).toBeInTheDocument();
  expect(within(list).getByRole('link', { name: 'PR #1118' })).toHaveAttribute('href', LINE.links[0]);
  expect(screen.getByRole('button', { name: 'Add line' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument();
});

describe('Out trước giờ hết ca kèm ghi chú mốc', () => {
  // 03:00Z = 10:00 giờ VN; ca sáng hết lúc 12:00.
  const TEN = '2026-12-01T03:00:00.000Z';
  const EARLY = { kind: 'early', endsAt: NOON } as const;
  const NOTE_BOX = { name: /Reason for leaving early/ };
  const morning = (out: TodayPunchDto) => today({ now: TEN, punches: [checkIn('MORNING', doneIn()), out] });

  test('ca đã có In, trước giờ hết ca: form Out sớm chỉ mở khi bấm nút; ca chưa có In thì chỉ có giờ mở, không form', async () => {
    setup(morning(checkOut('MORNING', EARLY)));
    const { unmount } = renderRoute('/');
    const region = await screen.findByRole('region', { name: 'Morning shift' });
    expect(within(region).queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Check out early' }));
    expect(within(region).getByRole('textbox', NOTE_BOX)).toHaveFocus();
    unmount();

    setup(today({ now: TEN, punches: [checkIn('MORNING', { kind: 'expired', inAt: null, outAt: null }), checkOut('MORNING', notOpen(NOON))] }));
    renderRoute('/');
    await screen.findByRole('region', { name: 'Morning shift' });
    expect(screen.queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
    expect(mainButtons()).toHaveLength(0);
  });

  test('nút Out sớm khóa tới khi gõ ghi chú (khoảng trắng không tính); gửi punch Check-out kèm ghi chú', async () => {
    const done: ActionResultDto = {
      kind: 'view',
      view: checkOut('MORNING', doneOut({ outAt: TEN, note: 'Đi khám bệnh' })).view,
    };
    const mock = setup(morning(checkOut('MORNING', EARLY)), memberMe, { 'POST /api/actions': () => json(done) });
    renderRoute('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Check out early' }));
    const button = screen.getByRole('button', { name: 'Check out early' });
    expect(button).toBeDisabled();
    const box = screen.getByRole('textbox', NOTE_BOX);
    fireEvent.change(box, { target: { value: '   ' } });
    expect(button).toBeDisabled();
    fireEvent.change(box, { target: { value: 'Đi khám bệnh' } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual({
      verb: 'punch',
      personnelId: 'P1',
      workDate: DAY,
      shift: 'MORNING',
      card: 'CHECK_OUT',
      choice: 'confirm',
      note: 'Đi khám bệnh',
    });
  });

  test('Out sớm ca chiều: khối logwork vẫn hiện cùng nút Out sớm', async () => {
    setup(afternoonCheckOut({ kind: 'early', endsAt: '2026-12-01T10:30:00.000Z' }, editor()));
    renderRoute('/');
    expect(await screen.findByText(NO_LOGWORK_YET)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check out early' })).toBeInTheDocument();
  });

  test('đã Out sớm: hiện giờ Out và ghi chú, không còn form', async () => {
    setup(morning(checkOut('MORNING', doneOut({ outAt: TEN, note: 'Đi khám bệnh' }))));
    renderRoute('/');
    const region = await screen.findByRole('region', { name: 'Morning shift' });
    expect(within(region).getByText('Đi khám bệnh')).toBeInTheDocument();
    expect(within(region).queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
  });
});

describe('tự tải lại theo giờ của server', () => {
  // 00:59Z = 07:59 giờ VN; khung Check-in sáng mở lúc 08:00.
  const SERVER_NOW = '2026-12-01T00:59:00.000Z';
  const OPENS = '2026-12-01T01:00:00.000Z';

  /** Lần đầu khung chưa mở; các lần sau khung đã mở. */
  function setupOpening() {
    let calls = 0;
    return setup(() => {
      calls++;
      return calls === 1
        ? json(today({ now: SERVER_NOW, punches: [checkIn('MORNING', notOpen(OPENS))], nextChangeAt: OPENS }))
        : json(today({ now: OPENS, punches: [checkIn('MORNING', { kind: 'open' })], nextChangeAt: '2026-12-01T01:30:00.000Z' }));
    });
  }

  test('qua nextChangeAt thì tải lại /api/today và hiện nút Check-in', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(SERVER_NOW));
    const mock = setupOpening();
    renderRoute('/');
    expect(await screen.findByText('Opens at')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check in' })).toBeNull();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(65_000);
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('đồng hồ máy chạy nhanh hơn server: hẹn giờ theo giờ server, không tải lại sớm', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Máy nhanh hơn server 10 phút: không trừ độ lệch thì giờ hẹn đã qua và tải lại ngay.
    vi.setSystemTime(new Date(Date.parse(SERVER_NOW) + 10 * 60_000));
    const mock = setupOpening();
    renderRoute('/');
    expect(await screen.findByText('Opens at')).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(30_000);
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
  });

  test('tab hiện lại thì tải lại ngầm', async () => {
    const mock = setupOpening();
    renderRoute('/');
    expect(await screen.findByText('Opens at')).toBeInTheDocument();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
    visibility.mockRestore();
  });

  test('đợt nghỉ sang ngày mới: ngày ở đầu trang và số ngày còn lại đổi theo lần tải lại', async () => {
    // 23:59 Thứ 3 01/12, rồi 00:00 Thứ 4 02/12 (giờ VN).
    const BEFORE = '2026-12-01T16:59:00.000Z';
    const MIDNIGHT = '2026-12-01T17:00:00.000Z';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(BEFORE));
    let calls = 0;
    setup(() => {
      calls++;
      return json(
        today({
          dayOff: { kind: 'leave', type: 'P' },
          timeOff: {
            from: DAY,
            to: '2026-12-02',
            ahead: [{ from: calls === 1 ? DAY : '2026-12-02', to: '2026-12-02', reason: { kind: 'leave', types: ['P'] } }],
            next: { startsAt: '2026-12-03T01:00:00.000Z', checkInOpensAt: '2026-12-03T00:45:00.000Z', shifts: ['MORNING', 'AFTERNOON'] },
          },
          ...(calls === 1 ? { now: BEFORE, nextChangeAt: MIDNIGHT } : { now: MIDNIGHT }),
        }),
      );
    });
    renderRoute('/');
    expect(await screen.findByText('Back in 2 days')).toBeInTheDocument();
    expect(screen.getByText('Tuesday, 01/12/2026')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(65_000);
    expect(await screen.findByText('Back tomorrow')).toBeInTheDocument();
    expect(screen.getByText('Wednesday, 02/12/2026')).toBeInTheDocument();
  });
});

describe('tải lại theo tín hiệu realtime', () => {
  /** Lần đầu Check-in sáng còn mở; các lần sau đã ghi (làm ở thiết bị khác). */
  function setupCheckedInElsewhere() {
    let calls = 0;
    return setup(() => {
      calls++;
      return json(today({ punches: [checkIn('MORNING', calls === 1 ? { kind: 'open' } : doneIn())] }));
    });
  }

  test('tín hiệu today thì tải lại ngầm /api/today', async () => {
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
    act(() => {
      liveEvents().open();
      liveEvents().emit('today');
    });
    expect(await screen.findByText('In at')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check in' })).toBeNull();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('tín hiệu ngoài today và approvals không tải lại', async () => {
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    act(() => {
      liveEvents().open();
      liveEvents().emit('attendance');
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(1);
  });

  test('Member cũng nghe tín hiệu approvals: server mới quyết ai nhận chủ đề nào (ADR 0006)', async () => {
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeEnabled();
    act(() => {
      liveEvents().open();
      liveEvents().emit('approvals');
    });
    expect(await screen.findByText('In at')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('Admin: tín hiệu approvals tải lại khối đơn chờ duyệt', async () => {
    let calls = 0;
    const mock = setup(() => {
      calls++;
      return json(today({ punches: [checkIn('MORNING', { kind: 'open' })], pending: calls === 1 ? [] : PENDING }));
    }, adminMe);
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    expect(screen.queryByRole('region', { name: 'Waiting for your approval' })).not.toBeInTheDocument();
    act(() => {
      liveEvents().open();
      liveEvents().emit('approvals');
    });
    expect(await within(await pendingApprovals()).findByText('Lê Thị B')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('SSE nối lại thì tải lại để bắt tín hiệu lỡ mất lúc đứt', async () => {
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    act(() => liveEvents().open());
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(1);
    act(() => {
      liveEvents().drop();
      liveEvents().open();
    });
    expect(await screen.findByText('In at')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('server từ chối kết nối mà phiên còn: hỏi /api/me rồi nối lại sau ít giây và tải lại', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    const first = liveEvents();
    act(() => first.open());
    act(() => first.fail());
    await waitFor(() => expect(callsTo(mock, 'GET /api/me')).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(6000);
    const second = liveEvents();
    expect(second).not.toBe(first);
    act(() => second.open());
    expect(await screen.findByText('In at')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });

  test('trình duyệt có mạng lại thì tải lại ngầm', async () => {
    const mock = setupCheckedInElsewhere();
    renderRoute('/');
    await screen.findByRole('button', { name: 'Check in' });
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByText('In at')).toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
  });
});

describe('đang gõ lý do đi muộn khi trang tải lại ngầm', () => {
  const lateIn = (late: Extract<CheckInViewDto['state'], { kind: 'done' }>['late']) => doneIn({ inAt: '2026-12-01T01:20:00.000Z', late });
  const ASK = lateIn({ kind: 'askReason', lateMinutes: 20 });
  const SENT = lateIn({ kind: 'graceRequested', lateMinutes: 20 });
  const SKIPPED = lateIn({ kind: 'reasonSkipped', lateMinutes: 20 });
  const ELSEWHERE = 'Updated from another device.';
  const NOT_SENT = 'Check-in window closed. Your reason was not sent.';

  // Toast của sonner nằm trong store dùng chung: dọn để không lọt sang test sau.
  afterEach(() => {
    toast.dismiss();
  });

  /** Lần đầu còn hỏi lý do; các lần sau là `later`. */
  function setupLate(later: CheckInViewDto['state'], extra: Parameters<typeof mockApi>[0] = {}) {
    let calls = 0;
    return setup(
      () => {
        calls++;
        return json(today({ punches: [checkIn('MORNING', calls === 1 ? ASK : later)] }));
      },
      memberMe,
      extra,
    );
  }

  const typeReason = async (text: string) => {
    const box = await screen.findByRole('textbox', { name: /Reason for being late/ });
    fireEvent.change(box, { target: { value: text } });
    return box;
  };

  test('form vẫn còn sau khi tải lại: giữ nguyên chữ đang gõ', async () => {
    const mock = setupLate(ASK);
    renderRoute('/');
    await typeReason('Kẹt xe ở cầu');
    act(() => liveEvents().emit('today'));
    await waitFor(() => expect(callsTo(mock, 'GET /api/today')).toHaveLength(2));
    expect(screen.getByRole('textbox', { name: /Reason for being late/ })).toHaveValue('Kẹt xe ở cầu');
    expect(screen.queryByText(ELSEWHERE)).toBeNull();
  });

  test('lý do đã gửi từ thiết bị khác: form biến mất và có toast báo', async () => {
    setupLate(SENT);
    renderRoute('/');
    await typeReason('Kẹt xe ở cầu');
    act(() => liveEvents().emit('today'));
    expect(await screen.findByText(ELSEWHERE)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Reason for being late/ })).toBeNull();
  });

  test('khung In đóng khi đang gõ lý do: form biến mất, toast báo lý do chưa gửi, không báo thiết bị khác', async () => {
    setupLate(SKIPPED);
    renderRoute('/');
    await typeReason('Kẹt xe ở cầu');
    act(() => liveEvents().emit('today'));
    expect(await screen.findByText(NOT_SENT)).toBeInTheDocument();
    expect(screen.queryByText(ELSEWHERE)).toBeNull();
    expect(screen.queryByRole('textbox', { name: /Reason for being late/ })).toBeNull();
  });

  test('chưa gõ gì thì form biến mất mà không có toast', async () => {
    const mock = setupLate(SENT);
    renderRoute('/');
    await screen.findByRole('textbox', { name: /Reason for being late/ });
    act(() => liveEvents().emit('today'));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /Reason for being late/ })).toBeNull());
    expect(callsTo(mock, 'GET /api/today')).toHaveLength(2);
    expect(screen.queryByText(ELSEWHERE)).toBeNull();
  });

  test('tự gửi lý do trên thiết bị này: không báo cập nhật từ thiết bị khác', async () => {
    const sent: ActionResultDto = { kind: 'view', view: checkIn('MORNING', SENT).view };
    const mock = setupLate(SENT, { 'POST /api/actions': () => json(sent) });
    renderRoute('/');
    await typeReason('Kẹt xe ở cầu');
    fireEvent.click(screen.getByRole('button', { name: 'Submit reason' }));
    expect(await screen.findByText('Status updated.')).toBeInTheDocument();
    // Tín hiệu vọng lại của chính lượt gửi này.
    act(() => liveEvents().emit('today'));
    await waitFor(() => expect(callsTo(mock, 'GET /api/today').length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(ELSEWHERE)).toBeNull();
  });
});

describe('Ghi chú mốc cho In muộn không được ân hạn', () => {
  const NOTE_BOX = { name: /Note for Admin/ };
  const lateIn = (
    late: Extract<CheckInViewDto['state'], { kind: 'done' }>['late'],
    note: string | null = null,
    acceptsNote = false,
  ) => doneIn({ inAt: '2026-12-01T01:40:00.000Z', late, note, acceptsNote });
  const morning = (state: CheckInViewDto['state']) => today({ punches: [checkIn('MORNING', state), checkOut('MORNING', { kind: 'open' })] });

  test('ô ghi chú tùy chọn chỉ hiện khi muộn không được ân hạn (ineligible)', async () => {
    for (const why of ['TOO_LATE', 'WEEK_USED'] as const) {
      setup(morning(lateIn({ kind: 'ineligible', lateMinutes: 40, why }, null, true)));
      const { unmount } = renderRoute('/');
      const region = await screen.findByRole('region', { name: 'Morning shift' });
      expect(within(region).getByRole('textbox', NOTE_BOX)).toBeInTheDocument();
      expect(within(region).getByRole('button', { name: 'Save note' })).toBeEnabled();
      unmount();
    }
    for (const late of [{ kind: 'none' }, { kind: 'askReason', lateMinutes: 20 }, { kind: 'graceRequested', lateMinutes: 20 }] as const) {
      setup(morning(lateIn(late)));
      const { unmount } = renderRoute('/');
      await screen.findByRole('region', { name: 'Morning shift' });
      expect(screen.queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
      unmount();
    }
  });

  test('thẻ báo không còn nhận ghi chú (khung In đã đóng): ô ghi chú ẩn, thẻ vẫn hiện muộn không được ân hạn', async () => {
    setup(morning(lateIn({ kind: 'ineligible', lateMinutes: 40, why: 'TOO_LATE' }, null, false)));
    renderRoute('/');
    const region = await screen.findByRole('region', { name: 'Morning shift' });
    expect(within(region).getByText(/Arrivals 30\+ minutes late are not eligible for grace/)).toBeInTheDocument();
    expect(within(region).queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Save note' })).not.toBeInTheDocument();
  });

  test('lưu ghi chú: gửi lateReason; ghi chú đã lưu hiện ra, ô nhập biến mất', async () => {
    const saved: ActionResultDto = {
      kind: 'view',
      view: checkIn('MORNING', lateIn({ kind: 'ineligible', lateMinutes: 40, why: 'TOO_LATE' }, 'Kẹt xe')).view,
    };
    // Sau lượt gửi, trang tải lại /api/today: trả ghi chú đã lưu.
    let note: string | null = null;
    const mock = setup(() => json(morning(lateIn({ kind: 'ineligible', lateMinutes: 40, why: 'TOO_LATE' }, note, note === null))), memberMe, {
      'POST /api/actions': () => {
        note = 'Kẹt xe';
        return json(saved);
      },
    });
    renderRoute('/');
    fireEvent.change(await screen.findByRole('textbox', NOTE_BOX), { target: { value: 'Kẹt xe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual({
      verb: 'lateReason',
      personnelId: 'P1',
      workDate: DAY,
      shift: 'MORNING',
      reason: 'Kẹt xe',
    });
    const region = await screen.findByRole('region', { name: 'Morning shift' });
    expect(await within(region).findByText('Kẹt xe')).toBeInTheDocument();
    expect(within(region).queryByRole('textbox', NOTE_BOX)).not.toBeInTheDocument();
  });
});
