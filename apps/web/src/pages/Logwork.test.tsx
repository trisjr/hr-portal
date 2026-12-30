import type {
  ActionResultDto,
  ClickUpSyncWeekDto,
  LogworkMonthDto,
  LogworkPersonDto,
  PersonalAccessTokenCreatedDto,
  PersonalAccessTokenDto,
} from '@hr-portal/contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
import { NO_RIGHTS, OWNER_RIGHTS } from '@/test-permissions';
import { bodyOf, callsTo, json, liveEvents, mockApi, renderRoute } from '@/test-utils';
import { LOGWORK_PROJECTS } from '@/testing/logwork';
import { meDto, memberMe } from '@/testing/me';
import { checkOutView } from '@/testing/today';

// Hôm nay là Thứ 4 09/12/2026 (VN), tuần 2026-W50 (07/12 – 13/12): mặc định trang mở tuần này.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const MONTH = '2026-12';
const PAGE = `GET /api/logwork/${MONTH}`;
const DEC_9 = 'Wednesday, 09/12/2026';
const DEC_8 = 'Tuesday, 08/12/2026';
const DEC_7 = 'Monday, 07/12/2026';

const month = (over: Partial<LogworkMonthDto> = {}): LogworkMonthDto => ({
  month: MONTH,
  person: { personnelId: 'P1', fullName: 'Nguyễn Văn A' },
  required: true,
  closesAt: '2027-01-01T03:30:00.000Z',
  closed: false,
  projects: [
    { name: 'Dev', description: null },
    { name: 'Review', description: null },
  ],
  days: [
    { date: '2026-12-09', onLeave: false, entries: [] },
    {
      date: '2026-12-08',
      onLeave: false,
      entries: [
        {
          lineId: 'L1',
          addedAt: '2026-12-08T02:10:00.000Z',
          project: 'Dev',
          content: 'Build the logwork page',
          links: ['https://github.com/tenomad/hr-portal/pull/1118'],
          detail: null,
        },
        {
          lineId: 'L2',
          addedAt: '2026-12-10T01:30:00.000Z',
          project: 'Review',
          content: 'Review the export PR',
          links: ['https://docs.example.com/specs/logwork/v2/final-design-notes'],
          detail: null,
        },
      ],
    },
    { date: '2026-12-07', onLeave: true, entries: [] },
  ],
  drafts: [],
  ...over,
});

/** Server trả màn Check-out của ngày vừa ghi; trang Logwork bỏ qua và tải lại tháng. */
const saved: ActionResultDto = {
  kind: 'view',
  view: {
    kind: 'checkOut',
    view: checkOutView({ workDate: '2026-12-07', shift: 'AFTERNOON' }),
  },
};

function setup(body: LogworkMonthDto = month(), extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({ 'GET /api/me': () => json(memberMe), [PAGE]: () => json(body), ...extra });
}

const day = (name: string) => screen.getByRole('region', { name });

test('liệt kê các ngày mới nhất trước: ngày có dòng, ngày chưa có logwork và ngày nghỉ phép', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([DEC_9, DEC_8, DEC_7]);

  const lines = within(day(DEC_8)).getByRole('list', { name: 'Logwork on 08/12/2026' });
  expect(within(lines).getByText('Build the logwork page')).toBeInTheDocument();
  expect(within(lines).getByText('Review the export PR')).toBeInTheDocument();
  expect(within(day(DEC_8)).getByText('2 lines')).toBeInTheDocument();
  expect(within(day(DEC_8)).getAllByRole('button', { name: 'Edit line' })).toHaveLength(2);
  expect(within(day(DEC_8)).getAllByRole('button', { name: 'Delete line' })).toHaveLength(2);

  // Hôm nay chưa có dòng chưa phải thiếu logwork (tính lúc cuối ngày): không tô cảnh báo, không vào dải ngày thiếu.
  expect(within(day(DEC_9)).getByText('No lines yet')).toBeInTheDocument();
  expect(within(day(DEC_9)).getByText('Today')).toBeInTheDocument();
  expect(day(DEC_9)).toHaveAttribute('aria-current', 'date');
  expect(within(day(DEC_7)).getByText('On leave')).toBeInTheDocument();
  for (const name of [DEC_9, DEC_8, DEC_7]) expect(within(day(name)).getByRole('button', { name: 'Add line' })).toBeEnabled();
  expect(screen.queryByRole('navigation', { name: /with no logwork/ })).not.toBeInTheDocument();
});

test('mọi ngày của tuần hiện sẵn các dòng, không có nút gập', async () => {
  const twoDays = month();
  twoDays.days[0] = { ...twoDays.days[1]!, date: '2026-12-09' };
  setup(twoDays);
  renderRoute('/logwork');
  await screen.findByRole('region', { name: DEC_8 });
  expect(within(day(DEC_9)).getByRole('list', { name: 'Logwork on 09/12/2026' })).toBeInTheDocument();
  expect(within(day(DEC_8)).getByRole('list', { name: 'Logwork on 08/12/2026' })).toBeInTheDocument();
  for (const name of [DEC_9, DEC_8]) expect(within(day(name)).queryByRole('button', { name })).not.toBeInTheDocument();
});

test('đường dẫn có #day-…: ngày đó mở sẵn', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}#day-2026-12-08`);
  await screen.findByRole('region', { name: DEC_8 });
  expect(within(day(DEC_8)).getByRole('list', { name: 'Logwork on 08/12/2026' })).toBeInTheDocument();
});

test('dải tuần: ngày thiếu trong tuần là ô dẫn tới ngày đó, ngày thiếu ở tuần khác dẫn tới tuần của nó', async () => {
  vi.setSystemTime(new Date('2026-12-10T05:00:00.000Z'));
  setup(month({ days: [{ date: '2026-12-02', onLeave: false, entries: [] }, ...month().days] }));
  renderRoute('/logwork');
  const week = await screen.findByRole('navigation', { name: 'Days of W50' });
  const missing = within(week).getByRole('link', { name: 'Wed 9/12: no logwork' });
  expect(missing).toHaveAttribute('href', '/logwork?week=2026-W50#day-2026-12-09');
  expect(within(week).getByRole('link', { name: /^Thu 10\/12: / })).toHaveAttribute('aria-current', 'date');
  // Ngày chưa tới chỉ có số, không dẫn đi đâu.
  expect(within(week).queryByRole('link', { name: /^Fri 11\/12/ })).not.toBeInTheDocument();
  const others = screen.getByRole('navigation', { name: '1 day with no logwork in other weeks' });
  expect(within(others).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Wed 02/12', '/logwork?week=2026-W49#day-2026-12-02'],
  ]);
  expect(within(day(DEC_9)).getByText('No logwork')).toBeInTheDocument();
  // Bấm ô thì đi tới ngày đó: focus vào ngày, bàn phím đi tiếp từ đây.
  fireEvent.click(missing);
  await waitFor(() => expect(day(DEC_9)).toHaveFocus());
});

test('tháng đã chốt: chỉ xem, không có nút thêm, sửa, xóa', async () => {
  setup(month({ closed: true }));
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_8 });
  expect(screen.getByText('This month closed on 01/01/2027 10:30. Logwork can no longer be changed.')).toBeInTheDocument();
  expect(within(day(DEC_8)).getByText('Build the logwork page')).toBeInTheDocument();
  const main = within(screen.getByRole('main'));
  for (const name of ['Add line', 'Edit line', 'Delete line']) expect(main.queryByRole('button', { name })).not.toBeInTheDocument();
});

test('thêm dòng cho một ngày: gửi addLogwork với ngày đó rồi tải lại tháng', async () => {
  const mock = setup(month(), { 'POST /api/actions': () => json(saved) });
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_7 })).getByRole('button', { name: 'Add line' }));
  const form = within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' });
  fireEvent.keyDown(within(form).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Review' }));
  fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: '  Review the leave flow  ' } });
  fireEvent.change(within(form).getByRole('textbox', { name: 'Links' }), {
    target: { value: ' https://github.com/tenomad/hr-portal/pull/7 \n\nhttps://docs.example.com/a\n' },
  });
  fireEvent.click(within(form).getByRole('button', { name: 'Add line' }));
  await waitFor(() => expect(callsTo(mock, PAGE)).toHaveLength(2));
  const posts = callsTo(mock, 'POST /api/actions');
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0] as never)).toEqual({
    verb: 'addLogwork',
    personnelId: 'P1',
    workDate: '2026-12-07',
    project: 'Review',
    content: 'Review the leave flow',
    links: 'https://github.com/tenomad/hr-portal/pull/7\nhttps://docs.example.com/a',
    detail: '',
  });
});

