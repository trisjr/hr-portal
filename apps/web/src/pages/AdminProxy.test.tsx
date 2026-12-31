import type {
  ActionResultDto,
  AdminEmployeeOptionDto,
  AttendanceDetailDto,
  AttendanceTableDto,
  AttendanceTableRowDto,
  PunchSlotDto,
  ShiftStatusDto,
} from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';
import { adminMe } from '@/testing/me';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const people: AdminEmployeeOptionDto[] = [
  { personnelId: 'P1', label: 'P1 - Nguyễn Văn A (Dev)' },
  { personnelId: 'P2', label: 'P2 - Lê Thị B' },
  { personnelId: 'P3', label: 'P3 - Trần Văn Đức (Ocean)' },
];

/** Thứ 2. Đồng hồ giả mặc định là 10:00 Thứ 3 giờ VN, nên ngày này đã qua. */
const DAY = '2026-12-07';
const TUESDAY_10H = new Date('2026-12-08T03:00:00.000Z');
const tableUrl = (date: string) => `/api/attendance-detail?from=${date}&to=${date}`;
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+07:00`).toISOString();

function row(
  personnelId: string,
  fullName: string,
  times: Partial<Record<PunchSlotDto, string>>,
  status: { MORNING?: ShiftStatusDto; AFTERNOON?: ShiftStatusDto } = {},
): AttendanceTableRowDto {
  const punch = (slot: PunchSlotDto) => {
    const hhmm = times[slot];
    return { time: hhmm === undefined ? null : at(hhmm), proxyPunch: false, hasPunchNote: false, device: null };
  };
  return {
    personnelId,
    fullName,
    shortName: null,
    unit: 'Dev',
    days: [
      {
        date: DAY,
        outOfScope: false,
        employed: true,
        punches: { inMorning: punch('inMorning'), outMorning: punch('outMorning'), inAfternoon: punch('inAfternoon'), outAfternoon: punch('outAfternoon') },
        shiftStatus: { MORNING: status.MORNING ?? null, AFTERNOON: status.AFTERNOON ?? null },
      },
    ],
  };
}

const table = (rows: AttendanceTableRowDto[], holiday = false, date = DAY, weekend = false): AttendanceTableDto => ({
  days: [weekend ? { date, holiday, weekend } : { date, holiday }],
  rows,
  shifts: { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } },
});

const P1_ROW = row('P1', 'Nguyễn Văn A', { inMorning: '08:47', inAfternoon: '13:28', outAfternoon: '17:35' }, { MORNING: 'LATE', AFTERNOON: 'ON_TIME' });
const TABLE = table([P1_ROW, row('P2', 'Lê Thị B', {}), row('P3', 'Trần Văn Đức', { inMorning: '07:58' })]);

/** Bảng cho Everyone: P4 nghỉ phép cả ngày; Afternoon Out đủ người. */
const BULK_TABLE = table([
  P1_ROW,
  row('P2', 'Lê Thị B', { outAfternoon: '17:31' }),
  row('P3', 'Trần Văn Đức', { inMorning: '07:58', outAfternoon: '17:40' }),
  row('P4', 'Phạm Thị Nghỉ', {}, { MORNING: 'P', AFTERNOON: 'P' }),
  row('P5', 'Hoàng Văn E', { outAfternoon: '17:32' }),
]);

const P1_DETAIL: AttendanceDetailDto = {
  person: { personnelId: 'P1', fullName: 'Nguyễn Văn A' },
  date: DAY,
  slots: [
    {
      slot: 'inMorning',
      time: at('08:47'),
      source: 'self',
      device: { ip: '198.51.100.4', userAgent: 'Mozilla/5.0 (iPhone)', label: 'iPhone · Safari' },
      note: null,
    },
    { slot: 'outMorning', time: null, source: null, device: null, note: null },
    { slot: 'inAfternoon', time: at('13:28'), source: 'proxy', device: null, note: null },
    { slot: 'outAfternoon', time: at('17:35'), source: 'self', device: 'expired', note: null },
  ],
};

const notice = (title: string, lines: string[]): ActionResultDto => ({ kind: 'view', view: { kind: 'notice', title, lines } });

function setup(extra: Parameters<typeof mockApi>[0] = {}, now = TUESDAY_10H) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  return mockApi({
    'GET /api/me': () => json(adminMe),
    'GET /api/admin/employees': () => json(people),
    [`GET ${tableUrl(DAY)}`]: () => json(TABLE),
    [`GET /api/attendance-detail/${DAY}/P1`]: () => json(P1_DETAIL),
    [`GET /api/attendance-detail/${DAY}/P2`]: () => json({ error: 'Not found.' }, 404),
    ...extra,
  });
}

const radio = (name: string | RegExp) => screen.findByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const employee = () => screen.getByRole('combobox', { name: /^Employee/ });
const slotNames = () => screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'));

test('chấm hộ một người: tìm nhân viên không cần dấu, xem 4 mốc kèm nguồn và trạng thái ca, ghi mốc thiếu theo giờ ca', async () => {
  let detail = P1_DETAIL;
  const mock = setup({
    [`GET /api/attendance-detail/${DAY}/P1`]: () => json(detail),
    'POST /api/actions': () => {
      detail = {
        ...P1_DETAIL,
        slots: P1_DETAIL.slots.map((s) => (s.slot === 'outMorning' ? { ...s, time: at('12:00'), source: 'proxy' as const } : s)),
      };
      return json(notice('Proxy punch', ['Recorded Morning Out at 12:00 on 07/12/2026 for Nguyễn Văn A (P1).']));
    },
  });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);

  expect(await screen.findByRole('heading', { name: 'Missing punches on Mon 07/12' })).toBeInTheDocument();
  await waitFor(() => expect(employee()).toBeEnabled());
  fireEvent.click(employee());
  const search = screen.getByRole('combobox', { name: 'Search employees' });
  fireEvent.change(search, { target: { value: 'van duc' } });
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Trần Văn Đức P3 Ocean']);
  fireEvent.change(search, { target: { value: 'nguyen' } });
  fireEvent.click(screen.getByRole('option', { name: 'Nguyễn Văn A P1 Dev' }));
  expect(employee()).toHaveAccessibleName('Employee Nguyễn Văn A P1 Dev');

  expect(await radio('Morning In, 08:47, Self-punched on iPhone · Safari')).not.toBeChecked();
  expect(slotNames()).toEqual([
    'Morning In, 08:47, Self-punched on iPhone · Safari',
    'Morning Out, not recorded',
    'Afternoon In, 13:28, Proxy punch',
    'Afternoon Out, 17:35, Self-punched',
  ]);
  expect(screen.getByText('Punches on Mon 07/12')).toBeInTheDocument();
  expect(screen.getByText('3 of 4 recorded. Pick one to record or replace it.')).toBeInTheDocument();
  expect(screen.getByText('Late')).toBeInTheDocument();
  expect(screen.getByText('On time')).toBeInTheDocument();
  expect(screen.getByText('Pick a punch to enter its time and reason.')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('radio', { name: 'Morning Out, not recorded' }));
  expect(screen.getByLabelText('Time')).toHaveValue('12:00');
  expect(screen.getByText('Shift end. Change it if they left at another time.')).toBeInTheDocument();
  expect(screen.getByText('For Nguyễn Văn A on Mon 07/12/2026')).toBeInTheDocument();
  fill('Reason', 'Forgot to punch out, confirmed on Teams');
  fireEvent.click(button('Record Morning Out at 12:00'));

  expect(await screen.findByText('Recorded Morning Out at 12:00 on 07/12/2026 for Nguyễn Văn A (P1).')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'proxy',
    mode: 'one',
    personnelId: 'P1',
    slot: 'outMorning',
    workDate: DAY,
    time: '12:00',
    reason: 'Forgot to punch out, confirmed on Teams',
  });
  expect(await radio('Morning Out, 12:00, Proxy punch by you, just now')).not.toBeChecked();
  await waitFor(() => expect(callsTo(mock, `GET /api/attendance-detail/${DAY}/P1`)).toHaveLength(2));
  expect(callsTo(mock, `GET ${tableUrl(DAY)}`)).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /Record Morning Out/ })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open Attendance detail' })).toHaveAttribute(
    'href',
    `/chi-tiet-cham-cong?date=${DAY}&person=P1`,
  );

  fireEvent.click(screen.getByRole('link', { name: 'Back to missing punches' }));
  expect(await screen.findByRole('heading', { name: 'Missing punches on Mon 07/12' })).toBeInTheDocument();
  expect(employee()).toHaveAccessibleName('Employee Search by name or ID');
});

const recordLinks = () => screen.queryAllByRole('link', { name: /^Record / }).map((a) => a.getAttribute('aria-label'));

test('chưa chọn ai: liệt kê người thiếu mốc, bỏ người đủ mốc và ca nghỉ; bấm mốc thiếu mở thẳng form ghi mốc đó', async () => {
  const full = { inMorning: '07:58', outMorning: '12:02', inAfternoon: '13:26', outAfternoon: '17:34' };
  setup({
    [`GET ${tableUrl(DAY)}`]: () =>
      json(
        table([
          P1_ROW,
          row('P3', 'Trần Văn Đức', full, { MORNING: 'ON_TIME', AFTERNOON: 'ON_TIME' }),
          row('P4', 'Phạm Thị Nghỉ', {}, { MORNING: 'P', AFTERNOON: 'P' }),
          row('P5', 'Hoàng Văn E', {}, { MORNING: 'P', AFTERNOON: 'Ro' }),
        ]),
      ),
  });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(await screen.findByText(/^2 people have punches to fill in\./)).toBeInTheDocument();
  expect(recordLinks()).toEqual([
    'Record Morning Out for Nguyễn Văn A',
    'Record Afternoon In for Hoàng Văn E',
    'Record Afternoon Out for Hoàng Văn E',
  ]);

  fireEvent.click(screen.getByRole('link', { name: 'Record Morning Out for Nguyễn Văn A' }));
  expect(await radio('Morning Out, not recorded')).toBeChecked();
  expect(button('Record Morning Out at 12:00')).toBeEnabled();
  expect(employee()).toHaveAccessibleName('Employee Nguyễn Văn A P1 Dev');
});

test('chưa chọn ai, xem hôm nay: ca chưa có trạng thái là khung bấm còn mở nên không tính là thiếu', async () => {
  let rows = [row('P1', 'Nguyễn Văn A', { inMorning: '07:58' })];
  setup({ [`GET ${tableUrl(DAY)}`]: () => json(table(rows)) }, new Date('2026-12-07T03:00:00.000Z')); // 10:00 đúng ngày DAY
  const first = renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(await screen.findByText(/^Nobody is missing a punch in the shifts that have closed today\./)).toBeInTheDocument();
  expect(recordLinks()).toEqual([]);
  first.unmount();

  rows = [row('P1', 'Nguyễn Văn A', { inMorning: '07:58' }, { MORNING: 'Ro' })];
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(await screen.findByRole('link', { name: 'Record Morning Out for Nguyễn Văn A' })).toBeInTheDocument();
  expect(recordLinks()).toHaveLength(1);
});

test('chưa chọn ai vào Ngày lễ: không liệt kê ai, vẫn chỉ cách chấm hộ một người', async () => {
  setup({ [`GET ${tableUrl(DAY)}`]: () => json(table([row('P1', 'Nguyễn Văn A', {})], true)) });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(
    await screen.findByText('Mon 07/12 is a holiday, so nobody needs to punch. To change someone’s punches anyway, search for them above.'),
  ).toBeInTheDocument();
  expect(recordLinks()).toEqual([]);
});

test('link Chấm hộ từ ca vắng mở đúng người, ngày và mốc; ghi đè mốc tự bấm thì cảnh báo mất bản ghi thiết bị', async () => {
  setup();
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=inMorning`);
  expect(await radio(/^Morning In, 08:47/)).toBeChecked();
  expect(employee()).toHaveAccessibleName('Employee Nguyễn Văn A P1 Dev');
  expect(screen.getByLabelText('Time')).toHaveValue('08:00');
  expect(screen.getByText('Shift start. Change it if they arrived at another time.')).toBeInTheDocument();
  expect(screen.getByText('This replaces a self-punch')).toBeInTheDocument();
  expect(screen.getByText('08:47 was punched on iPhone · Safari. Its device record is deleted.')).toBeInTheDocument();
  expect(button('Replace Morning In with 08:00')).toBeEnabled();

  // Mốc chấm hộ sẵn có: ghi đè không mất bản ghi thiết bị nào nên không cảnh báo.
  fireEvent.click(screen.getByRole('radio', { name: 'Afternoon In, 13:28, Proxy punch' }));
  expect(screen.getByLabelText('Time')).toHaveValue('13:30');
  expect(screen.queryByText('This replaces a self-punch')).not.toBeInTheDocument();
  expect(button('Replace Afternoon In with 13:30')).toBeEnabled();
});

