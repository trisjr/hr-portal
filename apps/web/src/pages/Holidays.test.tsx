import type {
  HolidayAddDto,
  HolidayDeleteDto,
  HolidayDto,
  HolidayErrorDto,
  HolidayRenameDto,
  MeDto,
  SwapWorkdayAddDto,
  SwapWorkdayDeleteDto,
  SwapWorkdayDto,
  SwapWorkdayRenameDto,
} from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

const PATH = '/admin/ngay-le';
const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};
const ownerMe: MeDto = { upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };

const day = (date: string, name: string, editable = true): HolidayDto => ({ date, name, editable });
const swap = (date: string, name: string, editable = true): SwapWorkdayDto => ({ date, name, editable });

/** Ngày làm thay theo năm và câu trả lời thay cho `POST`, `PUT` (ví dụ lỗi); không khai báo năm nào thì danh sách rỗng. */
interface SwapSetup {
  lists?: Record<string, SwapWorkdayDto[]>;
  post?: (body: SwapWorkdayAddDto) => Response;
  put?: (body: SwapWorkdayRenameDto) => Response;
}

beforeEach(() => {
  // 09/12/2026 12:00 giờ VN.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T05:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Danh sách mỗi năm sống trong mock: `POST`, `PUT`, `DELETE` thành công thì GET sau thấy thay đổi. `put` thay câu trả
 * lời của `PUT` (ví dụ lỗi).
 */
function setup(
  years: Record<string, HolidayDto[]>,
  me: MeDto = adminMe,
  post?: (body: HolidayAddDto) => Response,
  put?: (body: HolidayRenameDto) => Response,
  swaps: SwapSetup = {},
) {
  const lists = new Map(Object.entries(years));
  const handlers = Object.fromEntries([...lists.keys()].map((y) => [`GET /api/holidays?year=${y}`, () => json(lists.get(y))]));
  const swapLists = new Map(Object.entries(swaps.lists ?? {}));
  const swapYears = new Set([...lists.keys(), ...swapLists.keys()]);
  const swapHandlers = Object.fromEntries(
    [...swapYears].map((y) => [`GET /api/swap-workdays?year=${y}`, () => json(swapLists.get(y) ?? [])]),
  );
  return mockApi({
    'GET /api/me': () => json(me),
    ...handlers,
    ...swapHandlers,
    'POST /api/swap-workdays': (init) => {
      const body = JSON.parse(init?.body as string) as SwapWorkdayAddDto;
      if (swaps.post !== undefined) return swaps.post(body);
      const added = swap(body.date, body.name.trim());
      const y = body.date.slice(0, 4);
      swapLists.set(y, [...(swapLists.get(y) ?? []), added].sort((a, b) => (a.date < b.date ? -1 : 1)));
      return json(added);
    },
    'PUT /api/swap-workdays': (init) => {
      const body = JSON.parse(init?.body as string) as SwapWorkdayRenameDto;
      if (swaps.put !== undefined) return swaps.put(body);
      const y = body.date.slice(0, 4);
      swapLists.set(y, (swapLists.get(y) ?? []).map((s) => (s.date === body.date ? { ...s, name: body.name.trim() } : s)));
      return json(swap(body.date, body.name.trim()));
    },
    'DELETE /api/swap-workdays': (init) => {
      const body = JSON.parse(init?.body as string) as SwapWorkdayDeleteDto;
      const y = body.date.slice(0, 4);
      swapLists.set(y, (swapLists.get(y) ?? []).filter((s) => s.date !== body.date));
      return json(body);
    },
    'POST /api/holidays': (init) => {
      const body = JSON.parse(init?.body as string) as HolidayAddDto;
      if (post !== undefined) return post(body);
      const added: HolidayDto[] = [];
      for (let d = body.from; d <= body.to; d = nextDay(d)) added.push(day(d, body.name.trim()));
      for (const a of added) {
        const y = a.date.slice(0, 4);
        lists.set(y, [...(lists.get(y) ?? []), a].sort((x, z) => (x.date < z.date ? -1 : 1)));
      }
      return json(added);
    },
    'PUT /api/holidays': (init) => {
      const body = JSON.parse(init?.body as string) as HolidayRenameDto;
      if (put !== undefined) return put(body);
      const renamed: HolidayDto[] = [];
      for (const [y, list] of lists) {
        lists.set(
          y,
          list.map((h) => (body.dates.includes(h.date) ? (renamed.push({ ...h, name: body.name.trim() }), renamed.at(-1)!) : h)),
        );
      }
      return json(renamed);
    },
    'DELETE /api/holidays': (init) => {
      const body = JSON.parse(init?.body as string) as HolidayDeleteDto;
      for (const [y, list] of lists) lists.set(y, list.filter((h) => !body.dates.includes(h.date)));
      return json(body);
    },
  });
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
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
  expect(within(await rowOf('Tất niên')).queryByRole('button', { name: /days of/ })).not.toBeInTheDocument();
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

test('CEO vào được trang Ngày lễ như Admin', async () => {
  setup({ '2026': [day('2026-12-31', 'Tất niên')] }, { ...memberMe, can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true }, employee: { ...memberMe.employee!, role: 'CEO' } });
  renderRoute(PATH);
  expect(await table()).toBeInTheDocument();
});

test.each([
  ['Member', memberMe],
  ['Head', { ...memberMe, can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true }, employee: { ...memberMe.employee!, role: 'Head' } }],
] satisfies [string, MeDto][])('%s nhận 403, không gọi API Ngày lễ', async (_role, me) => {
  const mock = setup({}, me);
  renderRoute(PATH);
  expect(await screen.findByText('Only owner, Admin and CEO can access this page.')).toBeInTheDocument();
  expect(mock.mock.calls.filter(([url]) => typeof url === 'string' && url.startsWith('/api/holidays'))).toHaveLength(0);
});

describe('thêm Ngày lễ', () => {
  const openAdd = async () => {
    await screen.findByRole('heading', { name: 'Holidays' });
    fireEvent.click(screen.getByRole('button', { name: 'Add holiday' }));
    return screen.findByRole('dialog', { name: 'Add holiday' });
  };
  /** Chọn ngày trên DatePicker `label`; `back` tháng lùi lại từ tháng đang mở (tháng hiện tại). */
  const pick = (dialog: HTMLElement, label: string, dayName: RegExp, back = 0) => {
    fireEvent.click(within(dialog).getByLabelText(label));
    for (let i = 0; i < back; i++) fireEvent.click(screen.getByRole('button', { name: /previous month/i }));
    fireEvent.click(screen.getByRole('button', { name: dayName }));
  };
  /** Chọn hai ngày, chờ lịch đóng và trả focus về nút ngày, rồi gõ tên (focus ở ô tên) và bấm lưu. */
  const fill = async (dialog: HTMLElement, from: [RegExp, number?], to: [RegExp, number?], name: string) => {
    pick(dialog, 'Start date', from[0], from[1]);
    pick(dialog, 'End date', to[0], to[1]);
    await waitFor(() => expect(within(dialog).getByLabelText('End date')).toHaveFocus());
    const input = within(dialog).getByLabelText('Name');
    input.focus();
    fireEvent.change(input, { target: { value: name } });
    // Trình duyệt chuyển focus sang nút được bấm.
    const submit = within(dialog).getByRole('button', { name: 'Add holiday' });
    submit.focus();
    fireEvent.click(submit);
  };

  test('khoảng toàn ngày tương lai: lưu không hỏi lại, gửi { from, to, name }, dialog đóng, danh sách có dòng mới', async () => {
    const mock = setup({ '2026': [day('2026-12-31', 'Tất niên')] });
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 24th, 2026/], [/December 25th, 2026/], 'Giáng sinh');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(bodyOf(callsTo(mock, 'POST /api/holidays')[0]!)).toEqual({ from: '2026-12-24', to: '2026-12-25', name: 'Giáng sinh' });
    const row = await within(await table()).findByText('Giáng sinh');
    expect(within(row.closest('tr')!).getByText('24/12/2026 – 25/12/2026')).toBeInTheDocument();
  });

  test('lỗi của API hiện trong form, dialog vẫn mở', async () => {
    const error: HolidayErrorDto = { error: 'Already a holiday: 31/12/2026.', field: 'dates' };
    setup({ '2026': [day('2026-12-31', 'Tất niên')] }, adminMe, () => json(error, 400));
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 30th, 2026/], [/December 31st, 2026/], 'Nghỉ cuối năm');
    expect(await within(dialog).findByText('Already a holiday: 31/12/2026.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('End date')).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Add holiday' })).toBeInTheDocument();
  });

  test('lỗi tên hiện dưới ô tên', async () => {
    const error: HolidayErrorDto = { error: 'Enter a holiday name.', field: 'name' };
    setup({ '2026': [] }, adminMe, () => json(error, 400));
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 24th, 2026/], [/December 24th, 2026/], ' ');
    expect(await within(dialog).findByText('Enter a holiday name.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
  });

  test('khoảng có hôm nay hoặc ngày đã qua: hỏi lại trước khi lưu, nói rõ hệ quả; hủy thì không gửi', async () => {
    const mock = setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 8th, 2026/], [/December 10th, 2026/], 'Nghỉ công ty');
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/become L for every employee, even with punches/)).toBeInTheDocument();
    expect(within(confirm).getByText(/Notifications already sent and Admin decisions already recorded are not withdrawn/)).toBeInTheDocument();
    expect(within(confirm).queryByText(/timesheet is already closed/)).not.toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(callsTo(mock, 'POST /api/holidays')).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: 'Add holiday' })).toBeInTheDocument();
  });

  test('xác nhận thì lưu', async () => {
    const mock = setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 9th, 2026/], [/December 9th, 2026/], 'Nghỉ công ty');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Add holiday' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/holidays')).toHaveLength(1));
    expect(await within(await table()).findByText('Nghỉ công ty')).toBeInTheDocument();
  });

  test('xác nhận rồi API báo lỗi: lỗi hiện trong form và ô ngày kết thúc nhận focus', async () => {
    const error: HolidayErrorDto = { error: 'Already a holiday: 09/12/2026.', field: 'dates' };
    setup({ '2026': [] }, adminMe, () => json(error, 400));
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/December 9th, 2026/], [/December 9th, 2026/], 'Nghỉ công ty');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Add holiday' }));
    expect(await within(dialog).findByText('Already a holiday: 09/12/2026.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 50));
    expect(within(dialog).getByLabelText('End date')).toHaveFocus();
  });

  test('có ngày thuộc tháng trước tháng hiện tại: hộp xác nhận nhắc xuất lại bảng công tháng đó', async () => {
    setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAdd();
    await fill(dialog, [/November 30th, 2026/, 1], [/December 1st, 2026/], 'Nghỉ công ty');
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('The 11/2026 timesheet is already closed. After saving, export it again on the Export page.')).toBeInTheDocument();
  });

  test('thêm vào năm khác năm đang xem: trang chuyển sang năm của ngày bắt đầu và có dòng mới', async () => {
    setup({ '2026': [], '2027': [] });
    renderRoute(PATH);
    const dialog = await openAdd();
    for (const label of ['Start date', 'End date']) {
      fireEvent.click(within(dialog).getByLabelText(label));
      fireEvent.click(screen.getByRole('button', { name: /next month/i }));
      fireEvent.click(screen.getByRole('button', { name: /January 1st, 2027/ }));
    }
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tết Dương lịch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add holiday' }));
    expect(await within(await table()).findByText('Tết Dương lịch')).toBeInTheDocument();
    expect(screen.getByText('2027')).toBeInTheDocument();
  });
});