describe('Chi tiết dòng logwork (#291)', () => {
  const DETAIL = 'Bước 1: dựng route\n- viết test\n- chạy CI\n\nKết quả: chờ review';
  const withDetail = () =>
    month({
      days: [
        {
          date: '2026-12-09',
          onLeave: false,
          entries: [
            { lineId: 'L9', addedAt: '2026-12-09T02:00:00.000Z', project: 'Dev', content: 'API logwork', links: [], detail: DETAIL },
            { lineId: 'L10', addedAt: '2026-12-09T03:00:00.000Z', project: 'Dev', content: 'Họp', links: [], detail: null },
          ],
        },
      ],
    });

  test('form thêm dòng có ô Details không bắt buộc giữa Content và Links, bộ đếm /5000; thêm dòng gửi detail', async () => {
    const mock = setup(month(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
    const form = within(within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' }));
    expect(form.getAllByRole('textbox').map((t) => t.getAttribute('name'))).toEqual(['content', 'detail', 'links']);
    expect(form.getByText('0/5000')).toBeInTheDocument();
    fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Dev' }));
    fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'API logwork' } });
    fireEvent.change(form.getByRole('textbox', { name: 'Details' }), { target: { value: `\n${DETAIL}  ` } });
    expect(form.getByText(`${DETAIL.length}/5000`)).toBeInTheDocument();
    fireEvent.click(form.getByRole('button', { name: 'Add line' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toMatchObject({ verb: 'addLogwork', content: 'API logwork', detail: DETAIL });
  });

  test('dán Chi tiết quá 5000 ký tự sau khi cắt khoảng trắng: giữ nguyên chữ, báo lỗi dưới ô, khóa nút gửi; khoảng trắng hai đầu không tính', async () => {
    setup(month());
    renderRoute(`/logwork/${MONTH}`);
    fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
    const form = within(within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' }));
    fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Dev' }));
    fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'API logwork' } });
    const details = form.getByRole('textbox', { name: 'Details' });
    const tooLong = 'x'.repeat(5001);
    fireEvent.change(details, { target: { value: tooLong } });
    expect(details).toHaveValue(tooLong);
    expect(form.getByText('5001/5000')).toBeInTheDocument();
    expect(form.getByText('Details must be 0 to 5000 characters.')).toBeInTheDocument();
    expect(details).toHaveAttribute('aria-invalid', 'true');
    expect(form.getByRole('button', { name: 'Add line' })).toBeDisabled();

    fireEvent.change(details, { target: { value: `  ${'x'.repeat(5000)}\n\n` } });
    expect(form.getByText('5000/5000')).toBeInTheDocument();
    expect(form.queryByText('Details must be 0 to 5000 characters.')).not.toBeInTheDocument();
    expect(form.getByRole('button', { name: 'Add line' })).toBeEnabled();
  });

  test('dòng có Chi tiết mặc định thu gọn, bấm Details hiện Chi tiết theo từng dòng, gạch đầu dòng thành danh sách; dòng không có Chi tiết không có nút Details', async () => {
    setup(withDetail());
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    const [withLine, without] = within(screen.getByRole('list', { name: 'Logwork on 09/12/2026' })).getAllByRole('listitem').map((l) => within(l));
    expect(without!.queryByRole('button', { name: 'Details' })).not.toBeInTheDocument();
    const toggle = withLine!.getByRole('button', { name: 'Details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(withLine!.queryByText(/Bước 1/)).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const shown = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect([...shown.children].map((c) => c.textContent)).toEqual(['Bước 1: dựng route', 'viết testchạy CI', 'Kết quả: chờ review']);
    expect(within(shown).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['viết test', 'chạy CI']);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(withLine!.queryByText(/dựng route/)).not.toBeInTheDocument();
  });

  test('sửa dòng: ô Details điền sẵn; chỉ đổi Chi tiết cũng lưu được; xóa hết Chi tiết thì gửi detail rỗng', async () => {
    const mock = setup(withDetail(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    fireEvent.click(within(day(DEC_9)).getAllByRole('button', { name: 'Edit line' })[0]!);
    const form = within(screen.getByRole('form', { name: 'Edit logwork line' }));
    const details = form.getByRole('textbox', { name: 'Details' });
    expect(details).toHaveValue(DETAIL);
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(details, { target: { value: `${DETAIL}\nThêm dòng` } });
    expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
    fireEvent.change(details, { target: { value: '   ' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toEqual({
      verb: 'editLogwork',
      personnelId: 'P1',
      workDate: '2026-12-09',
      lineId: 'L9',
      project: 'Dev',
      content: 'API logwork',
      links: '',
      detail: '',
    });
  });

  test('dòng không có Chi tiết: sửa mà không đụng Details vẫn gửi detail rỗng', async () => {
    const mock = setup(withDetail(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    fireEvent.click(within(day(DEC_9)).getAllByRole('button', { name: 'Edit line' })[1]!);
    const form = within(screen.getByRole('form', { name: 'Edit logwork line' }));
    expect(form.getByRole('textbox', { name: 'Details' })).toHaveValue('');
    fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'Họp sprint' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toMatchObject({ lineId: 'L10', content: 'Họp sprint', detail: '' });
  });
});

test('chọn dự án có mô tả: mô tả hiện dưới ô chọn, đổi theo dự án; dự án không có mô tả thì không hiện gì', async () => {
  setup(
    month({
      projects: LOGWORK_PROJECTS.map((p) => (p.name === 'Dev' ? { ...p, description: 'Viết và sửa code' } : p)),
    }),
  );
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
  const form = within(within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' }));
  const pick = async (name: string) => {
    fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name }));
  };
  const shown = () => ['Viết và sửa code', 'Đọc và góp ý PR của người khác'].filter((d) => form.queryByText(d) !== null);
  expect(shown()).toEqual([]);

  await pick('Dev');
  expect(shown()).toEqual(['Viết và sửa code']);

  await pick('Review');
  expect(shown()).toEqual(['Đọc và góp ý PR của người khác']);

  await pick('Meeting');
  expect(shown()).toEqual([]);
});

test('sửa dòng mang dự án đã ngừng dùng hoặc đổi tên: form mở với dự án đó, không hiện mô tả, gửi lại tên đó', async () => {
  const mock = setup(
    month({
      projects: [{ name: 'Dev', description: 'Viết và sửa code' }],
      days: [
        {
          date: '2026-12-09',
          onLeave: false,
          entries: [{ lineId: 'L9', addedAt: '2026-12-09T02:00:00.000Z', project: 'Development', content: 'Old work', links: [], detail: null }],
        },
      ],
    }),
    { 'POST /api/actions': () => json(saved) },
  );
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  fireEvent.click(within(day(DEC_9)).getByRole('button', { name: 'Edit line' }));
  const form = within(screen.getByRole('form', { name: 'Edit logwork line' }));
  expect(form.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Development');
  expect(form.queryByText('Viết và sửa code')).not.toBeInTheDocument();
  fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'Old work, done' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0] as never)).toMatchObject({
    verb: 'editLogwork',
    lineId: 'L9',
    project: 'Development',
    content: 'Old work, done',
  });
});

test('thêm xong một dòng: dialog vẫn mở, form trống, giữ dự án vừa chọn để ghi dòng tiếp', async () => {
  const added = month({
    days: [
      {
        date: '2026-12-09',
        onLeave: false,
        entries: [{ lineId: 'L9', addedAt: '2026-12-09T02:00:00.000Z', project: 'Review', content: 'First', links: [], detail: null }],
      },
    ],
  });
  let loads = 0;
  setup(month(), { [PAGE]: () => json(loads++ === 0 ? month() : added), 'POST /api/actions': () => json(saved) });
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
  const dialog = screen.getByRole('dialog', { name: 'Add logwork' });
  fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Review' }));
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Content' }), { target: { value: 'First' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add line' }));
  await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'Content' })).toHaveValue(''));
  expect(screen.getByRole('dialog', { name: 'Add logwork' })).toBeInTheDocument();
  expect(within(dialog).getByRole('combobox', { name: 'Project' })).toHaveTextContent('Review');
  expect(within(dialog).getByText(/1 line/)).toBeInTheDocument();
});

test('mỗi dòng hiện giờ thêm (dòng ghi bù kèm ngày) và link rút gọn: PR GitHub thành PR #n (#70)', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_8 });
  const lines = within(screen.getByRole('list', { name: 'Logwork on 08/12/2026' })).getAllByRole('listitem');
  const [first, second] = lines.map((l) => within(l));
  expect(first!.getByText('09:10')).toBeInTheDocument();
  expect(first!.getByRole('link', { name: 'PR #1118' })).toHaveAttribute('href', 'https://github.com/tenomad/hr-portal/pull/1118');
  expect(second!.getByText('10/12 08:30')).toBeInTheDocument();
  expect(second!.getByRole('link', { name: 'docs.example.com/…/final-design-notes' })).toHaveAttribute(
    'href',
    'https://docs.example.com/specs/logwork/v2/final-design-notes',
  );
});

test('form thêm dòng không có trạng thái, không có gợi ý (#70)', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
  const form = within(within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' }));
  expect(form.queryByRole('radio')).not.toBeInTheDocument();
  expect(form.queryByRole('list')).not.toBeInTheDocument();
  // Dialog modal ẩn phần còn lại của trang khỏi cây truy cập, nên tìm panel với `hidden`.
  expect(within(screen.getByRole('region', { name: DEC_8, hidden: true })).queryByText(/In progress|Done/)).not.toBeInTheDocument();
});

test('link không phải http(s): form báo lỗi, không gửi được (#70)', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
  const form = within(within(screen.getByRole('dialog', { name: 'Add logwork' })).getByRole('form', { name: 'Add logwork' }));
  fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Dev' }));
  fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'Ship it' } });
  fireEvent.change(form.getByRole('textbox', { name: 'Links' }), { target: { value: 'ftp://example.com/a' } });
  expect(form.getByText('Only http(s) links are accepted.')).toBeInTheDocument();
  expect(form.getByRole('button', { name: 'Add line' })).toBeDisabled();
});