test('Xóa mốc: mốc chấm hộ có nút xóa kèm lời nhắc sai giờ thì chấm hộ lại, dùng chung ô lý do và gửi removePunch', async () => {
  let detail = P1_DETAIL;
  const mock = setup({
    [`GET /api/attendance-detail/${DAY}/P1`]: () => json(detail),
    'POST /api/actions': () => {
      detail = {
        ...P1_DETAIL,
        slots: P1_DETAIL.slots.map((s) => (s.slot === 'inAfternoon' ? { ...s, time: null, source: null } : s)),
      };
      return json(notice('Remove punch', ['Removed Afternoon In (13:28) on 07/12/2026 for Nguyễn Văn A (P1).']));
    },
  });
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=inAfternoon`);
  expect(await radio('Afternoon In, 13:28, Proxy punch')).toBeChecked();
  expect(screen.getByText('Wrong time? Replace it with the right time instead of removing it.')).toBeInTheDocument();

  fireEvent.click(button('Remove Afternoon In'));
  expect(await screen.findByText('Reason is required.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason')).toHaveFocus();
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);

  fill('Reason', 'Proxy-punched the wrong person');
  fireEvent.click(button('Remove Afternoon In'));
  expect(await screen.findByText('Removed Afternoon In (13:28) on 07/12/2026 for Nguyễn Văn A (P1).')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'removePunch',
    personnelId: 'P1',
    slot: 'inAfternoon',
    workDate: DAY,
    reason: 'Proxy-punched the wrong person',
  });
  expect(await radio('Afternoon In, not recorded')).not.toBeChecked();
  expect(callsTo(mock, `GET ${tableUrl(DAY)}`)).toHaveLength(2);
});

test('Xóa mốc: không có nút cho mốc tự bấm, slot trống và chế độ Everyone', async () => {
  setup({ [`GET ${tableUrl(DAY)}`]: () => json(BULK_TABLE) });
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=inMorning`);
  expect(await radio(/^Morning In, 08:47/)).toBeChecked();
  expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Morning Out, not recorded' }));
  expect(screen.getByLabelText('Reason')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('link', { name: 'Everyone' }));
  fireEvent.click(await radio('Afternoon In, 3 missing, 1 recorded'));
  expect(screen.getByLabelText('Reason')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/instead of removing it/)).not.toBeInTheDocument();
});

