import type {
  LateReminderLineDto,
  LateReminderMonthDto,
  LateReminderPersonDto,
  LateReminderPreviewDto,
  LateReminderSendDto,
} from '@hr-portal/contract';
import { act, fireEvent, screen, within } from '@testing-library/react';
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
  grace: 'NONE',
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
        line({ grace: 'APPROVED' }),
        line({ date: '2026-12-09', shift: 'AFTERNOON', checkIn: '2026-12-09T06:35:00.000Z', lateMinutes: 5 }),
        line({ date: '2026-12-10', checkIn: '2026-12-10T01:18:00.000Z', lateMinutes: 18, grace: 'PENDING' }),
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
  setup([person({ graceWaiting: true, lines: [line({ grace: 'PENDING' })] }), person({ personnelId: 'TNM002', fullName: 'Trần Thị B' })]);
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
  expect(within(a).getByText(SENT_AT, { selector: 'time' })).toHaveAttribute('dateTime', '2026-12-31T04:30:00.000Z');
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

  test('gửi lỗi: báo lỗi và mail vẫn có thể đã đi, không tự gửi lại; bấm Send again là một lượt mới', async () => {
    const mock = setup([person()], { [PREVIEW]: () => json(mail()), [SEND]: () => json(attempt({ result: 'FAILED' })) });
    const dialog = await open();
    await send(dialog);
    expect(
      await within(dialog).findByText(
        `Sending failed ${SENT_AT}. The mail may still have gone out: check Sent Items of the sending mailbox before sending again.`,
      ),
    ).toBeInTheDocument();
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
    expect(button).toHaveAttribute('data-variant', 'outline');
    expect(within(dialog).getByTitle('Mail content')).toBeInTheDocument();
  });
});