test('server từ chối (tháng vừa chốt): thông báo hiện trong dialog và ở ngày vừa ghi, bản nháp còn nguyên', async () => {
  const text = 'This month is closed. Logwork can no longer be changed.';
  setup(month(), { 'POST /api/actions': () => json({ kind: 'message', text } satisfies ActionResultDto) });
  renderRoute(`/logwork/${MONTH}`);
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_9 })).getByRole('button', { name: 'Add line' }));
  const dialog = screen.getByRole('dialog', { name: 'Add logwork' });
  const form = within(dialog).getByRole('form', { name: 'Add logwork' });
  fireEvent.keyDown(within(form).getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Dev' }));
  fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: 'Build the logwork page' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Add line' }));
  expect(await within(dialog).findByText(text)).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: DEC_9, hidden: true })).getByText(text)).toBeInTheDocument();
  expect(within(dialog).getByRole('textbox', { name: 'Content' })).toHaveValue('Build the logwork page');
});

const OPTIONAL = 'Logwork is optional for you. Days without logwork are not counted as missing.';

test('ghi tự nguyện (required false): liệt kê ngày và dòng, ghi chú logwork không bắt buộc, không cảnh báo thiếu logwork', async () => {
  setup(month({ required: false }));
  renderRoute(`/logwork/${MONTH}`);
  expect(await screen.findByText(OPTIONAL)).toBeInTheDocument();
  expect(within(day(DEC_8)).getByText('Build the logwork page')).toBeInTheDocument();
  expect(within(day(DEC_8)).getAllByRole('button', { name: 'Edit line' })).toHaveLength(2);
  expect(within(day(DEC_9)).getByRole('button', { name: 'Add line' })).toBeEnabled();
  expect(within(day(DEC_9)).getByText('No lines')).toBeInTheDocument();
  expect(within(day(DEC_7)).getByText('On leave')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: /with no logwork/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/^(\d+ missing|All logged|No logwork)$/)).not.toBeInTheDocument();
});

test('ghi tự nguyện, xem logwork người khác: ghi chú nêu tên người đó', async () => {
  mockApi({
    'GET /api/me': () => json(meDto('Member', { can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true } })),
    'GET /api/logwork-people': () => json([]),
    [`${PAGE}?person=P2`]: () => json(month({ required: false, person: { personnelId: 'P2', fullName: 'Trần Thị B' } })),
  });
  renderRoute(`/logwork/${MONTH}?person=P2`);
  expect(await screen.findByText('Logwork is optional for Trần Thị B.')).toBeInTheDocument();
  expect(screen.queryByText(/^(\d+ missing|All logged)$/)).not.toBeInTheDocument();
});

test('người phải logwork (required true): không có ghi chú logwork không bắt buộc', async () => {
  vi.setSystemTime(new Date('2026-12-10T05:00:00.000Z'));
  setup();
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(screen.queryByText(OPTIONAL)).not.toBeInTheDocument();
  expect(within(day(DEC_9)).getByText('No logwork')).toBeInTheDocument();
});

test('/logwork mở tuần này (tuần ISO như Bản lưu ClickUp); tuần này không có tuần sau', async () => {
  const mock = setup();
  renderRoute('/logwork');
  await screen.findByRole('region', { name: DEC_9 });
  expect(callsTo(mock, PAGE)).toHaveLength(1);
  expect(screen.getByRole('main')).toHaveTextContent('W50 · 07/12 – 13/12');
  expect(screen.getByRole('link', { name: 'Previous week' })).toHaveAttribute('href', '/logwork?week=2026-W49');
  expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled();
  expect(screen.queryByRole('link', { name: 'This week' })).not.toBeInTheDocument();
});

test('link tháng cũ /logwork/2026-11 (agent MCP, bookmark): mở tuần cuối tháng đó, có tuần sau và nút về tuần này', async () => {
  mockApi({
    'GET /api/me': () => json(memberMe),
    [PAGE]: () => json(month({ days: [] })),
    'GET /api/logwork/2026-11': () => json(month({ month: '2026-11', closed: true, days: [] })),
  });
  renderRoute('/logwork/2026-11');
  expect(await screen.findByRole('link', { name: 'Next week' })).toHaveAttribute('href', '/logwork?week=2026-W50');
  expect(screen.getByRole('main')).toHaveTextContent('W49 · 30/11 – 06/12');
  expect(screen.getByRole('link', { name: 'This week' })).toHaveAttribute('href', '/logwork?week=2026-W50');
  expect(screen.getByRole('link', { name: 'Previous week' })).toHaveAttribute('href', '/logwork?week=2026-W48');
  expect(await screen.findByText('This week has no working days to log yet.')).toBeInTheDocument();
});

test('tháng sai định dạng: trang không tìm thấy, không gọi API', async () => {
  setup();
  renderRoute('/logwork/2026-13');
  expect(await screen.findByText('Page not found.')).toBeInTheDocument();
});

describe('xem theo tuần', () => {
  const NOV_30 = 'Monday, 30/11/2026';
  const DEC_2 = 'Wednesday, 02/12/2026';
  const DEC_4 = 'Friday, 04/12/2026';
  const line = (lineId: string, date: string, content: string) => ({
    lineId,
    addedAt: `${date}T02:00:00.000Z`,
    project: 'Dev',
    content,
    links: [],
    detail: null,
  });
  // Tháng 11 đã chốt, tháng 12 còn mở; Thứ 6 04/12 là ngày lễ (không có trong `days`).
  const nov = month({ month: '2026-11', closed: true, closesAt: '2026-12-01T03:30:00.000Z', days: [{ date: '2026-11-30', onLeave: false, entries: [line('N1', '2026-11-30', 'Close November')] }] });
  const dec = month({
    days: [
      ...month().days,
      { date: '2026-12-03', onLeave: false, entries: [line('D3', '2026-12-03', 'Thursday work')] },
      { date: '2026-12-02', onLeave: false, entries: [] },
      { date: '2026-12-01', onLeave: false, entries: [line('D1', '2026-12-01', 'Open December')] },
    ],
  });
  const both = () => mockApi({ 'GET /api/me': () => json(memberMe), [PAGE]: () => json(dec), 'GET /api/logwork/2026-11': () => json(nov) });

  test('tuần vắt hai tháng (W49): tải cả hai tháng, ngày tháng đã chốt chỉ xem, ngày tháng còn mở sửa được, ngày lễ không cần logwork', async () => {
    const mock = both();
    renderRoute('/logwork?week=2026-W49');
    await screen.findByRole('region', { name: NOV_30 });
    expect(callsTo(mock, PAGE)).toHaveLength(1);
    expect(callsTo(mock, 'GET /api/logwork/2026-11')).toHaveLength(1);
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining([DEC_4, DEC_2, NOV_30]),
    );
    expect(within(day(NOV_30)).getByText('Close November')).toBeInTheDocument();
    expect(within(day(NOV_30)).getByText('Closed')).toBeInTheDocument();
    for (const name of ['Add line', 'Edit line', 'Delete line']) expect(within(day(NOV_30)).queryByRole('button', { name })).not.toBeInTheDocument();
    expect(within(day('Tuesday, 01/12/2026')).getByRole('button', { name: 'Edit line' })).toBeEnabled();
    expect(within(day(DEC_2)).getByText('No logwork')).toBeInTheDocument();
    expect(within(day(DEC_4)).getByText('No logwork needed')).toBeInTheDocument();
    expect(within(day(DEC_4)).queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
  });

  test('Thứ 7 là ngày làm thay (có trong days): hiện như ngày làm việc; CN không phải thì không hiện', async () => {
    vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z'));
    setup(month({ days: [{ date: '2026-12-12', onLeave: false, entries: [line('S1', '2026-12-12', 'Swap day work')] }, ...month().days] }));
    renderRoute('/logwork?week=2026-W50');
    expect(within(await screen.findByRole('region', { name: 'Saturday, 12/12/2026' })).getByText('Swap day work')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sunday, 13/12/2026' })).not.toBeInTheDocument();
    expect(within(day('Thursday, 10/12/2026')).getByText('No logwork needed')).toBeInTheDocument();
  });

  test('Previous week, Next week đổi ?week=; Back của trình duyệt về lại tuần trước đó', async () => {
    both();
    const router = createMemoryRouter(routes, { initialEntries: ['/logwork'] });
    render(
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>,
    );
    await screen.findByRole('region', { name: DEC_9 });
    fireEvent.click(screen.getByRole('link', { name: 'Previous week' }));
    await screen.findByRole('region', { name: NOV_30 });
    expect(router.state.location.search).toBe('?week=2026-W49');
    expect(screen.queryByRole('region', { name: DEC_9 })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Next week' })).toHaveAttribute('href', '/logwork?week=2026-W50');

    await act(() => router.navigate(-1));
    await screen.findByRole('region', { name: DEC_9 });
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('main')).toHaveTextContent('W50 · 07/12 – 13/12');
  });

  test('link tháng cũ có #day-… và ?person=: mở tuần của ngày đó, giữ #day và người', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/logwork/2026-12?person=P1#day-2026-12-02'] });
    mockApi({
      'GET /api/me': () => json(headMe),
      'GET /api/logwork-people': () => json(PEOPLE),
      [`${PAGE}?person=P1`]: () => json(dec),
      'GET /api/logwork/2026-11?person=P1': () => json(nov),
    });
    render(
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>,
    );
    await screen.findByRole('region', { name: DEC_2 });
    expect(router.state.location).toMatchObject({ pathname: '/logwork', search: '?week=2026-W49&person=P1', hash: '#day-2026-12-02' });
  });

  test('ngày 1, tháng trước chưa chốt (trước 10:30): ngày thiếu của tháng trước có trong dải, dẫn tới tuần của nó', async () => {
    vi.setSystemTime(new Date('2027-02-01T01:00:00.000Z'));
    const mock = mockApi({
      'GET /api/me': () => json(memberMe),
      'GET /api/logwork/2027-02': () => json(month({ month: '2027-02', closesAt: '2027-03-01T03:30:00.000Z', days: [{ date: '2027-02-01', onLeave: false, entries: [] }] })),
      'GET /api/logwork/2027-01': () =>
        json(month({ month: '2027-01', closesAt: '2027-02-01T03:30:00.000Z', days: [{ date: '2027-01-29', onLeave: false, entries: [] }] })),
    });
    renderRoute('/logwork');
    const strip = await screen.findByRole('navigation', { name: '1 day with no logwork in other weeks' });
    expect(within(strip).getByRole('link', { name: 'Fri 29/01' })).toHaveAttribute('href', '/logwork?week=2027-W04#day-2027-01-29');
    expect(callsTo(mock, 'GET /api/logwork/2027-01')).toHaveLength(1);
  });

  test('tuần sai định dạng hoặc không có (W60): trang không tìm thấy', async () => {
    setup();
    renderRoute('/logwork?week=2026-W60');
    expect(await screen.findByText('Page not found.')).toBeInTheDocument();
  });
});