test('chưa có bản ghi thì cả 4 mốc thiếu; giờ lệch ca chỉ cảnh báo, vẫn gửi được', async () => {
  const mock = setup({
    'POST /api/actions': () => json(notice('Proxy punch', ['Recorded Morning In at 15:00 on 07/12/2026 for Lê Thị B (P2).'])),
  });
  renderRoute(`/admin/cham-ho?personnelId=P2&workDate=${DAY}&slot=inMorning`);
  expect(await screen.findByText('No punches recorded on this day. Pick one to record.')).toBeInTheDocument();
  expect(slotNames()).toEqual([
    'Morning In, not recorded',
    'Morning Out, not recorded',
    'Afternoon In, not recorded',
    'Afternoon Out, not recorded',
  ]);
  expect(screen.getByText('For Lê Thị B on Mon 07/12/2026')).toBeInTheDocument();

  fill('Time', '15:00');
  expect(
    screen.getByText('15:00 is outside the morning shift (08:00–12:00). Check the time, or pick another punch.'),
  ).toBeInTheDocument();
  fill('Reason', 'Forgot to punch in');
  fireEvent.click(button('Record Morning In at 15:00'));
  expect(await screen.findByText('Recorded Morning In at 15:00 on 07/12/2026 for Lê Thị B (P2).')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toMatchObject({ personnelId: 'P2', slot: 'inMorning', time: '15:00' });
});

test('ngày hôm nay mà giờ chưa tới thì cảnh báo, không chặn', async () => {
  setup({}, new Date('2026-12-07T01:05:00.000Z')); // 08:05 Thứ 2 giờ VN, đúng ngày DAY
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=outAfternoon`);
  expect(await screen.findByLabelText('Time')).toHaveValue('17:30');
  expect(screen.getByText('17:30 is later than now (08:05). Check the time.')).toBeInTheDocument();
  expect(button('Replace Afternoon Out with 17:30')).toBeEnabled();
});

test('lý do và giờ bắt buộc: thiếu thì báo lỗi cạnh ô, focus vào ô đó và không gửi', async () => {
  const mock = setup();
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=outMorning`);
  fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: '   ' } });
  fireEvent.click(button('Record Morning Out at 12:00'));
  expect(await screen.findByText('Reason is required.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason')).toBeInvalid();
  expect(screen.getByLabelText('Reason')).toHaveFocus();

  fill('Time', '');
  fireEvent.click(button('Record Morning Out at --:--'));
  expect(await screen.findByText('Time is required.')).toBeInTheDocument();
  expect(screen.getByLabelText('Time')).toHaveFocus();
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);
});