describe('gửi cho cả danh sách', () => {
  const B = { personnelId: 'TNM002', fullName: 'Trần Thị B', email: 'b@x.vn', version: 'b1' };
  const C = { personnelId: 'TNM003', fullName: 'Lê Văn C', email: 'c@x.vn', version: 'c1' };
  const sendKey = (id: string) => `POST ${MONTH}/${id}/send`;
  const pending = () => new Promise<Response>(() => undefined);
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));

  const box = (name: string) => screen.findByRole('checkbox', { name: `Send to ${name}` });
  const all = () => screen.findByRole('checkbox', { name: 'Select all' });
  const sendButton = (name: string | RegExp) => screen.findByRole('button', { name });
  /** Bấm Send của danh sách rồi xác nhận. */
  const sendAll = async (name: string) => {
    fireEvent.click(await sendButton(name));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }));
  };

  test('tick sẵn mọi người, trừ người lượt gần nhất đã gửi, chưa rõ hoặc đang gửi; lỗi và đang chờ ân hạn vẫn tick', async () => {
    setup([
      person(),
      person({ ...B, graceWaiting: true }),
      person({ ...C, lastSend: attempt({ result: 'FAILED' }) }),
      person({ personnelId: 'TNM004', fullName: 'Đã Gửi', lastSend: attempt() }),
      person({ personnelId: 'TNM005', fullName: 'Chưa Rõ', lastSend: attempt({ result: 'UNKNOWN' }) }),
      person({ personnelId: 'TNM006', fullName: 'Đang Gửi', lastSend: attempt({ result: 'SENDING' }) }),
    ]);
    renderRoute(PAGE);
    for (const name of ['Nguyễn Văn A', 'Trần Thị B', 'Lê Văn C']) expect(await box(name)).toBeChecked();
    for (const name of ['Đã Gửi', 'Chưa Rõ', 'Đang Gửi']) expect(await box(name)).not.toBeChecked();
    expect(within(await panel('Trần Thị B')).getByText(/grace request is still pending/i)).toBeInTheDocument();
    expect(screen.getByText('3 of 6 selected')).toBeInTheDocument();
    expect(await sendButton('Send 3 mails')).toBeEnabled();
  });

  test('bỏ tick, tick từng người hoặc tất cả; không ai được tick thì Send bị khóa kèm lý do', async () => {
    setup([person(), person({ ...B, lastSend: attempt() })]);
    renderRoute(PAGE);
    fireEvent.click(await box('Nguyễn Văn A'));
    const none = await sendButton('Send');
    expect(none).toBeDisabled();
    expect(none).toHaveAccessibleDescription('Select at least one person to send.');
    expect(none).toHaveAttribute('data-variant', 'outline');

    fireEvent.click(await box('Trần Thị B'));
    expect(await sendButton('Send 1 mail')).toBeEnabled();
    fireEvent.click(await all());
    expect(await box('Nguyễn Văn A')).toBeChecked();
    expect(await all()).toBeChecked();
    fireEvent.click(await all());
    expect(await box('Nguyễn Văn A')).not.toBeChecked();
    expect(await box('Trần Thị B')).not.toBeChecked();
  });

  test('người không có email không tick được và không tính vào số mail', async () => {
    setup([person(), person({ ...B, email: '' })]);
    renderRoute(PAGE);
    expect(await box('Trần Thị B')).toBeDisabled();
    expect(await box('Trần Thị B')).not.toBeChecked();
    expect(await all()).toBeChecked();
    expect(await sendButton('Send 1 mail')).toBeEnabled();
  });

  test('chưa cấu hình gửi: Send bị khóa kèm lý do, vẫn xem được danh sách', async () => {
    setup([], { [`GET ${MONTH}`]: () => json(month([person()], { sendingEnabled: false })) });
    renderRoute(PAGE);
    const button = await sendButton('Send 1 mail');
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Sending is not set up yet.');
    expect(button).toHaveAttribute('data-variant', 'outline');
  });

  test('xác nhận ghi số người sẽ nhận, và bao nhiêu người đã gửi hoặc có thể đã gửi; Cancel thì không gửi gì', async () => {
    const mock = setup([
      person(),
      person({ ...B, lastSend: attempt() }),
      person({ ...C, lastSend: attempt({ result: 'UNKNOWN' }) }),
    ]);
    renderRoute(PAGE);
    fireEvent.click(await sendButton('Send 1 mail'));
    const first = await screen.findByRole('alertdialog', { name: 'Send 1 mail?' });
    expect(first).toHaveAccessibleDescription('1 person will be mailed about 12/2026.');
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(await all());
    fireEvent.click(await sendButton('Send 3 mails'));
    expect(await screen.findByRole('alertdialog', { name: 'Send 3 mails?' })).toHaveAccessibleDescription(
      '3 people will be mailed about 12/2026. 1 was already mailed for this month. 1 may already have been mailed for this month.',
    );
    expect(mock.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
  });

  test('gửi lần lượt từng người đúng bản đang hiện, kết quả hiện ngay khi có; xong thì đếm và bỏ tick người đã gửi', async () => {
    let answerB!: (res: Response) => void;
    let people = [person(), person({ ...B, lastSend: attempt({ id: '3', result: 'FAILED' }) })];
    const mock = setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => json(attempt({ id: '8' })),
      [sendKey('TNM002')]: () => new Promise<Response>((resolve) => (answerB = resolve)),
    });
    renderRoute(PAGE);
    await sendAll('Send 2 mails');

    expect(await screen.findByText('Sending 2 of 2: Trần Thị B')).toBeInTheDocument();
    expect(within(await panel('Nguyễn Văn A')).getByText('Mail sent')).toBeInTheDocument();
    expect(within(await panel('Trần Thị B')).getByText('Sending mail')).toBeInTheDocument();
    expect(callsTo(mock, sendKey('TNM001')).map(bodyOf)).toEqual([{ version: 'v1', lastSendId: null }]);
    expect(callsTo(mock, sendKey('TNM002')).map(bodyOf)).toEqual([{ version: 'b1', lastSendId: '3' }]);

    people = [person({ lastSend: attempt({ id: '8' }) }), person({ ...B, lastSend: attempt({ id: '9' }) })];
    answerB(json(attempt({ id: '9' })));
    expect(await screen.findByText('2 sent, 0 failed, 0 unconfirmed')).toBeInTheDocument();
    expect(await box('Nguyễn Văn A')).not.toBeChecked();
    expect(await box('Trần Thị B')).not.toBeChecked();
    expect(await sendButton('Send')).toBeDisabled();
  });

  test('danh sách tải lại lúc đóng bản xem trước về chậm: không đè kết quả vừa có', async () => {
    let slow: ((res: Response) => void) | null = null;
    let loads = 0;
    setup([], {
      [`GET ${MONTH}`]: () =>
        loads++ === 0 ? json(month([person(), person(B)])) : new Promise<Response>((resolve) => (slow = resolve)),
      [PREVIEW]: () => json(mail()),
      [sendKey('TNM001')]: () => json(attempt({ id: '8' })),
      [sendKey('TNM002')]: pending,
    });
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(slow).not.toBeNull());
    await sendAll('Send 2 mails');
    await screen.findByText('Sending 2 of 2: Trần Thị B');

    // Bản này server đọc lúc mail của A còn đang gửi.
    await act(async () => {
      slow!(json(month([person({ lastSend: attempt({ id: '8', result: 'SENDING' }) }), person(B)])));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const a = await panel('Nguyễn Văn A');
    expect(within(a).getByText('Mail sent')).toBeInTheDocument();
    expect(within(a).queryByText('Sending mail')).not.toBeInTheDocument();
  });

  test('người đầu đang gửi thì chưa gọi người sau; không đổi được tháng và không đổi được tick', async () => {
    const mock = setup([person(), person(B)], { [sendKey('TNM001')]: pending });
    renderRoute(`${PAGE}?month=2026-12`);
    await sendAll('Send 2 mails');
    expect(await screen.findByText('Sending 1 of 2: Nguyễn Văn A')).toBeInTheDocument();
    expect(callsTo(mock, sendKey('TNM002'))).toHaveLength(0);
    expect(await sendButton('Previous month')).toBeDisabled();
    expect(await box('Trần Thị B')).toBeDisabled();
    expect(await all()).toBeDisabled();
    // Link của menu về cùng trang (không có `?month=`) cũng là đổi tháng.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Late reminders' }));
    expect(screen.getByText('Sending 1 of 2: Nguyễn Văn A')).toBeInTheDocument();
  });

  test('lỗi, chưa rõ hoặc số liệu đổi ở một người không dừng những người sau; gửi lại được đúng người lỗi', async () => {
    const reason = 'The data of Lê Văn C changed after you opened this page, so nothing was sent. Review the mail again.';
    const D = person({ personnelId: 'TNM004', fullName: 'Phạm Thị D' });
    let people = [person(), person(B), person(C), D];
    const mock = setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => {
        people = [person({ lastSend: attempt({ id: '1', result: 'FAILED' }) }), ...people.slice(1)];
        return json(attempt({ id: '1', result: 'FAILED' }));
      },
      [sendKey('TNM002')]: () => {
        people = people.with(1, person({ ...B, lastSend: attempt({ id: '2', result: 'UNKNOWN' }) }));
        return json(attempt({ id: '2', result: 'UNKNOWN' }));
      },
      [sendKey('TNM003')]: () => {
        people = people.with(2, person({ ...C, version: 'c2', lines: [line({ lateMinutes: 47 })] }));
        return json({ error: reason }, 409);
      },
      [sendKey('TNM004')]: () => {
        people = people.with(3, { ...D, lastSend: attempt({ id: '4' }) });
        return json(attempt({ id: '4' }));
      },
    });
    renderRoute(PAGE);
    await sendAll('Send 4 mails');

    expect(await screen.findByText('1 sent, 1 failed, 1 unconfirmed, 1 not sent')).toBeInTheDocument();
    const c = await panel('Lê Văn C');
    expect(within(c).getByText(reason)).toBeInTheDocument();
    expect(within(c).getByText('47 min')).toBeInTheDocument();
    expect(await box('Nguyễn Văn A')).toBeChecked();
    expect(screen.getByText(/^Failed mails may still have gone out: check Sent Items/)).toBeInTheDocument();
    for (const name of ['Trần Thị B', 'Lê Văn C', 'Phạm Thị D']) expect(await box(name)).not.toBeChecked();

    // Không tự gửi lại; lượt sau chỉ có người lỗi, kèm id lượt lỗi.
    expect(callsTo(mock, sendKey('TNM001'))).toHaveLength(1);
    await sendAll('Send 1 mail');
    await screen.findByText('0 sent, 1 failed, 0 unconfirmed');
    expect(callsTo(mock, sendKey('TNM001')).map(bodyOf)[1]).toEqual({ version: 'v1', lastSendId: '1' });
    expect(callsTo(mock, sendKey('TNM003'))).toHaveLength(1);

    // HR xem lại rồi tick: gửi bản mới.
    fireEvent.click(await box('Nguyễn Văn A'));
    fireEvent.click(await box('Lê Văn C'));
    await sendAll('Send 1 mail');
    await vi.waitFor(() => expect(callsTo(mock, sendKey('TNM003')).map(bodyOf)[1]).toEqual({ version: 'c2', lastSendId: null }));
  });

  test('người sau cũng đổi số liệu giữa lượt gửi: vẫn gửi theo bản HR đã xem, không theo bản vừa tải lại', async () => {
    let people = [person(), person(B)];
    const mock = setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => {
        people = [person({ version: 'v2' }), person({ ...B, version: 'b2' })];
        return json({ error: 'Changed.' }, 409);
      },
      [sendKey('TNM002')]: () => json({ error: 'Changed too.' }, 409),
    });
    renderRoute(PAGE);
    await sendAll('Send 2 mails');
    await screen.findByText('0 sent, 0 failed, 0 unconfirmed, 2 not sent');
    expect(callsTo(mock, sendKey('TNM002')).map(bodyOf)).toEqual([{ version: 'b1', lastSendId: null }]);
  });

  test('người vừa mất email hoặc hết đủ điều kiện: không gửi, lý do vẫn đọc được kể cả khi người đó rời danh sách', async () => {
    let people = [person(), person(B), person(C)];
    setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => {
        people = [person({ email: '' }), person(B), person(C)];
        return json({ error: 'Nguyễn Văn A has no email address.' }, 404);
      },
      [sendKey('TNM002')]: () => {
        people = [person({ email: '' }), person(C)];
        return json({ error: 'Trần Thị B has no shift more than 15 minutes late in 12/2026.' }, 404);
      },
      [sendKey('TNM003')]: () => json(attempt()),
    });
    renderRoute(PAGE);
    await sendAll('Send 3 mails');
    expect(await screen.findByText('1 sent, 0 failed, 0 unconfirmed, 2 not sent')).toBeInTheDocument();
    expect(within(await panel('Nguyễn Văn A')).getByText('Nguyễn Văn A has no email address.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Trần Thị B' })).not.toBeInTheDocument();
    expect(screen.getByText(/Trần Thị B has no shift more than 15 minutes late/)).toBeInTheDocument();
  });

  test('cả danh sách hết người giữa lượt gửi: kết quả và lý do vẫn còn trên trang', async () => {
    let people = [person()];
    setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => {
        people = [];
        return json({ error: 'Nguyễn Văn A has no shift more than 15 minutes late in 12/2026.' }, 404);
      },
    });
    renderRoute(PAGE);
    await sendAll('Send 1 mail');
    expect(await screen.findByText('0 sent, 0 failed, 0 unconfirmed, 1 not sent')).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn A has no shift more than/)).toBeInTheDocument();
    expect(screen.getByText('Nobody to remind in 12/2026')).toBeInTheDocument();
  });

  test('mất kết nối ở một người mà server vẫn trả lời: lấy kết quả thật nếu có, không thì là chưa rõ, và gửi tiếp', async () => {
    let people = [person(), person(B), person(C)];
    setup([], {
      [`GET ${MONTH}`]: () => json(month(people)),
      [sendKey('TNM001')]: () => {
        people = people.with(0, person({ lastSend: attempt() }));
        return lost();
      },
      [sendKey('TNM002')]: lost,
      [sendKey('TNM003')]: () => json(attempt({ id: '9' })),
    });
    renderRoute(PAGE);
    await sendAll('Send 3 mails');
    expect(await screen.findByText('2 sent, 0 failed, 1 unconfirmed')).toBeInTheDocument();
    expect(within(await panel('Nguyễn Văn A')).queryByText(/No answer from the server/)).not.toBeInTheDocument();
    expect(within(await panel('Trần Thị B')).getByText(/may already have gone out.*Sent Items/)).toBeInTheDocument();
    expect(await box('Trần Thị B')).not.toBeChecked();
  });

  test('không liên lạc được server nữa: dừng, người chưa tới lượt vẫn tick và không bị ghi là chưa rõ', async () => {
    let online = true;
    const mock = setup([], {
      [`GET ${MONTH}`]: () => (online ? json(month([person(), person(B), person(C)])) : lost()),
      [sendKey('TNM001')]: () => {
        online = false;
        return lost();
      },
    });
    renderRoute(PAGE);
    await sendAll('Send 3 mails');
    expect(await screen.findByText('0 sent, 0 failed, 1 unconfirmed')).toBeInTheDocument();
    expect(screen.getByText(/could not be reached, so sending stopped\. 2 people were not mailed/)).toBeInTheDocument();
    expect(callsTo(mock, sendKey('TNM002'))).toHaveLength(0);
    expect(await box('Nguyễn Văn A')).not.toBeChecked();
    expect(await box('Trần Thị B')).toBeChecked();
    expect(await sendButton('Send 2 mails')).toBeEnabled();
  });

  test('rời trang khi đang gửi: không gửi tiếp cho những người còn lại', async () => {
    let answer!: (res: Response) => void;
    const mock = setup([person(), person(B)], {
      [sendKey('TNM001')]: () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    renderRoute(PAGE);
    await sendAll('Send 2 mails');
    await screen.findByText('Sending 1 of 2: Nguyễn Văn A');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('link', { name: 'Export timesheet' }));
    await screen.findByRole('heading', { level: 1, name: 'Export timesheet' });
    answer(json(attempt()));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo(mock, sendKey('TNM002'))).toHaveLength(0);
  });

  test('gửi lại từ dialog sau khi đã tick: tick cũ hết hiệu lực, không gửi lần nữa', async () => {
    let last = attempt();
    setup([], {
      [`GET ${MONTH}`]: () => json(month([person({ lastSend: last })])),
      [PREVIEW]: () => json(mail({ lastSend: last })),
      [sendKey('TNM001')]: () => {
        last = attempt({ id: '8' });
        return json(last);
      },
    });
    renderRoute(PAGE);
    fireEvent.click(await box('Nguyễn Văn A'));
    await openPreview();
    const dialog = await screen.findByRole('dialog', { name: 'Mail to Nguyễn Văn A' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Send again' }));
    await vi.waitFor(() => expect(within(dialog).queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await vi.waitFor(async () => expect(await box('Nguyễn Văn A')).not.toBeChecked());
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