// Người xem là H1, có trong `PEOPLE` và là người của tháng `mine`.
const headMe = meDto('Head', { employee: { personnelId: 'H1', fullName: 'Phạm Head', role: 'Head', unit: 'Ocean' } });
const PEOPLE: LogworkPersonDto[] = [
  { personnelId: 'H1', label: 'H1 - Phạm Head (Ocean)' },
  { personnelId: 'P1', label: 'P1 - Nguyễn Văn A (Ocean)' },
];

test('Member: không có bộ chọn người', async () => {
  const mock = setup();
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(screen.queryByRole('combobox', { name: 'Person' })).not.toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/logwork-people')).toHaveLength(0);
});

test('có seeAttendanceDetail: có bộ chọn người, tải danh sách người đọc được', async () => {
  const viewer = meDto('Member', { can: { ...memberMe.can, seeAttendanceDetail: true } });
  const mock = mockApi({ 'GET /api/me': () => json(viewer), 'GET /api/logwork-people': () => json(PEOPLE), [PAGE]: () => json(month()) });
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(await screen.findByRole('combobox', { name: 'Person' })).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/logwork-people')).toHaveLength(1);
});

test('Head chọn người cùng Unit: tải logwork người đó, chỉ xem, đổi tuần giữ người', async () => {
  const mine = month({ person: { personnelId: 'H1', fullName: 'Phạm Head' } });
  const theirs = `GET /api/logwork/${MONTH}?person=P1`;
  const mock = mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/logwork-people': () => json(PEOPLE),
    [PAGE]: () => json(mine),
    [theirs]: () => json(month()),
  });
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(within(day(DEC_9)).getByRole('button', { name: 'Add line' })).toBeEnabled();

  fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Person' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'P1 - Nguyễn Văn A (Ocean)' }));
  await waitFor(() => expect(callsTo(mock, theirs)).toHaveLength(1));
  expect(await screen.findByText("Nguyễn Văn A's logwork. You can view it but not change it.")).toBeInTheDocument();
  await screen.findByRole('region', { name: DEC_8 });
  expect(within(day(DEC_8)).getByText('Build the logwork page')).toBeInTheDocument();
  const main = within(screen.getByRole('main'));
  for (const name of ['Add line', 'Edit line', 'Delete line']) expect(main.queryByRole('button', { name })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Previous week' })).toHaveAttribute('href', '/logwork?week=2026-W49&person=P1');
});