test('server từ chối thì lời nhắn hiện ngay trên nút, form giữ nguyên để gửi lại', async () => {
  setup({
    'POST /api/actions': () => json({ kind: 'message', text: 'Cannot record a proxy punch for a future date.' } satisfies ActionResultDto),
  });
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=outMorning`);
  fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Forgot to punch out' } });
  fireEvent.click(button('Record Morning Out at 12:00'));
  expect(await within(screen.getByRole('main')).findByText('Cannot record a proxy punch for a future date.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason')).toHaveValue('Forgot to punch out');
  expect(button('Record Morning Out at 12:00')).toBeEnabled();
});

test('lỗi gửi hiện câu báo lỗi của API trong panel', async () => {
  setup({
    'POST /api/actions': () =>
      json({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' }, 500),
  });
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}&slot=outMorning`);
  fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Forgot to punch out' } });
  fireEvent.click(button('Record Morning Out at 12:00'));
  expect(
    await within(screen.getByRole('main')).findByText(
      'Bot encountered an error processing your action. Please try again in a few minutes.',
    ),
  ).toBeInTheDocument();
});

test('Everyone: mỗi mốc ghi số người thiếu và đã có, mốc đủ người bị khóa; xác nhận trong hộp thoại rồi gửi mode=all', async () => {
  const mock = setup({
    [`GET ${tableUrl(DAY)}`]: () => json(BULK_TABLE),
    'POST /api/actions': () =>
      json(
        notice('Company-wide proxy punch', [
          'Morning In at 08:00 on 07/12/2026.',
          'Recorded: 2 people.',
          'Skipped (already punched): 2 people.',
          'Skipped (on leave): 1 people.',
        ]),
      ),
  });
  renderRoute(`/admin/cham-ho?mode=all&workDate=${DAY}`);
  expect(await screen.findByText('Pick a punch to record it for everyone missing it.')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: /^Employee/ })).not.toBeInTheDocument();
  expect(slotNames()).toEqual([
    'Morning In, 2 missing, 2 recorded',
    'Morning Out, 4 missing, 0 recorded',
    'Afternoon In, 3 missing, 1 recorded',
    'Afternoon Out, all 4 recorded',
  ]);
  expect(screen.getByRole('radio', { name: 'Afternoon Out, all 4 recorded' })).toBeDisabled();

  fireEvent.click(screen.getByRole('radio', { name: 'Morning In, 2 missing, 2 recorded' }));
  const who = screen.getByRole('region', { name: 'Who gets Morning In' });
  expect(within(who).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Lê Thị B P2',
    'Hoàng Văn E P5',
    'Nguyễn Văn A 08:47',
    'Trần Văn Đức 07:58',
  ]);
  expect(within(who).getByRole('heading', { name: '2 people get Morning In at 08:00' })).toBeInTheDocument();
  expect(within(who).getByText('People on leave that day are skipped.')).toBeInTheDocument();
  expect(screen.getByLabelText('Time')).toHaveValue('08:00');
  expect(screen.getByText('Shift start. Everyone missing it gets this time.')).toBeInTheDocument();
  fill('Reason', 'Office power failure 07:30-09:00');
  fireEvent.click(button('Record Morning In at 08:00'));

  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Record Morning In for the 2 people missing it?' })).toBeInTheDocument();
  expect(dialog).toHaveTextContent('They each get Morning In at 08:00 on Mon 07/12/2026.');
  expect(dialog).toHaveTextContent('Office power failure 07:30-09:00');
  expect(callsTo(mock, 'POST /api/actions')).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Record Morning In' }));

  expect(await screen.findByText('Recorded: 2 people.')).toBeInTheDocument();
  expect(bodyOf(callsTo(mock, 'POST /api/actions')[0]!)).toEqual({
    verb: 'proxy',
    mode: 'all',
    personnelId: '',
    slot: 'inMorning',
    workDate: DAY,
    time: '08:00',
    reason: 'Office power failure 07:30-09:00',
  });
  await waitFor(() => expect(callsTo(mock, `GET ${tableUrl(DAY)}`)).toHaveLength(2));
  expect(screen.getByRole('link', { name: 'Open Attendance detail for Mon 07/12' })).toHaveAttribute(
    'href',
    `/chi-tiet-cham-cong?date=${DAY}`,
  );
});