describe('đổi tên Ngày lễ', () => {
  test('dòng gộp: dialog điền sẵn tên, gửi mọi ngày của dòng; không hỏi lại dù ngày đã qua; danh sách có tên mới', async () => {
    const mock = setup({ '2026': [day('2026-12-01', 'Nghi bu'), day('2026-12-02', 'Nghi bu'), day('2026-12-31', 'Tất niên')] });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Nghi bu')).getByRole('button', { name: 'Rename Nghi bu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename holiday' });
    const input = within(dialog).getByLabelText('Name');
    expect(input).toHaveValue('Nghi bu');
    fireEvent.change(input, { target: { value: 'Nghỉ bù' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(bodyOf(callsTo(mock, 'PUT /api/holidays')[0]!)).toEqual({ dates: ['2026-12-01', '2026-12-02'], name: 'Nghỉ bù' });
    expect(await within(await table()).findByText('Nghỉ bù')).toBeInTheDocument();
  });

  test('lỗi tên hiện dưới ô tên, dialog vẫn mở', async () => {
    const error: HolidayErrorDto = { error: 'Enter a holiday name.', field: 'name' };
    setup({ '2026': [day('2026-12-31', 'Tất niên')] }, adminMe, undefined, () => json(error, 400));
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Tất niên')).getByRole('button', { name: 'Rename Tất niên' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename holiday' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a holiday name.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
  });
});

describe('xóa Ngày lễ', () => {
  test('dòng chỉ xem (toàn bộ hoặc một phần) không có nút đổi tên, xóa', async () => {
    setup({
      '2026': [
        day('2026-09-02', 'Quốc khánh', false),
        day('2026-10-31', 'Nghỉ dài', false),
        day('2026-11-01', 'Nghỉ dài'),
      ],
    });
    renderRoute(PATH);
    for (const name of ['Quốc khánh', 'Nghỉ dài']) {
      const row = await rowOf(name);
      expect(within(row).queryByRole('button', { name: `Rename ${name}` })).not.toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: `Delete ${name}` })).not.toBeInTheDocument();
    }
  });

  test('dòng gộp toàn ngày tương lai: chỉ hỏi xóa thường, gửi mọi ngày của dòng, dòng biến mất', async () => {
    const mock = setup({ '2026': [day('2026-12-30', 'Tất niên'), day('2026-12-31', 'Tất niên'), day('2026-12-25', 'Giáng sinh')] });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Tất niên')).getByRole('button', { name: 'Delete Tất niên' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Tất niên?' });
    expect(within(confirm).queryByText(/not withdrawn/)).not.toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo(mock, 'DELETE /api/holidays')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'DELETE /api/holidays')[0]!)).toEqual({ dates: ['2026-12-30', '2026-12-31'] });
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Holiday list' })).queryByText('Tất niên')).not.toBeInTheDocument());
    expect(within(await table()).getByText('Giáng sinh')).toBeInTheDocument();
  });

  test('xóa một ngày trong dòng đã mở: chỉ gửi ngày đó, dòng tách làm hai', async () => {
    const mock = setup({ '2026': [day('2026-12-28', 'Tết'), day('2026-12-29', 'Tết'), day('2026-12-30', 'Tết')] });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Tết')).getByRole('button', { name: 'Show days of Tết' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday, 29/12/2026' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Tết on 29/12/2026?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo(mock, 'DELETE /api/holidays')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'DELETE /api/holidays')[0]!)).toEqual({ dates: ['2026-12-29'] });
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Holiday list' })).getAllByRole('row')).toHaveLength(3));
    expect(screen.getByText('28/12/2026')).toBeInTheDocument();
    expect(screen.getByText('30/12/2026')).toBeInTheDocument();
  });

  test('có hôm nay hoặc ngày đã qua: hộp xác nhận nói rõ hệ quả và nhắc xuất lại tháng đã chốt; hủy thì không gửi', async () => {
    const mock = setup({ '2026': [day('2026-11-30', 'Nghỉ công ty'), day('2026-12-01', 'Nghỉ công ty')] });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Nghỉ công ty')).getByRole('button', { name: 'Delete Nghỉ công ty' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete a holiday on today or past days?' });
    expect(within(confirm).getByText(/go back to normal attendance, computed from punches and leaves/)).toBeInTheDocument();
    expect(within(confirm).getByText(/Notifications already sent and Admin decisions already recorded are not withdrawn/)).toBeInTheDocument();
    expect(within(confirm).getByText('The 11/2026 timesheet is already closed. After saving, export it again on the Export page.')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(callsTo(mock, 'DELETE /api/holidays')).toHaveLength(0);
  });
});