test('person không được đọc: trang báo không có quyền với lời của server', async () => {
  const text = "You do not have permission to view this person's logwork.";
  mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/logwork-people': () => json(PEOPLE),
    [`GET /api/logwork/${MONTH}?person=X9`]: () => json({ error: text }, 403),
  });
  renderRoute(`/logwork/${MONTH}?person=X9`);
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test('link thẳng tới người không có trong bộ chọn (đã nghỉ): ô chọn vẫn hiện người đó', async () => {
  mockApi({
    'GET /api/me': () => json(headMe),
    'GET /api/logwork-people': () => json(PEOPLE),
    [`GET /api/logwork/${MONTH}?person=X9`]: () => json(month({ person: { personnelId: 'X9', fullName: 'Lý Đã Nghỉ' } })),
  });
  renderRoute(`/logwork/${MONTH}?person=X9`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(await screen.findByRole('combobox', { name: 'Person' })).toHaveTextContent('X9 - Lý Đã Nghỉ');
});

describe('bản nháp logwork (ADR 0011)', () => {
  const draft = (draftId: string, createdAt: string, content: string, detail: string | null = null) => ({
    draftId,
    createdAt,
    project: 'Dev',
    content,
    links: [],
    detail,
  });
  const withDrafts = (over: Partial<LogworkMonthDto> = {}) =>
    month({
      drafts: [draft('draft-1', '2026-12-08T14:00:00.000Z', 'Viết test buổi tối'), draft('draft-2', '2026-12-08T15:00:00.000Z', 'Review PR lúc 22:00')],
      ...over,
    });
  const section = () => screen.getByRole('region', { name: 'Awaiting confirmation' });
  const draftList = () => within(section()).getByRole('list', { name: 'Drafts' });
  const draftItem = (text: string) => within(draftList()).getByText(text).closest('li')!;

  test('chủ thấy mọi bản nháp trong một khu "Awaiting confirmation", không thuộc ngày nào; ngày không có dòng vẫn là No logwork', async () => {
    vi.setSystemTime(new Date('2026-12-10T05:00:00.000Z'));
    setup(withDrafts());
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    expect(within(draftList()).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Viết test buổi tối'),
      expect.stringContaining('Review PR lúc 22:00'),
    ]);
    for (const date of [DEC_9, DEC_8, DEC_7]) {
      expect(within(day(date)).queryByText('Viết test buổi tối')).not.toBeInTheDocument();
    }
    expect(within(day(DEC_9)).getByText('No logwork')).toBeInTheDocument();
    expect(within(day(DEC_8)).getByText('2 lines')).toBeInTheDocument();
    for (const name of ['Confirm draft', 'Edit draft', 'Discard draft']) {
      expect(within(draftItem('Viết test buổi tối')).getByRole('button', { name })).toBeEnabled();
    }
    expect(within(section()).getByRole('button', { name: 'Confirm all drafts' })).toBeEnabled();
    expect(within(draftList()).queryByRole('button', { name: 'Edit line' })).not.toBeInTheDocument();
  });

  test('không có bản nháp: không có khu chờ xác nhận', async () => {
    setup();
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    expect(screen.queryByRole('region', { name: 'Awaiting confirmation' })).not.toBeInTheDocument();
  });

  test('tháng đã chốt vẫn xác nhận, sửa, bỏ được bản nháp', async () => {
    setup(withDrafts({ closed: true }));
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    for (const name of ['Confirm draft', 'Edit draft', 'Discard draft']) {
      expect(within(draftItem('Viết test buổi tối')).getByRole('button', { name })).toBeEnabled();
    }
    expect(within(section()).getByRole('button', { name: 'Confirm all drafts' })).toBeEnabled();
  });

  test('tháng chưa có ngày nào phải logwork: khu bản nháp vẫn hiện', async () => {
    setup(withDrafts({ days: [] }));
    renderRoute(`/logwork/${MONTH}`);
    expect(await screen.findByRole('region', { name: 'Awaiting confirmation' })).toBeInTheDocument();
    expect(screen.getByText('No working days to log')).toBeInTheDocument();
  });

  test('sửa bản nháp: dialog điền sẵn nội dung, gửi editDraft với draftId rồi tải lại tháng', async () => {
    const mock = setup(withDrafts(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: 'Awaiting confirmation' });
    fireEvent.click(within(draftItem('Viết test buổi tối')).getByRole('button', { name: 'Edit draft' }));
    const form = within(screen.getByRole('dialog', { name: 'Edit draft' })).getByRole('form', { name: 'Edit draft' });
    expect(within(form).getByRole('textbox', { name: 'Content' })).toHaveValue('Viết test buổi tối');
    fireEvent.change(within(form).getByRole('textbox', { name: 'Content' }), { target: { value: ' Viết test e2e ' } });
    fireEvent.change(within(form).getByRole('textbox', { name: 'Links' }), { target: { value: 'https://github.com/x/y/pull/3' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(mock, PAGE)).toHaveLength(2));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
      verb: 'editDraft',
      personnelId: 'P1',
      draftId: 'draft-1',
      project: 'Dev',
      content: 'Viết test e2e',
      links: 'https://github.com/x/y/pull/3',
      detail: '',
    });
  });

  describe('Chi tiết của bản nháp (#292)', () => {
    const DETAIL = 'Cách làm: tách gateway\nVướng: test cũ\n\nKết quả: chờ review';
    const detailed = () =>
      month({
        drafts: [draft('draft-1', '2026-12-08T14:00:00.000Z', 'Viết test buổi tối', DETAIL), draft('draft-2', '2026-12-08T15:00:00.000Z', 'Review PR')],
      });

    test('bản nháp có Chi tiết mặc định thu gọn, bấm Details hiện Chi tiết theo từng dòng; bản nháp không có Chi tiết không có nút Details', async () => {
      setup(detailed());
      renderRoute(`/logwork/${MONTH}`);
      await screen.findByRole('region', { name: 'Awaiting confirmation' });
      expect(within(draftItem('Review PR')).queryByRole('button', { name: 'Details' })).not.toBeInTheDocument();
      const item = within(draftItem('Viết test buổi tối'));
      const toggle = item.getByRole('button', { name: 'Details' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(item.queryByText(/Cách làm/)).not.toBeInTheDocument();
      fireEvent.click(toggle);
      const shown = document.getElementById(toggle.getAttribute('aria-controls')!)!;
      expect([...shown.children].map((c) => c.textContent)).toEqual(['Cách làm: tách gateway', 'Vướng: test cũ', 'Kết quả: chờ review']);
    });

    test('sửa bản nháp: ô Details điền sẵn kèm bộ đếm /5000; chỉ đổi Chi tiết cũng lưu được; xóa hết thì gửi detail rỗng, lưu xong dialog đóng', async () => {
      let loads = 0;
      const cleared = month({ drafts: [draft('draft-1', '2026-12-08T14:00:00.000Z', 'Viết test buổi tối'), draft('draft-2', '2026-12-08T15:00:00.000Z', 'Review PR')] });
      const mock = setup(detailed(), { [PAGE]: () => json(loads++ === 0 ? detailed() : cleared), 'POST /api/actions': () => json(saved) });
      renderRoute(`/logwork/${MONTH}`);
      await screen.findByRole('region', { name: 'Awaiting confirmation' });
      fireEvent.click(within(draftItem('Viết test buổi tối')).getByRole('button', { name: 'Edit draft' }));
      const form = within(within(screen.getByRole('dialog', { name: 'Edit draft' })).getByRole('form', { name: 'Edit draft' }));
      expect(form.getAllByRole('textbox').map((t) => t.getAttribute('name'))).toEqual(['content', 'detail', 'links']);
      const details = form.getByRole('textbox', { name: 'Details' });
      expect(details).toHaveValue(DETAIL);
      expect(form.getByText(`${DETAIL.length}/5000`)).toBeInTheDocument();
      expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      fireEvent.change(details, { target: { value: `${DETAIL}\nThêm` } });
      expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
      fireEvent.change(details, { target: { value: '  ' } });
      fireEvent.click(form.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(callsTo(mock, 'POST /api/actions')).toHaveLength(1));
      expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
        verb: 'editDraft',
        personnelId: 'P1',
        draftId: 'draft-1',
        project: 'Dev',
        content: 'Viết test buổi tối',
        links: '',
        detail: '',
      });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit draft' })).not.toBeInTheDocument());
      expect(within(draftItem('Viết test buổi tối')).queryByRole('button', { name: 'Details' })).not.toBeInTheDocument();
    });
  });

  test('bỏ bản nháp: hỏi xác nhận, gửi discardDraft rồi tải lại tháng', async () => {
    const mock = setup(withDrafts(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: 'Awaiting confirmation' });
    fireEvent.click(within(draftItem('Viết test buổi tối')).getByRole('button', { name: 'Discard draft' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Dev: Viết test buổi tối')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(callsTo(mock, PAGE)).toHaveLength(2));
    expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({ verb: 'discardDraft', personnelId: 'P1', draftId: 'draft-1' });
  });

  test('server từ chối sửa bản nháp: lời báo hiện trong dialog, nội dung đang sửa còn nguyên', async () => {
    const text = 'Choose a project from the list.';
    setup(withDrafts(), { 'POST /api/actions': () => json({ kind: 'message', text } satisfies ActionResultDto) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: 'Awaiting confirmation' });
    fireEvent.click(within(draftItem('Viết test buổi tối')).getByRole('button', { name: 'Edit draft' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit draft' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Content' }), { target: { value: 'Đổi nội dung' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Content' })).toHaveValue('Đổi nội dung');
  });

  test('tín hiệu today (agent vừa ghi bản nháp): trang tải lại tháng và hiện bản nháp mới', async () => {
    let loads = 0;
    const mock = setup(month(), { [PAGE]: () => json(loads++ === 0 ? month() : withDrafts()) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    act(() => {
      liveEvents().open();
      liveEvents().emit('today');
    });
    expect(await screen.findByText('Viết test buổi tối')).toBeInTheDocument();
    expect(callsTo(mock, PAGE)).toHaveLength(2);
  });

  test('xác nhận một bản nháp: gửi confirmDraft của bản nháp đó, không kèm ngày, rồi tải lại tháng', async () => {
    const mock = setup(withDrafts(), { 'POST /api/actions': () => json(saved) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: 'Awaiting confirmation' });
    fireEvent.click(within(draftItem('Viết test buổi tối')).getByRole('button', { name: 'Confirm draft' }));
    await waitFor(() => expect(callsTo(mock, PAGE)).toHaveLength(2));
    expect(callsTo(mock, 'POST /api/actions').map((c) => bodyOf(c as never))).toEqual([
      { verb: 'confirmDraft', personnelId: 'P1', draftId: 'draft-1' },
    ]);
  });

  test('xác nhận tất cả: gửi confirmDrafts; server từ chối thì hiện lời báo trong khu bản nháp', async () => {
    const text = 'No drafts were confirmed. Fix these drafts first:\nDev — "Review PR lúc 22:00": Choose a project from the list.';
    const mock = setup(withDrafts(), { 'POST /api/actions': () => json({ kind: 'message', text } satisfies ActionResultDto) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: 'Awaiting confirmation' });
    fireEvent.click(within(section()).getByRole('button', { name: 'Confirm all drafts' }));
    expect(await within(section()).findByRole('status')).toHaveTextContent('Review PR lúc 22:00": Choose a project from the list.');
    expect(callsTo(mock, 'POST /api/actions').map((c) => bodyOf(c as never))).toEqual([{ verb: 'confirmDrafts', personnelId: 'P1' }]);
    await waitFor(() => expect(callsTo(mock, PAGE)).toHaveLength(2));
  });

  test('xem logwork người khác: không có khu bản nháp', async () => {
    mockApi({
      'GET /api/me': () => json(headMe),
      'GET /api/logwork-people': () => json(PEOPLE),
      [`GET /api/logwork/${MONTH}?person=X9`]: () => json(withDrafts({ person: { personnelId: 'X9', fullName: 'Lý Đã Nghỉ' } })),
    });
    renderRoute(`/logwork/${MONTH}?person=X9`);
    await screen.findByRole('region', { name: DEC_9 });
    expect(screen.queryByRole('region', { name: 'Awaiting confirmation' })).not.toBeInTheDocument();
  });
});

describe('Sync ClickUp', () => {
  // Hôm nay Thứ 4 09/12/2026, tuần 2026-W50: tuần đang xem mặc định.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
  });

  const SYNC = 'GET /api/clickup-sync/2026-W50';
  const clickUpMe = meDto('Member', { clickUpArchiveEnabled: true });
  const week = (over: Partial<ClickUpSyncWeekDto> = {}): ClickUpSyncWeekDto => ({
    week: '2026-W50',
    enabled: false,
    blockedReason: null,
    canSync: false,
    lastSync: null,
    tasks: [],
    ...over,
  });
  const synced = week({
    enabled: true,
    canSync: true,
    lastSync: { at: '2026-12-09T03:00:00.000Z', outcome: 'synced', error: null },
    tasks: [
      { project: 'Dev', url: 'https://app.clickup.com/t/task-1' },
      { project: 'Review', url: 'https://app.clickup.com/t/task-2' },
    ],
  });
  const panel = () => screen.getByRole('region', { name: 'Sync to ClickUp' });

  function setupSync(sync: ClickUpSyncWeekDto, extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({ 'GET /api/me': () => json(clickUpMe), [PAGE]: () => json(month()), [SYNC]: () => json(sync), ...extra });
  }

  test('server chưa bật bản lưu ClickUp: không có công tắc, không gọi API sync', async () => {
    const mock = setup();
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_8 });
    expect(screen.queryByRole('switch', { name: 'Sync to ClickUp' })).not.toBeInTheDocument();
    expect(callsTo(mock, SYNC)).toHaveLength(0);
  });

  test('bật: gửi enabled true, hiện kết quả sync của tuần và link các task', async () => {
    const mock = setupSync(week(), { 'PUT /api/clickup-sync': () => json(synced) });
    renderRoute(`/logwork/${MONTH}`);
    const toggle = await screen.findByRole('switch', { name: 'Sync to ClickUp' });
    expect(toggle).not.toBeChecked();
    expect(within(panel()).queryByText(/synced/i)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sync to ClickUp' })).toBeChecked());
    expect(bodyOf(callsTo(mock, 'PUT /api/clickup-sync')[0]!)).toEqual({ enabled: true });
    expect(within(panel()).getByText('Synced 2026-W50 on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(within(panel()).getByRole('link', { name: 'Dev' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-1');
    expect(within(panel()).getByRole('link', { name: 'Review' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-2');
  });

  test('tắt: gửi enabled false', async () => {
    const mock = setupSync(synced, { 'PUT /api/clickup-sync': () => json({ ...synced, enabled: false }) });
    renderRoute(`/logwork/${MONTH}`);
    fireEvent.click(await screen.findByRole('switch', { name: 'Sync to ClickUp' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sync to ClickUp' })).not.toBeChecked());
    expect(bodyOf(callsTo(mock, 'PUT /api/clickup-sync')[0]!)).toEqual({ enabled: false });
  });

  test('sync lỗi: công tắc vẫn bật, hiện lỗi', async () => {
    setupSync(week({ enabled: true, lastSync: { at: '2026-12-09T03:00:00.000Z', outcome: 'failed', error: 'MS: No sprint list in the ClickUp Folder for this week.' } }));
    renderRoute(`/logwork/${MONTH}`);
    expect(await screen.findByRole('switch', { name: 'Sync to ClickUp' })).toBeChecked();
    expect(within(panel()).getByText('Sync failed on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(within(panel()).getByText('MS: No sprint list in the ClickUp Folder for this week.')).toBeInTheDocument();
  });

  test('Unit chưa có Folder lúc sync: hiện noFolder', async () => {
    setupSync(week({ enabled: true, lastSync: { at: '2026-12-09T03:00:00.000Z', outcome: 'noFolder', error: null } }));
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('switch', { name: 'Sync to ClickUp' });
    expect(within(panel()).getByText('Not synced on 09/12/2026 10:00: your Unit has no ClickUp Folder.')).toBeInTheDocument();
  });

  test('không có Unit hay Folder: công tắc khóa và ghi lý do', async () => {
    setupSync(week({ blockedReason: 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.' }));
    renderRoute(`/logwork/${MONTH}`);
    const toggle = await screen.findByRole('switch', { name: 'Sync to ClickUp' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription('Your Unit has no ClickUp Folder yet. Ask an Admin to set one.');
    // Rê chuột lên cả vùng công tắc (công tắc disabled không nhận hover) cũng thấy lý do.
    expect(toggle.closest('label')).toHaveAttribute('title', 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.');
    expect(toggle.closest('label')).toHaveTextContent('Off');
  });

  test('công tắc có chữ trạng thái cạnh nó: Off, bật xong thành On', async () => {
    setupSync(week(), { 'PUT /api/clickup-sync': () => json(synced) });
    renderRoute(`/logwork/${MONTH}`);
    const toggle = await screen.findByRole('switch', { name: 'Sync to ClickUp' });
    expect(toggle.closest('label')).toHaveTextContent('Off');
    expect(toggle.closest('label')).not.toHaveAttribute('title');
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sync to ClickUp' }).closest('label')).toHaveTextContent('On'));
  });

  test('đang tải: panel hiện skeleton, chưa có công tắc', async () => {
    setupSync(week(), { [SYNC]: () => new Promise<Response>(() => undefined) });
    renderRoute(`/logwork/${MONTH}`);
    const region = await screen.findByRole('region', { name: 'Sync to ClickUp' });
    expect(within(region).getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByRole('switch', { name: 'Sync to ClickUp' })).not.toBeInTheDocument();
  });

  test('tải lỗi: báo lỗi trong panel, Retry tải lại', async () => {
    let loads = 0;
    const mock = setupSync(week(), { [SYNC]: () => (loads++ === 0 ? json({ error: 'Server error.' }, 500) : json(week())) });
    renderRoute(`/logwork/${MONTH}`);
    const region = await screen.findByRole('region', { name: 'Sync to ClickUp' });
    expect(await within(region).findByRole('alert')).toHaveTextContent('Server error.');
    fireEvent.click(within(region).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('switch', { name: 'Sync to ClickUp' })).not.toBeChecked();
    expect(callsTo(mock, SYNC)).toHaveLength(2);
  });

  test('đang bật mà Unit mất Folder: vẫn tắt được', async () => {
    const reason = 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.';
    const mock = setupSync(week({ enabled: true, blockedReason: reason }), {
      'PUT /api/clickup-sync': () => json(week({ blockedReason: reason })),
    });
    renderRoute(`/logwork/${MONTH}`);
    const toggle = await screen.findByRole('switch', { name: 'Sync to ClickUp' });
    expect(toggle).toBeEnabled();
    expect(within(panel()).getByText(reason)).toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sync to ClickUp' })).toBeDisabled());
    expect(bodyOf(callsTo(mock, 'PUT /api/clickup-sync')[0]!)).toEqual({ enabled: false });
  });

  test('server từ chối bật: báo lỗi, công tắc giữ trạng thái cũ', async () => {
    setupSync(week(), { 'PUT /api/clickup-sync': () => json({ error: 'Your Unit has no ClickUp Folder yet.' }, 400) });
    renderRoute(`/logwork/${MONTH}`);
    fireEvent.click(await screen.findByRole('switch', { name: 'Sync to ClickUp' }));
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('Your Unit has no ClickUp Folder yet.');
    expect(screen.getByRole('switch', { name: 'Sync to ClickUp' })).not.toBeChecked();
  });

  test('xem logwork người khác: không có công tắc', async () => {
    const other = month({ person: { personnelId: 'P2', fullName: 'Trần Thị B' } });
    const mock = mockApi({
      'GET /api/me': () => json(meDto('Member', { clickUpArchiveEnabled: true, can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true } })),
      'GET /api/logwork-people': () => json([]),
      [`${PAGE}?person=P2`]: () => json(other),
    });
    renderRoute(`/logwork/${MONTH}?person=P2`);
    await screen.findByRole('region', { name: DEC_8 });
    expect(screen.queryByRole('switch', { name: 'Sync to ClickUp' })).not.toBeInTheDocument();
    expect(callsTo(mock, SYNC)).toHaveLength(0);
  });
  describe('tuần đang xem', () => {
    const W49 = 'GET /api/clickup-sync/2026-W49';
    const w49 = (over: Partial<ClickUpSyncWeekDto> = {}) => week({ week: '2026-W49', enabled: true, ...over });
    const syncButton = () => within(panel()).queryByRole('button', { name: 'Sync to ClickUp' });

    const NOV = { 'GET /api/logwork/2026-11': () => json(month({ month: '2026-11', closed: true, days: [] })) };

    test('panel theo tuần đang xem của trang: mặc định tuần này, sang tuần trước thì tải bản của tuần đó', async () => {
      const mock = setupSync(synced, { [W49]: () => json(w49()), ...NOV });
      renderRoute('/logwork');
      await screen.findByRole('switch', { name: 'Sync to ClickUp' });
      expect(within(panel()).getByText('Synced 2026-W50 on 09/12/2026 10:00.')).toBeInTheDocument();
      expect(within(panel()).queryByRole('group', { name: 'Week' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('link', { name: 'Previous week' }));
      expect(await within(await screen.findByRole('region', { name: 'Sync to ClickUp' })).findByText('Never synced.')).toBeInTheDocument();
      expect(callsTo(mock, W49)).toHaveLength(1);
    });

    test('đổi tuần mà bản của tuần mới chưa về: panel hiện skeleton, chưa có công tắc', async () => {
      setupSync(synced, { [W49]: () => new Promise<Response>(() => undefined), ...NOV });
      renderRoute('/logwork?week=2026-W49');
      const region = await screen.findByRole('region', { name: 'Sync to ClickUp' });
      expect(within(region).getByRole('status')).toHaveTextContent('Loading');
      expect(screen.queryByRole('switch', { name: 'Sync to ClickUp' })).not.toBeInTheDocument();
    });

    test('tuần không có dòng, không có bản lưu: không có nút Sync', async () => {
      setupSync(week({ enabled: true, canSync: false }));
      renderRoute(`/logwork/${MONTH}`);
      await screen.findByRole('switch', { name: 'Sync to ClickUp' });
      expect(within(panel()).getByText('Never synced.')).toBeInTheDocument();
      expect(syncButton()).not.toBeInTheDocument();
    });

    test('bấm Sync tuần trước: gửi POST tuần đó, hiện kết quả và link task', async () => {
      const after = w49({
        canSync: true,
        lastSync: { at: '2026-12-09T05:00:00.000Z', outcome: 'synced', error: null },
        tasks: [{ project: 'Dev', url: 'https://app.clickup.com/t/task-9' }],
      });
      const mock = setupSync(synced, {
        [W49]: () => json(w49({ canSync: true })),
        'POST /api/clickup-sync/2026-W49': () => json(after),
        ...NOV,
      });
      renderRoute('/logwork?week=2026-W49');
      fireEvent.click(await within(await screen.findByRole('region', { name: 'Sync to ClickUp' })).findByRole('button', { name: 'Sync to ClickUp' }));
      expect(await within(panel()).findByText('Synced 2026-W49 on 09/12/2026 12:00.')).toBeInTheDocument();
      expect(within(panel()).getByRole('link', { name: 'Dev' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-9');
      expect(callsTo(mock, 'POST /api/clickup-sync/2026-W49')).toHaveLength(1);
    });

    test('sync tay lỗi: hiện lỗi ngay', async () => {
      const failed = week({
        enabled: true,
        canSync: true,
        lastSync: { at: '2026-12-09T05:00:00.000Z', outcome: 'failed', error: 'MS: ClickUp 401 Token invalid' },
      });
      setupSync(week({ enabled: true, canSync: true }), { 'POST /api/clickup-sync/2026-W50': () => json(failed) });
      renderRoute(`/logwork/${MONTH}`);
      fireEvent.click(await within(await screen.findByRole('region', { name: 'Sync to ClickUp' })).findByRole('button', { name: 'Sync to ClickUp' }));
      expect(await within(panel()).findByText('MS: ClickUp 401 Token invalid')).toBeInTheDocument();
      expect(within(panel()).getByText('Sync failed on 09/12/2026 12:00.')).toBeInTheDocument();
    });

    test('server từ chối sync: báo lỗi', async () => {
      setupSync(week({ enabled: true, canSync: true }), {
        'POST /api/clickup-sync/2026-W50': () => json({ error: 'Turn on Sync to ClickUp first.' }, 400),
      });
      renderRoute(`/logwork/${MONTH}`);
      await screen.findByRole('switch', { name: 'Sync to ClickUp' });
      fireEvent.click(within(panel()).getByRole('button', { name: 'Sync to ClickUp' }));
      expect(await within(panel()).findByRole('alert')).toHaveTextContent('Turn on Sync to ClickUp first.');
    });

    test('bật khi đang xem tuần trước: tải lại tuần đang xem', async () => {
      let w49Loads = 0;
      const mock = setupSync(week(), {
        [W49]: () => json(w49Loads++ === 0 ? w49({ enabled: false }) : w49({ canSync: true })),
        'PUT /api/clickup-sync': () => json(synced),
        ...NOV,
      });
      renderRoute('/logwork?week=2026-W49');
      await screen.findByRole('switch', { name: 'Sync to ClickUp' });
      await waitFor(() => expect(callsTo(mock, W49)).toHaveLength(1));
      fireEvent.click(screen.getByRole('switch', { name: 'Sync to ClickUp' }));
      expect(await within(panel()).findByRole('button', { name: 'Sync to ClickUp' })).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Sync to ClickUp' })).toBeChecked();
      expect(within(panel()).getByText('Never synced.')).toBeInTheDocument();
      expect(callsTo(mock, W49)).toHaveLength(2);
    });

    test('tháng đã chốt, xem từ năm sau: link tháng 12 mở 2026-W53 (28/12 – 03/01), vẫn sync được', async () => {
      vi.setSystemTime(new Date('2027-01-20T05:00:00.000Z'));
      const mock = mockApi({
        'GET /api/me': () => json(clickUpMe),
        [PAGE]: () => json(month({ closed: true, closesAt: '2027-01-01T03:30:00.000Z', days: [{ date: '2026-12-31', onLeave: false, entries: [] }] })),
        'GET /api/logwork/2027-01': () => json(month({ month: '2027-01', closesAt: '2027-02-01T03:30:00.000Z', days: [{ date: '2027-01-02', onLeave: false, entries: [] }] })),
        'GET /api/clickup-sync/2026-W53': () => json(week({ week: '2026-W53', enabled: true, canSync: true })),
      });
      renderRoute(`/logwork/${MONTH}`);
      expect(await within(await screen.findByRole('region', { name: 'Sync to ClickUp' })).findByRole('button', { name: 'Sync to ClickUp' })).toBeEnabled();
      expect(screen.getByRole('main')).toHaveTextContent('W53 · 28/12 – 03/01');
      expect(callsTo(mock, 'GET /api/clickup-sync/2026-W53')).toHaveLength(1);
      expect(callsTo(mock, PAGE)).toHaveLength(1);
      expect(callsTo(mock, 'GET /api/logwork/2027-01')).toHaveLength(1);
    });
  });
});

describe('Connect an AI agent', () => {
  const TOKENS = 'GET /api/personal-tokens';
  const mcpMe = meDto('Member', { logworkMcpEnabled: true });
  const token = (over: Partial<PersonalAccessTokenDto> = {}): PersonalAccessTokenDto => ({
    id: 'T1',
    name: 'Claude Code laptop',
    createdAt: '2026-12-01T02:30:00.000Z',
    expiresAt: '2027-03-01T02:30:00.000Z',
    expired: false,
    lastUsedAt: null,
    canSendMessages: false,
    canManageHolidays: false,
    canManageProjects: false,
    ...over,
  });
  const panel = () => screen.getByRole('dialog', { name: 'Connect an AI agent' });
  /** Bấm nút trên header, chờ dialog quản lý token mở. */
  async function openAgent() {
    fireEvent.click(await screen.findByRole('button', { name: 'Connect an AI agent' }));
    return screen.findByRole('dialog', { name: 'Connect an AI agent' });
  }

  function setupAgent(tokens: PersonalAccessTokenDto[], extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({ 'GET /api/me': () => json(mcpMe), [PAGE]: () => json(month()), [TOKENS]: () => json(tokens), ...extra });
  }

  test('tính năng tắt: không có nút, không gọi API token', async () => {
    const mock = setupAgent([], { 'GET /api/me': () => json(memberMe) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    expect(screen.queryByRole('button', { name: 'Connect an AI agent' })).not.toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(0);
  });

  test('nút nằm trên header; danh sách token chỉ tải khi mở dialog', async () => {
    const mock = setupAgent([token()]);
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_9 });
    expect(screen.getByRole('button', { name: 'Connect an AI agent' })).toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(0);
    expect(await within(await openAgent()).findByText('Claude Code laptop')).toBeInTheDocument();
  });

  test('người ghi tự nguyện (ADR 0013): có nút và danh sách token như người phải logwork', async () => {
    const mock = setupAgent([token()], { [PAGE]: () => json(month({ required: false })) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByText(OPTIONAL);
    expect(await within(await openAgent()).findByText('Claude Code laptop')).toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(1);
  });

  test('xem logwork người khác: không có nút, không gọi API token', async () => {
    const other = month({ person: { personnelId: 'P2', fullName: 'Trần Thị B' } });
    const mock = mockApi({
      'GET /api/me': () => json(meDto('Member', { logworkMcpEnabled: true, can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true } })),
      'GET /api/logwork-people': () => json([]),
      [`${PAGE}?person=P2`]: () => json(other),
    });
    renderRoute(`/logwork/${MONTH}?person=P2`);
    await screen.findByRole('region', { name: DEC_8 });
    expect(screen.queryByRole('button', { name: 'Connect an AI agent' })).not.toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(0);
  });

  test('liệt kê token: tên, lần dùng gần nhất ("Never used" khi chưa dùng), hạn và ngày tạo theo ngày giờ VN', async () => {
    setupAgent([
      token(),
      // 18:00 UTC đã sang ngày hôm sau ở VN.
      token({ id: 'T2', name: 'VS Code', createdAt: '2026-11-30T18:00:00.000Z', lastUsedAt: '2026-12-08T03:00:00.000Z' }),
    ]);
    renderRoute(`/logwork/${MONTH}`);
    const list = within(await within(await openAgent()).findByRole('list', { name: 'Your tokens' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(within(first!).getByText('Claude Code laptop')).toBeInTheDocument();
    expect(first).toHaveTextContent('Never used');
    expect(first).toHaveTextContent('Expires 01/03/2027');
    expect(first).toHaveTextContent('Created 01/12/2026');
    expect(within(first!).queryByText('Expired', { selector: '[data-slot="badge"]' })).not.toBeInTheDocument();
    expect(second).toHaveTextContent('Last used 08/12/2026 10:00');
    expect(second).toHaveTextContent('Created 01/12/2026');
    expect(within(panel()).queryByText('No tokens yet')).not.toBeInTheDocument();
  });

  test('chỉ token có quyền gửi Tin agent mang dấu "Can send messages" (#326)', async () => {
    setupAgent([token({ canSendMessages: true }), token({ id: 'T2', name: 'VS Code' })]);
    renderRoute(`/logwork/${MONTH}`);
    const list = within(await within(await openAgent()).findByRole('list', { name: 'Your tokens' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(within(first!).getByText('Can send messages')).toBeInTheDocument();
    expect(within(second!).queryByText('Can send messages')).not.toBeInTheDocument();
  });

  test('chỉ token có quyền quản lý Ngày lễ mang dấu "Can manage holidays" (#343)', async () => {
    setupAgent([token({ canManageHolidays: true }), token({ id: 'T2', name: 'VS Code' })]);
    renderRoute(`/logwork/${MONTH}`);
    const list = within(await within(await openAgent()).findByRole('list', { name: 'Your tokens' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(within(first!).getByText('Can manage holidays')).toBeInTheDocument();
    expect(within(second!).queryByText('Can manage holidays')).not.toBeInTheDocument();
  });

  test('chỉ token có quyền quản lý Dự án logwork mang dấu "Can manage projects" (#346)', async () => {
    setupAgent([token({ canManageProjects: true }), token({ id: 'T2', name: 'VS Code', canSendMessages: true, canManageHolidays: true })]);
    renderRoute(`/logwork/${MONTH}`);
    const list = within(await within(await openAgent()).findByRole('list', { name: 'Your tokens' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(within(first!).getByText('Can manage projects')).toBeInTheDocument();
    expect(within(second!).queryByText('Can manage projects')).not.toBeInTheDocument();
  });

  test('chưa có token: trạng thái trống mời tạo token', async () => {
    setupAgent([]);
    renderRoute(`/logwork/${MONTH}`);
    expect(await within(await openAgent()).findByText('No tokens yet')).toBeInTheDocument();
    expect(within(panel()).getAllByRole('button', { name: 'Create token' }).length).toBeGreaterThan(0);
  });

  test('tải danh sách lỗi: báo lỗi kèm Retry, bấm Retry tải lại', async () => {
    let calls = 0;
    const mock = setupAgent([], { [TOKENS]: () => (calls++ === 0 ? json({ error: 'Database is down.' }, 500) : json([token()])) });
    renderRoute(`/logwork/${MONTH}`);
    const alert = await within(await openAgent()).findByRole('alert');
    expect(alert).toHaveTextContent('Database is down.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await within(panel()).findByText('Claude Code laptop')).toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(2);
  });

  describe('tạo và thu hồi', () => {
    const SECRET = 'sEcReT-0123456789_abcdefghijklmnopqrstuv';
    const created = (): PersonalAccessTokenCreatedDto => ({ token: token({ id: 'T9', name: 'Claude Code laptop' }), secret: SECRET });
    const siteMcp = `${window.location.origin}/mcp`;

    function openCreate() {
      fireEvent.click(within(panel()).getAllByRole('button', { name: 'Create token' })[0]!);
      return within(screen.getByRole('dialog', { name: 'Create token' }));
    }

    test('tạo token: gửi tên và hạn, hiện secret và cả hai cấu hình với URL site và secret thật', async () => {
      let listed = 0;
      const mock = setupAgent([], {
        [TOKENS]: () => json(listed++ === 0 ? [] : [created().token]),
        'POST /api/personal-tokens': () => json(created()),
      });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      expect(form.getByRole('button', { name: 'Create' })).toBeDisabled();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: '  Claude Code laptop  ' } });
      fireEvent.click(form.getByRole('button', { name: '60 days' }));
      fireEvent.click(form.getByRole('button', { name: 'Create' }));

      const dialog = within(await screen.findByRole('dialog', { name: 'Token created' }));
      expect(bodyOf(callsTo(mock, 'POST /api/personal-tokens')[0] as never)).toEqual({ name: 'Claude Code laptop', days: 60, canSendMessages: false, canManageHolidays: false, canManageProjects: false });
      expect(dialog.getByRole('textbox', { name: 'Token' })).toHaveValue(SECRET);
      expect(dialog.getByRole('textbox', { name: 'Claude Code command' })).toHaveValue(
        `claude mcp add --transport http --scope user hr-portal-logwork ${siteMcp} --header "Authorization: Bearer ${SECRET}"`,
      );
      expect(dialog.getByText(/Run this command in a terminal/)).toBeInTheDocument();
      expect(
        JSON.parse(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'VS Code / Copilot entry (~/.copilot/mcp-config.json)' }).value),
      ).toEqual({
        mcpServers: {
          'hr-portal-logwork': { type: 'http', url: siteMcp, headers: { Authorization: `Bearer ${SECRET}` }, tools: ['*'] },
        },
      });
      expect(dialog.getByText(/Add this to your user-level file ~\/\.copilot\/mcp-config\.json/)).toBeInTheDocument();
      expect(dialog.queryByText(/mcp\.json entry/)).not.toBeInTheDocument();
      // Danh sách phía sau đã tải lại và có token mới.
      await waitFor(() => expect(callsTo(mock, TOKENS)).toHaveLength(2));
    });

    test('quyền gửi Tin agent (#326): công tắc mặc định tắt, nói rõ tin mang tên mình; bật thì gửi true', async () => {
      const mock = setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      const send = form.getByRole('switch', { name: 'Send Teams messages' });
      expect(send).not.toBeChecked();
      expect(send).toHaveAccessibleDescription(/Every message carries your name/);
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Laptop' } });
      fireEvent.click(send);
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByRole('dialog', { name: 'Token created' });
      expect(bodyOf(callsTo(mock, 'POST /api/personal-tokens')[0] as never)).toEqual({ name: 'Laptop', days: 30, canSendMessages: true, canManageHolidays: false, canManageProjects: false });
    });

    test('quyền quản lý Ngày lễ (#343): người có quyền thấy công tắc mặc định tắt, bật thì gửi true', async () => {
      const mock = setupAgent([], {
        'GET /api/me': () => json(meDto('Member', { logworkMcpEnabled: true, can: meDto('Admin').can })),
        'GET /api/logwork-people': () => json([]),
        'POST /api/personal-tokens': () => json(created()),
      });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      const manage = form.getByRole('switch', { name: 'Manage holidays' });
      expect(manage).not.toBeChecked();
      expect(manage).toHaveAccessibleDescription(/for the whole company/);
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Laptop' } });
      fireEvent.click(manage);
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByRole('dialog', { name: 'Token created' });
      expect(bodyOf(callsTo(mock, 'POST /api/personal-tokens')[0] as never)).toEqual({ name: 'Laptop', days: 30, canSendMessages: false, canManageHolidays: true, canManageProjects: false });
    });

    test('quyền quản lý Ngày lễ (#343): người không có quyền không thấy công tắc', async () => {
      setupAgent([]);
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      expect(openCreate().queryByRole('switch', { name: 'Manage holidays' })).not.toBeInTheDocument();
    });

    test('quyền quản lý Dự án logwork (#346): Admin và CEO thấy công tắc mặc định tắt, bật thì gửi true', async () => {
      const mock = setupAgent([], {
        'GET /api/me': () => json(meDto('Member', { logworkMcpEnabled: true, can: meDto('Admin').can })),
        'GET /api/logwork-people': () => json([]),
        'POST /api/personal-tokens': () => json(created()),
      });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      const manage = form.getByRole('switch', { name: 'Manage logwork projects' });
      expect(manage).not.toBeChecked();
      expect(manage).toHaveAccessibleDescription(/for the whole company\. You cannot change this later\./);
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Laptop' } });
      fireEvent.click(manage);
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByRole('dialog', { name: 'Token created' });
      expect(bodyOf(callsTo(mock, 'POST /api/personal-tokens')[0] as never)).toEqual({ name: 'Laptop', days: 30, canSendMessages: false, canManageHolidays: false, canManageProjects: true });
    });

    test.each([
      ['Member', NO_RIGHTS],
      ['owner không phải Admin, CEO', OWNER_RIGHTS],
    ])('quyền quản lý Dự án logwork (#346): %s không thấy công tắc', async (_, can) => {
      setupAgent([], {
        'GET /api/me': () => json(meDto('Member', { logworkMcpEnabled: true, can })),
        'GET /api/logwork-people': () => json([]),
      });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      expect(openCreate().queryByRole('switch', { name: 'Manage logwork projects' })).not.toBeInTheDocument();
    });

    test('đóng dialog: secret biến mất; tải lại trang cũng không có lại', async () => {
      setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      const first = renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Claude Code laptop' } });
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByDisplayValue(SECRET);

      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Token created' })).not.toBeInTheDocument());
      expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument();

      first.unmount();
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(SECRET);
    });

    test('Copy chép cấu hình vào clipboard', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Claude Code laptop' } });
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Copy Claude Code command' }));
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          `claude mcp add --transport http --scope user hr-portal-logwork ${siteMcp} --header "Authorization: Bearer ${SECRET}"`,
        ),
      );
    });

    test('tạo lỗi: báo lỗi kèm Retry trong dialog, Retry gửi lại', async () => {
      let posts = 0;
      const mock = setupAgent([], {
        'POST /api/personal-tokens': () => (posts++ === 0 ? json({ error: 'Name must be 1 to 100 characters.' }, 400) : json(created())),
      });
      renderRoute(`/logwork/${MONTH}`);
      await within(await openAgent()).findByText('No tokens yet');
      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'x' } });
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      const alert = await within(screen.getByRole('dialog')).findByRole('alert');
      expect(alert).toHaveTextContent('Name must be 1 to 100 characters.');
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
      expect(await screen.findByRole('dialog', { name: 'Token created' })).toBeInTheDocument();
      expect(callsTo(mock, 'POST /api/personal-tokens')).toHaveLength(2);
    });

    test('thu hồi: token biến khỏi danh sách', async () => {
      let revoked = false;
      const mock = setupAgent([], {
        [TOKENS]: () => json(revoked ? [token({ id: 'T2', name: 'VS Code' })] : [token(), token({ id: 'T2', name: 'VS Code' })]),
        'DELETE /api/personal-tokens/T1': () => {
          revoked = true;
          return json({ id: 'T1' });
        },
      });
      renderRoute(`/logwork/${MONTH}`);
      fireEvent.click(await within(await openAgent()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
      await waitFor(() => expect(within(panel()).queryByText('Claude Code laptop')).not.toBeInTheDocument());
      expect(within(panel()).getByText('VS Code')).toBeInTheDocument();
      expect(callsTo(mock, 'DELETE /api/personal-tokens/T1')).toHaveLength(1);
    });

    test('thu hồi: bấm Revoke mở hộp xác nhận nêu tên token, chưa gọi API', async () => {
      const mock = setupAgent([token()]);
      renderRoute(`/logwork/${MONTH}`);
      fireEvent.click(await within(await openAgent()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('Revoke Claude Code laptop?');
      expect(dialog).toHaveTextContent('stop working immediately');
      expect(callsTo(mock, 'DELETE /api/personal-tokens/T1')).toHaveLength(0);
    });

    test('thu hồi: Cancel không gọi API, token vẫn còn', async () => {
      const mock = setupAgent([token()]);
      renderRoute(`/logwork/${MONTH}`);
      fireEvent.click(await within(await openAgent()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(within(panel()).getByText('Claude Code laptop')).toBeInTheDocument();
      expect(callsTo(mock, 'DELETE /api/personal-tokens/T1')).toHaveLength(0);
    });

    test('thu hồi lỗi: báo lỗi kèm Retry, token vẫn còn; Retry thu hồi lại', async () => {
      let deletes = 0;
      setupAgent([token()], {
        'DELETE /api/personal-tokens/T1': () => (deletes++ === 0 ? json({ error: 'Not found.' }, 404) : json({ id: 'T1' })),
      });
      renderRoute(`/logwork/${MONTH}`);
      fireEvent.click(await within(await openAgent()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
      const alert = await within(panel()).findByRole('alert');
      expect(alert).toHaveTextContent('Not found.');
      expect(within(panel()).getByText('Claude Code laptop')).toBeInTheDocument();
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(deletes).toBe(2));
    });

    test('token API báo hết hạn vẫn hiện, có badge "Expired" và ngày hết hạn', async () => {
      setupAgent([token({ expiresAt: '2026-12-01T02:30:00.000Z', expired: true })]);
      renderRoute(`/logwork/${MONTH}`);
      const row = await within(await openAgent()).findByRole('listitem');
      expect(within(row).getByText('Expired', { selector: '[data-slot="badge"]' })).toBeInTheDocument();
      expect(row).toHaveTextContent('Expired 01/12/2026');
    });
  });
});