test('Everyone vào Ngày lễ: nói lý do, nút bị khóa, không có mốc để chọn', async () => {
  setup({ [`GET ${tableUrl(DAY)}`]: () => json(table([], true)) });
  renderRoute(`/admin/cham-ho?mode=all&workDate=${DAY}&slot=inMorning`);
  expect(await screen.findByText('Mon 07/12 is a holiday, so nobody needs to punch.')).toBeInTheDocument();
  expect(screen.getByText("Punches for everyone can't be recorded on holidays or weekends. Pick a working day.")).toBeInTheDocument();
  expect(button('Record punch for everyone')).toBeDisabled();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});

test('Everyone vào cuối tuần cũng bị khóa', async () => {
  const saturday = '2026-12-05';
  setup({ [`GET ${tableUrl(saturday)}`]: () => json(table([], false, saturday, true)) });
  renderRoute(`/admin/cham-ho?mode=all&workDate=${saturday}`);
  expect(await screen.findByText('Sat 05/12 falls on a weekend, so nobody needs to punch.')).toBeInTheDocument();
  expect(button('Record punch for everyone')).toBeDisabled();
});

test('Everyone vào Ngày làm thay Thứ 7 (API không gắn cờ weekend): chọn mốc được như ngày thường', async () => {
  const saturday = '2026-12-05';
  const rows = BULK_TABLE.rows.map((r) => ({ ...r, days: r.days.map((d) => ({ ...d, date: saturday })) }));
  setup({ [`GET ${tableUrl(saturday)}`]: () => json(table(rows, false, saturday)) });
  renderRoute(`/admin/cham-ho?mode=all&workDate=${saturday}`);
  expect(await screen.findByText('Pick a punch to record it for everyone missing it.')).toBeInTheDocument();
  expect(screen.queryByText('Sat 05/12 falls on a weekend, so nobody needs to punch.')).not.toBeInTheDocument();
  expect(slotNames()).toEqual([
    'Morning In, 2 missing, 2 recorded',
    'Morning Out, 4 missing, 0 recorded',
    'Afternoon In, 3 missing, 1 recorded',
    'Afternoon Out, all 4 recorded',
  ]);
  expect(screen.getByRole('radio', { name: 'Morning In, 2 missing, 2 recorded' })).toBeEnabled();
});

