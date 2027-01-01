import type {
  ActionResultDto,
  ClickUpSyncWeekDto,
  LogworkMonthDto,
  LogworkPersonDto,
} from '@hr-portal/contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routes } from '@/App';
import { SessionProvider } from '@/session';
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

/** Mở ngày đang gập (chỉ hôm nay mở sẵn). */
const openDay = (name: string) => fireEvent.click(within(day(name)).getByRole('button', { name, expanded: false }));

test('liệt kê các ngày mới nhất trước: ngày có dòng, ngày chưa có logwork và ngày nghỉ phép', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}`);
  await screen.findByRole('region', { name: DEC_9 });
  expect(screen.getByText('Add or fix December logwork until 01/01/2027 10:30')).toBeInTheDocument();
  expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([DEC_9, DEC_8, DEC_7]);

  openDay(DEC_8);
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

test('chỉ hôm nay mở sẵn: ngày khác gập các dòng, bấm tiêu đề ngày thì mở rồi đóng; ngày chưa có dòng không có nút gập', async () => {
  const twoDays = month();
  twoDays.days[0] = { ...twoDays.days[1]!, date: '2026-12-09' };
  setup(twoDays);
  renderRoute('/logwork');
  await screen.findByRole('region', { name: DEC_8 });
  expect(within(day(DEC_9)).getByRole('button', { name: DEC_9, expanded: true })).toBeInTheDocument();
  expect(within(day(DEC_9)).getByRole('list', { name: 'Logwork on 09/12/2026' })).toBeInTheDocument();

  // Ngày gập vẫn hiện số dòng và nút thêm dòng.
  const list = () => within(day(DEC_8)).queryByRole('list', { name: 'Logwork on 08/12/2026' });
  expect(list()).not.toBeInTheDocument();
  expect(within(day(DEC_8)).getByText('2 lines')).toBeInTheDocument();
  expect(within(day(DEC_8)).getByRole('button', { name: 'Add line' })).toBeEnabled();
  openDay(DEC_8);
  expect(list()).toBeInTheDocument();
  fireEvent.click(within(day(DEC_8)).getByRole('button', { name: DEC_8, expanded: true }));
  expect(list()).not.toBeInTheDocument();

  expect(within(day(DEC_7)).queryByRole('button', { name: DEC_7 })).not.toBeInTheDocument();
});

test('đường dẫn có #day-…: ngày đó mở sẵn; đóng lại rồi bấm ô của nó trên dải tuần thì mở ra', async () => {
  setup();
  renderRoute(`/logwork/${MONTH}#day-2026-12-08`);
  await screen.findByRole('region', { name: DEC_8 });
  const list = () => within(day(DEC_8)).queryByRole('list', { name: 'Logwork on 08/12/2026' });
  expect(list()).toBeInTheDocument();
  fireEvent.click(within(day(DEC_8)).getByRole('button', { name: DEC_8, expanded: true }));
  expect(list()).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Tue 8/12: 2 lines' }));
  await waitFor(() => expect(list()).toBeInTheDocument());
});