describe('Ngày làm thay', () => {
  const swapTable = () => screen.findByRole('region', { name: 'Swap workday list' });
  const swapRow = async (text: string) => within(await swapTable()).getByText(text).closest('tr') as HTMLElement;
  const openAddSwap = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add swap workday' }));
    return screen.findByRole('dialog', { name: 'Add swap workday' });
  };
  /** Chọn ngày (`back` tháng lùi lại từ tháng hiện tại), gõ tên rồi bấm lưu. */
  const fillSwap = (dialog: HTMLElement, dayName: RegExp, name: string, back = 0) => {
    fireEvent.click(within(dialog).getByLabelText('Date'));
    for (let i = 0; i < back; i++) fireEvent.click(screen.getByRole('button', { name: /previous month/i }));
    fireEvent.click(screen.getByRole('button', { name: dayName }));
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: name } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add swap workday' }));
  };

  test('liệt kê Ngày làm thay của năm đang xem; ngày đã khóa chỉ xem, không có nút đổi tên, xóa', async () => {
    setup({ '2026': [] }, adminMe, undefined, undefined, {
      lists: { '2026': [swap('2026-10-10', 'Làm bù Quốc khánh', false), swap('2026-12-19', 'Làm bù Tết')] },
    });
    renderRoute(PATH);
    expect(await screen.findByRole('heading', { name: 'Swap workdays' })).toBeInTheDocument();
    const rows = within(await swapTable()).getAllByRole('row');
    expect(rows).toHaveLength(3);
    const locked = await swapRow('Làm bù Quốc khánh');
    expect(within(locked).getByText('Saturday, 10/10/2026')).toBeInTheDocument();
    expect(within(locked).getByText('Read-only')).toBeInTheDocument();
    expect(within(locked).queryByRole('button', { name: /Rename|Delete/ })).not.toBeInTheDocument();
    const open = await swapRow('Làm bù Tết');
    expect(within(open).getByText('Saturday, 19/12/2026')).toBeInTheDocument();
    expect(within(open).getByRole('button', { name: 'Rename Làm bù Tết' })).toBeInTheDocument();
  });

  test('năm không có Ngày làm thay: EmptyState', async () => {
    setup({ '2026': [] });
    renderRoute(PATH);
    expect(await screen.findByText('No swap workdays in 2026')).toBeInTheDocument();
  });

  test('thêm ngày tương lai: không hỏi lại, gửi { date, name }, dialog đóng, danh sách có dòng mới', async () => {
    const mock = setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAddSwap();
    fillSwap(dialog, /December 19th, 2026/, 'Làm bù Tết');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(bodyOf(callsTo(mock, 'POST /api/swap-workdays')[0]!)).toEqual({ date: '2026-12-19', name: 'Làm bù Tết' });
    expect(await within(await swapTable()).findByText('Làm bù Tết')).toBeInTheDocument();
  });

  test.each([
    [{ error: 'A swap workday must be a Saturday or Sunday.', field: 'dates' }, 'Date'],
    [{ error: 'Already a holiday: 19/12/2026.', field: 'dates' }, 'Date'],
    [{ error: 'Enter a swap workday name.', field: 'name' }, 'Name'],
  ] satisfies [HolidayErrorDto, string][])('lỗi của API (%j) hiện dưới ô %s, dialog vẫn mở', async (error, label) => {
    setup({ '2026': [] }, adminMe, undefined, undefined, { post: () => json(error, 400) });
    renderRoute(PATH);
    const dialog = await openAddSwap();
    fillSwap(dialog, /December 19th, 2026/, 'Làm bù');
    expect(await within(dialog).findByText(error.error)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog', { name: 'Add swap workday' })).toBeInTheDocument();
  });

  test('thêm hôm nay hoặc ngày đã qua: hỏi lại trước khi lưu, nói rõ hệ quả; hủy thì không gửi', async () => {
    const mock = setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAddSwap();
    fillSwap(dialog, /December 5th, 2026/, 'Làm bù');
    const confirm = await screen.findByRole('alertdialog', { name: 'Add a swap workday on today or a past day?' });
    expect(within(confirm).getByText(/becomes a working day for every employee/)).toBeInTheDocument();
    expect(within(confirm).getByText(/Notifications already sent and Admin decisions already recorded are not withdrawn/)).toBeInTheDocument();
    expect(within(confirm).queryByText(/timesheet is already closed/)).not.toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(callsTo(mock, 'POST /api/swap-workdays')).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: 'Add swap workday' })).toBeInTheDocument();
  });

  test('thêm ngày thuộc tháng đã chốt: hộp xác nhận nhắc xuất lại bảng công; xác nhận thì lưu', async () => {
    const mock = setup({ '2026': [] });
    renderRoute(PATH);
    const dialog = await openAddSwap();
    fillSwap(dialog, /November 28th, 2026/, 'Làm bù', 1);
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('The 11/2026 timesheet is already closed. After saving, export it again on the Export page.')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Add swap workday' }));
    await waitFor(() => expect(callsTo(mock, 'POST /api/swap-workdays')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'POST /api/swap-workdays')[0]!)).toEqual({ date: '2026-11-28', name: 'Làm bù' });
    expect(await within(await swapTable()).findByText('Làm bù')).toBeInTheDocument();
  });

  test('xác nhận rồi API báo lỗi: lỗi hiện dưới ô ngày và ô ngày nhận focus', async () => {
    const error: HolidayErrorDto = { error: 'Already a holiday: 05/12/2026.', field: 'dates' };
    setup({ '2026': [] }, adminMe, undefined, undefined, { post: () => json(error, 400) });
    renderRoute(PATH);
    const dialog = await openAddSwap();
    fillSwap(dialog, /December 5th, 2026/, 'Làm bù');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Add swap workday' }));
    expect(await within(dialog).findByText('Already a holiday: 05/12/2026.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 50));
    expect(within(dialog).getByLabelText('Date')).toHaveFocus();
  });

  test('đổi tên: dialog điền sẵn tên, gửi { date, name }, danh sách có tên mới', async () => {
    const mock = setup({ '2026': [] }, adminMe, undefined, undefined, { lists: { '2026': [swap('2026-12-19', 'Lam bu')] } });
    renderRoute(PATH);
    fireEvent.click(within(await swapRow('Lam bu')).getByRole('button', { name: 'Rename Lam bu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename swap workday' });
    const input = within(dialog).getByLabelText('Name');
    expect(input).toHaveValue('Lam bu');
    fireEvent.change(input, { target: { value: 'Làm bù' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bodyOf(callsTo(mock, 'PUT /api/swap-workdays')[0]!)).toEqual({ date: '2026-12-19', name: 'Làm bù' });
    expect(await within(await swapTable()).findByText('Làm bù')).toBeInTheDocument();
  });

  test('đổi tên lỗi tên: hiện dưới ô tên, dialog vẫn mở', async () => {
    const error: HolidayErrorDto = { error: 'Enter a swap workday name.', field: 'name' };
    setup({ '2026': [] }, adminMe, undefined, undefined, {
      lists: { '2026': [swap('2026-12-19', 'Làm bù')] },
      put: () => json(error, 400),
    });
    renderRoute(PATH);
    fireEvent.click(within(await swapRow('Làm bù')).getByRole('button', { name: 'Rename Làm bù' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename swap workday' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a swap workday name.')).toBeInTheDocument();
  });

  test('xóa: hỏi lại, gửi { date }, dòng biến mất', async () => {
    const mock = setup({ '2026': [] }, adminMe, undefined, undefined, {
      lists: { '2026': [swap('2026-12-19', 'Làm bù'), swap('2026-12-26', 'Làm bù 2')] },
    });
    renderRoute(PATH);
    fireEvent.click(within(await swapRow('Làm bù')).getByRole('button', { name: 'Delete Làm bù' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Làm bù on 19/12/2026?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo(mock, 'DELETE /api/swap-workdays')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'DELETE /api/swap-workdays')[0]!)).toEqual({ date: '2026-12-19' });
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Swap workday list' })).getAllByRole('row')).toHaveLength(2));
    expect(within(await swapTable()).getByText('Làm bù 2')).toBeInTheDocument();
  });

  test('xóa ngày đã qua của tháng đã chốt: hộp xác nhận nói rõ hệ quả và nhắc xuất lại; hủy thì không gửi', async () => {
    const mock = setup({ '2026': [] }, adminMe, undefined, undefined, { lists: { '2026': [swap('2026-11-28', 'Làm bù')] } });
    renderRoute(PATH);
    fireEvent.click(within(await swapRow('Làm bù')).getByRole('button', { name: 'Delete Làm bù' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete a swap workday on today or a past day?' });
    expect(within(confirm).getByText(/Deleting Làm bù on 28\/11\/2026: the day becomes a weekend again/)).toBeInTheDocument();
    expect(within(confirm).getByText(/Notifications already sent and Admin decisions already recorded are not withdrawn/)).toBeInTheDocument();
    expect(within(confirm).getByText('The 11/2026 timesheet is already closed. After saving, export it again on the Export page.')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(callsTo(mock, 'DELETE /api/swap-workdays')).toHaveLength(0);
  });

  test('xóa ngày đã qua của tháng này: hỏi lại không nhắc xuất lại; xác nhận thì gửi', async () => {
    const mock = setup({ '2026': [] }, adminMe, undefined, undefined, { lists: { '2026': [swap('2026-12-05', 'Làm bù')] } });
    renderRoute(PATH);
    fireEvent.click(within(await swapRow('Làm bù')).getByRole('button', { name: 'Delete Làm bù' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete a swap workday on today or a past day?' });
    expect(within(confirm).queryByText(/timesheet is already closed/)).not.toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo(mock, 'DELETE /api/swap-workdays')).toHaveLength(1));
    expect(bodyOf(callsTo(mock, 'DELETE /api/swap-workdays')[0]!)).toEqual({ date: '2026-12-05' });
  });
});