test('chuyển One person / Everyone giữ ngày và người đang xem', async () => {
  setup({ [`GET ${tableUrl(DAY)}`]: () => json(BULK_TABLE) });
  renderRoute(`/admin/cham-ho?personnelId=P1&workDate=${DAY}`);
  expect(await radio(/^Morning In, 08:47/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'One person' })).toHaveAttribute('aria-current', 'page');

  fireEvent.click(screen.getByRole('link', { name: 'Everyone' }));
  expect(await radio('Morning In, 2 missing, 2 recorded')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Everyone' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Date' })).toHaveTextContent('07/12/2026');

  fireEvent.click(screen.getByRole('link', { name: 'One person' }));
  expect(await radio(/^Morning In, 08:47/)).toBeInTheDocument();
  expect(employee()).toHaveAccessibleName('Employee Nguyễn Văn A P1 Dev');
});

test('ô ngày khóa các ngày sau hôm nay; ngày trong query sau hôm nay thì lấy hôm nay', async () => {
  const today = '2026-12-08';
  setup({ [`GET ${tableUrl(today)}`]: () => json(table([], false, today)) });
  renderRoute('/admin/cham-ho?workDate=2026-12-20');
  const date = await screen.findByRole('button', { name: 'Date' });
  expect(date).toHaveTextContent('08/12/2026');
  fireEvent.click(date);
  expect(await screen.findByRole('button', { name: /December 9th, 2026/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /December 7th, 2026/ })).toBeEnabled();
});

test('server vẫn trả 403 dù /api/me có adminRights: hiện 403 với câu server trả', async () => {
  setup({
    'GET /api/admin/employees': () => json({ error: 'Only Admin and CEO can access this page.' }, 403),
    [`GET ${tableUrl(DAY)}`]: () => json({ error: 'You do not have permission to view attendance details.' }, 403),
  });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(await screen.findByText('Only Admin and CEO can access this page.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Access denied' })).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: /^Employee/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

test('lỗi tải danh sách nhân viên có Retry', async () => {
  let n = 0;
  setup({ 'GET /api/admin/employees': () => (++n === 1 ? json({ error: 'Bot error.' }, 500) : json(people)) });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot error.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(employee()).toBeEnabled());
});

test('đang tải hiện khung chờ, ô nhân viên khóa tới khi có danh sách', async () => {
  setup({
    'GET /api/admin/employees': () => new Promise<Response>(() => undefined),
    [`GET ${tableUrl(DAY)}`]: () => new Promise<Response>(() => undefined),
  });
  renderRoute(`/admin/cham-ho?workDate=${DAY}`);
  expect(within(await screen.findByRole('main')).getByRole('status')).toHaveTextContent('Loading');
  expect(employee()).toBeDisabled();
});
