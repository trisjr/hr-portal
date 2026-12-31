import type {
  LateReminderLineDto,
  LateReminderMonthDto,
  LateReminderPersonDto,
  LateReminderPreviewDto,
  LateReminderSendDto,
} from '@hr-portal/contract';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';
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
  version: 'v1',
  lastSend: null,
  ...over,
});

const month = (people: LateReminderPersonDto[], over: Partial<LateReminderMonthDto> = {}): LateReminderMonthDto => ({
  month: '2026-12',
  onTimeWindowMinutes: 15,
  sendingEnabled: true,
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

const PREVIEW = `GET ${MONTH}/TNM001/preview`;
const mail = (over: Partial<LateReminderPreviewDto> = {}): LateReminderPreviewDto => ({
  to: { fullName: 'Nguyễn Văn A', email: 'a@x.vn' },
  cc: [{ fullName: 'Phạm Head Ocean', email: 'head@x.vn' }],
  subject: 'Tiêu đề của server',
  html: '<p>Nội dung của server</p>',
  version: 'v1',
  lastSend: null,
  ...over,
});
const openPreview = async () =>
  fireEvent.click(within(await panel('Nguyễn Văn A')).getByRole('button', { name: 'Preview mail' }));
const open = async () => {
  renderRoute(PAGE);
  await openPreview();
  return screen.findByRole('dialog', { name: 'Mail to Nguyễn Văn A' });
};

describe('xem trước mail', () => {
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

/** Lượt gửi lúc 31/12/2026 11:30 giờ VN. */
const attempt = (over: Partial<LateReminderSendDto> = {}): LateReminderSendDto => ({
  id: '7',
  at: '2026-12-31T04:30:00.000Z',
  result: 'SENT',
  ...over,
});
const SENT_AT = '31/12/2026 11:30';

test.each<[LateReminderSendDto['result'], string]>([
  ['SENT', 'Mail sent'],
  ['FAILED', 'Mail failed'],
  ['UNKNOWN', 'Mail unconfirmed'],
  ['SENDING', 'Sending mail'],
])('lượt gần nhất trong tháng %s: panel ghi "%s" kèm giờ; người chưa gửi không ghi gì', async (result, label) => {
  setup([person({ lastSend: attempt({ result }) }), person({ personnelId: 'TNM002', fullName: 'Trần Thị B' })]);
  renderRoute(PAGE);
  const a = await panel('Nguyễn Văn A');
  expect(within(a).getByText(label)).toBeInTheDocument();
  expect(within(a).getByText(SENT_AT)).toBeInTheDocument();
  expect(within(await panel('Trần Thị B')).queryByText(/mail (sent|failed|unconfirmed)|sending/i)).not.toBeInTheDocument();
});

describe('gửi mail', () => {
  const SEND = `POST ${MONTH}/TNM001/send`;
  const send = async (dialog: HTMLElement, name = 'Send') =>
    fireEvent.click(await within(dialog).findByRole('button', { name }));

  test('Send gửi đúng bản đang xem; xong thì báo giờ gửi, hết nút Send, và danh sách có kết quả', async () => {
    let sent = false;
    const mock = setup([], {
      [`GET ${MONTH}`]: () => json(month([person({ lastSend: sent ? attempt() : null })])),
      [PREVIEW]: () => json(mail()),
      [SEND]: () => {
        sent = true;
        return json(attempt());
      },
    });
    const dialog = await open();
    await send(dialog);

    expect(await within(dialog).findByText(`Mail sent ${SENT_AT}.`)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();
    expect(callsTo(mock, SEND).map(bodyOf)).toEqual([{ version: 'v1', lastSendId: null }]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(await within(await panel('Nguyễn Văn A')).findByText('Mail sent')).toBeInTheDocument();
  });

  test('bấm hai lần liền nhau chỉ gửi một lần', async () => {
    const mock = setup([person()], { [PREVIEW]: () => json(mail()), [SEND]: () => new Promise<Response>(() => undefined) });
    const button = await within(await open()).findByRole('button', { name: 'Send' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(callsTo(mock, SEND)).toHaveLength(1);
  });

  test('đã từng gửi: dialog ghi lượt trước, nút là Send again và gửi kèm id lượt đó', async () => {
    const mock = setup([person({ lastSend: attempt() })], {
      [PREVIEW]: () => json(mail({ lastSend: attempt() })),
      [SEND]: () => json(attempt({ id: '8' })),
    });
    const dialog = await open();
    expect(await within(dialog).findByText(`Mail sent ${SENT_AT}.`)).toBeInTheDocument();
    await send(dialog, 'Send again');
    expect(callsTo(mock, SEND).map(bodyOf)).toEqual([{ version: 'v1', lastSendId: '7' }]);
  });

  test('gửi lỗi: báo lỗi, không tự gửi lại; bấm Send again là một lượt mới', async () => {
    const mock = setup([person()], { [PREVIEW]: () => json(mail()), [SEND]: () => json(attempt({ result: 'FAILED' })) });
    const dialog = await open();
    await send(dialog);
    expect(await within(dialog).findByText(`Sending failed ${SENT_AT}.`)).toBeInTheDocument();
    expect(callsTo(mock, SEND)).toHaveLength(1);
    await send(dialog, 'Send again');
    expect(callsTo(mock, SEND).map(bodyOf)[1]).toEqual({ version: 'v1', lastSendId: '7' });
  });

  test('không rõ kết quả: báo mail có thể đã đi, xem Sent Items trước khi gửi lại', async () => {
    setup([person()], { [PREVIEW]: () => json(mail()), [SEND]: () => json(attempt({ result: 'UNKNOWN' })) });
    const dialog = await open();
    await send(dialog);
    expect(await within(dialog).findByText(/may already have gone out.*Sent Items/)).toBeInTheDocument();
  });

  test('số liệu đã đổi: hiện câu của server, tải bản mới; gửi lại dùng version mới', async () => {
    let refused = false;
    const mock = setup([person()], {
      [PREVIEW]: () => json(refused ? mail({ subject: 'Tiêu đề mới', version: 'v2' }) : mail()),
      [SEND]: () => {
        if (refused) return json(attempt());
        refused = true;
        return json({ error: 'Nothing was sent. Review the mail again.' }, 409);
      },
    });
    const dialog = await open();
    await send(dialog);
    expect(await within(dialog).findByText('Tiêu đề mới')).toBeInTheDocument();
    expect(within(dialog).getByText('Nothing was sent. Review the mail again.')).toBeInTheDocument();

    await send(dialog);
    expect(await within(dialog).findByText(`Mail sent ${SENT_AT}.`)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Review the mail again/)).not.toBeInTheDocument();
    expect(callsTo(mock, SEND).map(bodyOf)[1]).toEqual({ version: 'v2', lastSendId: null });
  });

  test.each<[string, () => Response | Promise<Response>]>([
    ['mất kết nối', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['server lỗi 500', () => json({ error: 'Internal error' }, 500)],
  ])('%s khi đang gửi: báo mail có thể đã đi, tải lại lượt gần nhất', async (_name, answer) => {
    let asked = false;
    setup([person()], {
      [PREVIEW]: () => json(mail({ lastSend: asked ? attempt({ result: 'SENDING' }) : null })),
      [SEND]: () => {
        asked = true;
        return answer();
      },
    });
    const dialog = await open();
    await send(dialog);
    expect(await within(dialog).findByText(/may already have gone out/)).toBeInTheDocument();
    // Lượt kia còn đang gửi: không bấm Send được, chỉ xem lại được.
    expect(await within(dialog).findByText('A mail is being sent right now.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  test('Check again tải lại kết quả của lượt đang gửi và bỏ câu báo mất kết nối', async () => {
    let last: LateReminderSendDto | null = null;
    setup([person()], {
      [PREVIEW]: () => json(mail({ lastSend: last })),
      [SEND]: () => {
        last = attempt({ result: 'SENDING' });
        return Promise.reject(new TypeError('Failed to fetch'));
      },
    });
    const dialog = await open();
    await send(dialog);
    const again = await within(dialog).findByRole('button', { name: 'Check again' });
    last = attempt();
    fireEvent.click(again);
    expect(await within(dialog).findByText(`Mail sent ${SENT_AT}.`)).toBeInTheDocument();
    expect(within(dialog).queryByText(/may already have gone out/)).not.toBeInTheDocument();
  });

  test('người vừa hết đủ điều kiện: hiện lý do một lần; đóng dialog thì danh sách bỏ người đó', async () => {
    const reason = 'Nguyễn Văn A has no shift more than 15 minutes late in 12/2026.';
    let gone = false;
    setup([], {
      [`GET ${MONTH}`]: () => json(month(gone ? [] : [person()])),
      [PREVIEW]: () => (gone ? json({ error: reason }, 404) : json(mail())),
      [SEND]: () => {
        gone = true;
        return json({ error: reason }, 404);
      },
    });
    const dialog = await open();
    await send(dialog);
    await within(dialog).findByRole('button', { name: 'Retry' });
    expect(within(dialog).getAllByText(reason)).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Nobody to remind in 12/2026')).toBeInTheDocument();
  });

  test('đóng dialog khi đang gửi: có kết quả thì danh sách vẫn cập nhật', async () => {
    let answer!: (res: Response) => void;
    let sent = false;
    setup([], {
      [`GET ${MONTH}`]: () => json(month([person({ lastSend: sent ? attempt() : null })])),
      [PREVIEW]: () => json(mail()),
      [SEND]: () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    const dialog = await open();
    await send(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    sent = true;
    answer(json(attempt()));
    expect(await within(await panel('Nguyễn Văn A')).findByText('Mail sent')).toBeInTheDocument();
  });

  test('chưa cấu hình gửi: xem trước vẫn được, Send bị khóa kèm lý do', async () => {
    setup([], {
      [`GET ${MONTH}`]: () => json(month([person()], { sendingEnabled: false })),
      [PREVIEW]: () => json(mail()),
    });
    const dialog = await open();
    const button = await within(dialog).findByRole('button', { name: 'Send' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Sending is not set up yet.');
    expect(within(dialog).getByTitle('Mail content')).toBeInTheDocument();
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