test('thêm dòng vào ngày đang gập: ngày đó mở ra để thấy dòng mới', async () => {
  setup(month(), { 'POST /api/actions': () => json(saved) });
  renderRoute('/logwork');
  fireEvent.click(within(await screen.findByRole('region', { name: DEC_8 })).getByRole('button', { name: 'Add line' }));
  const form = within(screen.getByRole('dialog', { name: 'Add logwork' }));
  fireEvent.keyDown(form.getByRole('combobox', { name: 'Project' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Dev' }));
  fireEvent.change(form.getByRole('textbox', { name: 'Content' }), { target: { value: 'Ghi bù' } });
  fireEvent.click(form.getByRole('button', { name: 'Add line' }));
  expect(await screen.findByRole('list', { name: 'Logwork on 08/12/2026', hidden: true })).toBeInTheDocument();
});

test('dải tuần: ngày thiếu trong tuần là ô dẫn tới ngày đó, ngày thiếu ở tuần khác dẫn tới tuần của nó', async () => {
  vi.setSystemTime(new Date('2026-12-10T05:00:00.000Z'));
  setup(month({ days: [{ date: '2026-12-02', onLeave: false, entries: [] }, ...month().days] }));
  renderRoute('/logwork');
  await screen.findByRole('region', { name: DEC_9 });
  const week = screen.getByRole('navigation', { name: 'Days of W50' });
  const missing = within(week).getByRole('link', { name: 'Wed 9/12: no logwork' });
  expect(missing).toHaveAttribute('href', '/logwork?week=2026-W50#day-2026-12-09');
  expect(within(week).getByRole('link', { name: /^Thu 10\/12: / })).toHaveAttribute('aria-current', 'date');
  // Ngày chưa tới chỉ có số, không dẫn đi đâu.
  expect(within(week).queryByRole('link', { name: /^Fri 11\/12/ })).not.toBeInTheDocument();
  const others = screen.getByRole('navigation', { name: '1 day with no logwork in other weeks' });
  expect(within(others).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Wed 2/12', '/logwork?week=2026-W49#day-2026-12-02'],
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
  expect(screen.getByText('December logwork closed on 01/01/2027 10:30 and can no longer be changed')).toBeInTheDocument();
  openDay(DEC_8);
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

  test('dòng có Chi tiết mặc định thu gọn, bấm Details hiện Chi tiết theo từng mục có tiêu đề, gạch đầu dòng thành danh sách; dòng không có Chi tiết không có nút Details', async () => {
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
    expect([...shown.children].map((c) => c.textContent)).toEqual(['Bước 1dựng routeviết testchạy CI', 'Kết quảchờ review']);
    expect(within(shown).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Bước 1', 'Kết quả']);
    expect(within(shown).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['viết test', 'chạy CI']);

    // Đóng từ giữa Chi tiết dài: dòng logwork phải còn trong màn hình.
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(withLine!.queryByText(/dựng route/)).not.toBeInTheDocument();
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    scroll.mockRestore();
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
  openDay(DEC_8);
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
  openDay(DEC_8);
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
  expect(screen.getByRole('main')).toHaveTextContent('07/12 – 13/12');
  expect(screen.getByRole('navigation', { name: 'Days of W50' })).toBeInTheDocument();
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
  expect(screen.getByRole('main')).toHaveTextContent('30/11 – 06/12');
  expect(screen.getByRole('navigation', { name: 'Days of W49' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'This week' })).toHaveAttribute('href', '/logwork?week=2026-W50');
  expect(screen.getByRole('link', { name: 'Previous week' })).toHaveAttribute('href', '/logwork?week=2026-W48');
  expect(await screen.findByText('No working days to log')).toBeInTheDocument();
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
    openDay(NOV_30);
    expect(within(day(NOV_30)).getByText('Close November')).toBeInTheDocument();
    expect(within(day(NOV_30)).getByText('Closed')).toBeInTheDocument();
    for (const name of ['Add line', 'Edit line', 'Delete line']) expect(within(day(NOV_30)).queryByRole('button', { name })).not.toBeInTheDocument();
    openDay('Tuesday, 01/12/2026');
    expect(within(day('Tuesday, 01/12/2026')).getByRole('button', { name: 'Edit line' })).toBeEnabled();
    expect(within(day(DEC_2)).getByText('No logwork')).toBeInTheDocument();
    expect(within(day(DEC_4)).getByText('No logwork needed')).toBeInTheDocument();
    expect(within(day(DEC_4)).queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
  });

  test('Thứ 7 là ngày làm thay (có trong days): hiện như ngày làm việc; CN không phải thì không hiện', async () => {
    vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z'));
    setup(month({ days: [{ date: '2026-12-12', onLeave: false, entries: [line('S1', '2026-12-12', 'Swap day work')] }, ...month().days] }));
    renderRoute('/logwork?week=2026-W50');
    await screen.findByRole('region', { name: 'Saturday, 12/12/2026' });
    openDay('Saturday, 12/12/2026');
    expect(within(day('Saturday, 12/12/2026')).getByText('Swap day work')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sunday, 13/12/2026' })).not.toBeInTheDocument();
    expect(within(day('Thursday, 10/12/2026')).getByText('No logwork needed')).toBeInTheDocument();
  });

  test('ngày làm thay Thứ 7 thiếu logwork ở tuần khác: có cột Thứ 7 cho nó, Thứ 7 tuần đang xem không phải link', async () => {
    vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z'));
    setup(month({ days: [{ date: '2026-12-14', onLeave: false, entries: [] }, { date: '2026-12-12', onLeave: false, entries: [] }] }));
    renderRoute('/logwork');
    const others = await screen.findByRole('navigation', { name: '1 day with no logwork in other weeks' });
    expect(within(others).getByRole('link', { name: 'Sat 12/12' })).toHaveAttribute('href', '/logwork?week=2026-W50#day-2026-12-12');
    const strip = within(screen.getByRole('navigation', { name: 'Days of W51' }));
    expect(strip.getAllByRole('listitem')).toHaveLength(6);
    expect(strip.getAllByRole('link').map((a) => a.textContent)).toEqual(['Mon 14/12: no lines yet']);
  });

  test('đang tải hoặc tải lỗi: vẫn chuyển tuần được, dải tuần chưa có trạng thái và link', async () => {
    let fail: (r: Response) => void = () => undefined;
    setup(month(), { [PAGE]: () => new Promise<Response>((resolve) => (fail = resolve)) });
    renderRoute('/logwork');
    const strip = await screen.findByRole('navigation', { name: 'Days of W50' });
    const plain = () => {
      expect(within(strip).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Mon 7/12', 'Tue 8/12', 'Wed 9/12', 'Thu 10/12', 'Fri 11/12']);
      expect(within(strip).queryByRole('link')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Previous week' })).toHaveAttribute('href', '/logwork?week=2026-W49');
    };
    plain();
    act(() => fail(json({ error: 'Server error.' }, 500)));
    expect(await screen.findByRole('alert')).toHaveTextContent('Server error.');
    plain();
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
    expect(screen.getByRole('navigation', { name: 'Days of W50' })).toBeInTheDocument();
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

test('danh sách người đang tải: ô Person đứng sẵn chỗ, khóa; tải lỗi thì không có bộ chọn', async () => {
  let fail: (r: Response) => void = () => undefined;
  const pending = new Promise<Response>(() => undefined);
  mockApi({ 'GET /api/me': () => json(headMe), 'GET /api/logwork-people': () => new Promise<Response>((resolve) => (fail = resolve)), [PAGE]: () => pending });
  renderRoute('/logwork');
  expect(await screen.findByRole('combobox', { name: 'Person' })).toBeDisabled();
  act(() => fail(json({ error: 'Server error.' }, 500)));
  await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Person' })).not.toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'Previous week' })).toBeInTheDocument();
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
  openDay(DEC_8);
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

    test('bản nháp có Chi tiết mặc định thu gọn, bấm Details hiện Chi tiết theo từng mục; bản nháp không có Chi tiết không có nút Details', async () => {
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
      expect([...shown.children].map((c) => c.textContent)).toEqual(['Cách làmtách gateway', 'Vướngtest cũ', 'Kết quảchờ review']);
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
  const findPanel = () => screen.findByRole('region', { name: 'Sync to ClickUp' });
  const noPanel = () => expect(screen.queryByRole('region', { name: 'Sync to ClickUp' })).not.toBeInTheDocument();
  const syncButton = () => within(panel()).queryByRole('button', { name: /^Sync W\d\d$/ });
  /** Chờ trang xử lý xong câu trả lời của API sync. */
  const settled = async (mock: ReturnType<typeof mockApi>, key = SYNC) => {
    await waitFor(() => expect(callsTo(mock, key)).toHaveLength(1));
    await act(() => Promise.resolve());
  };

  function setupSync(sync: ClickUpSyncWeekDto, extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({ 'GET /api/me': () => json(clickUpMe), [PAGE]: () => json(month()), [SYNC]: () => json(sync), ...extra });
  }

  test('server chưa bật bản lưu ClickUp: không có panel, không gọi API sync', async () => {
    const mock = setup();
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_8 });
    noPanel();
    expect(callsTo(mock, SYNC)).toHaveLength(0);
  });

  test('đang bật: kết quả sync, link các task, nút sync và link tới Settings; không có công tắc', async () => {
    setupSync(synced);
    renderRoute(`/logwork/${MONTH}`);
    const region = within(await findPanel());
    expect(region.getByText('Synced W50 on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Dev' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-1');
    expect(region.getByRole('link', { name: 'Review' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-2');
    expect(syncButton()).toBeEnabled();
    expect(region.getByRole('link', { name: 'Manage in Settings' })).toHaveAttribute('href', '/cai-dat');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  test('đang tắt mà tuần đã có kết quả sync: vẫn hiện kết quả và link, không có nút sync', async () => {
    setupSync({ ...synced, enabled: false, canSync: false });
    renderRoute(`/logwork/${MONTH}`);
    const region = within(await findPanel());
    expect(region.getByText('Synced W50 on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Dev' })).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Manage in Settings' })).toBeInTheDocument();
    expect(syncButton()).not.toBeInTheDocument();
  });

  test.each([
    ['', null],
    [', Unit chưa có Folder', 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.'],
  ])('đang tắt và tuần chưa từng sync%s: không có panel', async (_, blockedReason) => {
    const mock = setupSync(week({ blockedReason }));
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_8 });
    await settled(mock);
    noPanel();
  });

  test('sync lỗi: hiện lỗi của lần sync gần nhất', async () => {
    setupSync(week({ enabled: true, lastSync: { at: '2026-12-09T03:00:00.000Z', outcome: 'failed', error: 'MS: No sprint list in the ClickUp Folder for this week.' } }));
    renderRoute(`/logwork/${MONTH}`);
    const region = within(await findPanel());
    expect(region.getByText('Sync failed on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(region.getByText('MS: No sprint list in the ClickUp Folder for this week.')).toBeInTheDocument();
  });

  test('Unit chưa có Folder lúc sync: hiện noFolder', async () => {
    setupSync(week({ enabled: true, lastSync: { at: '2026-12-09T03:00:00.000Z', outcome: 'noFolder', error: null } }));
    renderRoute(`/logwork/${MONTH}`);
    expect(within(await findPanel()).getByText('Not synced on 09/12/2026 10:00: your Unit has no ClickUp Folder.')).toBeInTheDocument();
  });

  test('đang tải: không hiện gì', async () => {
    const mock = setupSync(week(), { [SYNC]: () => new Promise<Response>(() => undefined) });
    renderRoute(`/logwork/${MONTH}`);
    await screen.findByRole('region', { name: DEC_8 });
    await settled(mock);
    noPanel();
    expect(within(screen.getByRole('main')).queryByRole('status')).not.toBeInTheDocument();
  });

  test('tải lỗi: báo lỗi trong panel, Retry tải lại', async () => {
    let loads = 0;
    const mock = setupSync(synced, { [SYNC]: () => (loads++ === 0 ? json({ error: 'Server error.' }, 500) : json(synced)) });
    renderRoute(`/logwork/${MONTH}`);
    const region = within(await findPanel());
    expect(region.getByRole('alert')).toHaveTextContent('Server error.');
    fireEvent.click(region.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Synced W50 on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(callsTo(mock, SYNC)).toHaveLength(2);
  });

  test('xem logwork người khác: không có panel, không gọi API sync', async () => {
    const other = month({ person: { personnelId: 'P2', fullName: 'Trần Thị B' } });
    const mock = mockApi({
      'GET /api/me': () => json(meDto('Member', { clickUpArchiveEnabled: true, can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true } })),
      'GET /api/logwork-people': () => json([]),
      [`${PAGE}?person=P2`]: () => json(other),
    });
    renderRoute(`/logwork/${MONTH}?person=P2`);
    await screen.findByRole('region', { name: DEC_8 });
    noPanel();
    expect(callsTo(mock, SYNC)).toHaveLength(0);
  });

  describe('tuần đang xem', () => {
    const W49 = 'GET /api/clickup-sync/2026-W49';
    const w49 = (over: Partial<ClickUpSyncWeekDto> = {}) => week({ week: '2026-W49', enabled: true, ...over });

    const NOV = { 'GET /api/logwork/2026-11': () => json(month({ month: '2026-11', closed: true, days: [] })) };

    test('panel theo tuần đang xem của trang: mặc định tuần này, sang tuần trước thì tải bản của tuần đó', async () => {
      const mock = setupSync(synced, { [W49]: () => json(w49()), ...NOV });
      renderRoute('/logwork');
      expect(within(await findPanel()).getByText('Synced W50 on 09/12/2026 10:00.')).toBeInTheDocument();
      expect(within(panel()).queryByRole('group', { name: 'Week' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('link', { name: 'Previous week' }));
      expect(await screen.findByText('Never synced.')).toBeInTheDocument();
      expect(callsTo(mock, W49)).toHaveLength(1);
    });

    test('đổi tuần mà bản của tuần mới chưa về: không còn kết quả của tuần cũ', async () => {
      const mock = setupSync(synced, { [W49]: () => new Promise<Response>(() => undefined), ...NOV });
      renderRoute('/logwork');
      await findPanel();
      fireEvent.click(screen.getByRole('link', { name: 'Previous week' }));
      await settled(mock, W49);
      noPanel();
    });

    test('tuần không có dòng, không có bản lưu: không có nút Sync', async () => {
      setupSync(week({ enabled: true, canSync: false }));
      renderRoute(`/logwork/${MONTH}`);
      expect(within(await findPanel()).getByText('Never synced.')).toBeInTheDocument();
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
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Sync W49' }));
      expect(await within(panel()).findByText('Synced W49 on 09/12/2026 12:00.')).toBeInTheDocument();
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
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Sync W50' }));
      expect(await within(panel()).findByText('MS: ClickUp 401 Token invalid')).toBeInTheDocument();
      expect(within(panel()).getByText('Sync failed on 09/12/2026 12:00.')).toBeInTheDocument();
    });

    test('server từ chối sync: báo lỗi', async () => {
      setupSync(week({ enabled: true, canSync: true }), {
        'POST /api/clickup-sync/2026-W50': () => json({ error: 'Turn on Sync to ClickUp first.' }, 400),
      });
      renderRoute(`/logwork/${MONTH}`);
      await findPanel();
      fireEvent.click(within(panel()).getByRole('button', { name: 'Sync W50' }));
      expect(await within(panel()).findByRole('alert')).toHaveTextContent('Turn on Sync to ClickUp first.');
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
      expect(await within(await findPanel()).findByRole('button', { name: 'Sync W53' })).toBeEnabled();
      expect(screen.getByRole('main')).toHaveTextContent('28/12 – 03/01');
      expect(screen.getByRole('navigation', { name: 'Days of W53' })).toBeInTheDocument();
      expect(callsTo(mock, 'GET /api/clickup-sync/2026-W53')).toHaveLength(1);
      expect(callsTo(mock, PAGE)).toHaveLength(1);
      expect(callsTo(mock, 'GET /api/logwork/2027-01')).toHaveLength(1);
    });
  });
});

describe('Token cá nhân quản lý ở Settings', () => {
  const MCP_ON = { logworkMcpEnabled: true };

  test.each([
    ['Member xem của mình', memberMe, ''],
    ['Admin xem của mình', meDto('Admin', { employee: memberMe.employee }), ''],
    ['Head xem người khác', meDto('Head'), '?person=P2'],
  ])('%s: không có nút "Connect an AI agent", không gọi API token', async (_, me, query) => {
    const mock = setup(month(), {
      'GET /api/me': () => json({ ...me, ...MCP_ON }),
      'GET /api/logwork-people': () => json([]),
      [`${PAGE}?person=P2`]: () => json(month({ person: { personnelId: 'P2', fullName: 'Trần Thị B' } })),
    });
    renderRoute(`/logwork${query}`);
    await screen.findByRole('region', { name: DEC_8 });
    expect(screen.queryByRole('button', { name: 'Connect an AI agent' })).not.toBeInTheDocument();
    expect(callsTo(mock, 'GET /api/personal-tokens')).toHaveLength(0);
  });
});
