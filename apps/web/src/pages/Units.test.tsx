import type { MeDto, UnitDto, UnitErrorDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { bodyOf, callsTo, json, memberMe, mockApi, renderRoute } from '@/test-utils';

afterEach(() => vi.unstubAllGlobals());

const PATH = '/admin/don-vi';
const API = '/api/units';
const adminMe: MeDto = {
  upn: 'a@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'A1', fullName: 'Admin', role: 'Admin', unit: null },
};
const ownerMe: MeDto = { upn: 'o@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };
/** Server có `CLICKUP_ARCHIVE_TOKEN`: Unit có ô Folder ClickUp. */
const clickUpAdminMe: MeDto = { ...adminMe, clickUpArchiveEnabled: true };
const clickUpOwnerMe: MeDto = { ...ownerMe, clickUpArchiveEnabled: true };

const unit = (
  id: string,
  name: string,
  active = true,
  used = true,
  heads: string[] = [],
  activeMembers = 0,
  needsHead = activeMembers > 0,
): UnitDto => ({
  id,
  name,
  active,
  used,
  heads,
  activeMembers,
  needsHead,
  clickUpFolderId: null,
});

/** Danh sách sống trong mock: mỗi lần ghi thì GET sau trả bản mới. */
function setup(initial: UnitDto[], me: MeDto = adminMe, extra: Parameters<typeof mockApi>[0] = {}) {
  let list = initial;
  const set = (next: UnitDto[]) => (list = next);
  const mock = mockApi({ 'GET /api/me': () => json(me), [`GET ${API}`]: () => json(list), ...extra });
  return { mock, set, current: () => list };
}

const table = () => screen.findByRole('region', { name: 'Unit list' });

test('hiện Unit theo tên với trạng thái', async () => {
  setup([unit('1', 'Ocean'), unit('2', 'Old', false)]);
  renderRoute(PATH);
  const rows = within(await table()).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]!).getByText('Ocean')).toBeInTheDocument();
  expect(within(rows[1]!).getByText('Active')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('Old')).toBeInTheDocument();
  expect(within(rows[2]!).getByText('Inactive')).toBeInTheDocument();
});

test('mỗi Unit hiện Head và số nhân viên Active; cảnh báo khi Unit cần Head mà không đúng 1 Head', async () => {
  setup([
    unit('1', 'Ocean', true, true, ['Phạm Head Ocean'], 2),
    unit('2', 'Pixel', true, true, ['Đỗ Head 2', 'Võ Head 1'], 3),
    unit('3', 'Sea', true, true, [], 4),
    unit('4', 'Moon', true, false, [], 0),
    unit('5', 'BOD', true, true, [], 2, false),
  ]);
  renderRoute(PATH);
  const cells = async (name: string) => within(await rowOf(name)).getAllByRole('cell').map((c) => c.textContent);
  expect(within(await table()).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
    'Name',
    'Head',
    'Active members',
    'Status',
    'Actions',
  ]);
  expect((await cells('Ocean')).slice(0, 2)).toEqual(['Phạm Head Ocean', '2']);
  expect((await cells('Pixel')).slice(0, 2)).toEqual(['2 HeadsĐỗ Head 2, Võ Head 1', '3']);
  expect((await cells('Sea')).slice(0, 2)).toEqual(['No Head', '4']);
  expect((await cells('BOD')).slice(0, 2)).toEqual(['—', '2']);
  expect((await cells('Moon')).slice(0, 2)).toEqual(['—', '0']);});

test('owner không có hồ sơ vào được', async () => {
  setup([unit('1', 'Ocean')], ownerMe);
  renderRoute(PATH);
  expect(await table()).toBeInTheDocument();
});

test('CEO vào được như Admin', async () => {
  setup([unit('1', 'Ocean')], { ...adminMe, employee: { ...adminMe.employee!, role: 'CEO' } });
  renderRoute(PATH);
  expect(await table()).toBeInTheDocument();
});

test('Member nhận 403, không gọi API danh sách', async () => {
  const { mock } = setup([], memberMe);
  renderRoute(PATH);
  expect(await screen.findByText('Only owner, Admin and CEO can access this page.')).toBeInTheDocument();
  expect(callsTo(mock, `GET ${API}`)).toHaveLength(0);
});

test('danh sách rỗng hiện hướng dẫn', async () => {
  setup([]);
  renderRoute(PATH);
  expect(await screen.findByText('No Units yet')).toBeInTheDocument();
});

/** Mở dialog thêm Unit từ nút ở đầu trang. */
const openAddDialog = async () => {
  await table();
  fireEvent.click(screen.getByRole('button', { name: 'Add Unit' }));
  return screen.findByRole('dialog', { name: 'Add Unit' });
};

test('thêm Unit: nút đầu trang mở dialog, gửi tên, dialog đóng, danh sách tải lại', async () => {
  const s = setup([unit('1', 'Ocean')], adminMe, {
    [`POST ${API}`]: () => {
      s.set([...s.current(), unit('2', 'Pixel')]);
      return json(unit('2', 'Pixel'));
    },
  });
  renderRoute(PATH);
  const dialog = await openAddDialog();
  const input = within(dialog).getByLabelText('Unit name');
  expect(input).toHaveValue('');
  fireEvent.change(input, { target: { value: 'Pixel' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add Unit' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await within(await table()).findByText('Pixel')).toBeInTheDocument();
  expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Pixel' });
});

test('thêm Unit lỗi: lỗi server hiện dưới ô tên, ô nhận focus, dialog không đóng', async () => {
  setup([unit('1', 'Ocean')], adminMe, {
    [`POST ${API}`]: () => json({ error: 'Unit "ocean" already exists.' }, 400),
  });
  renderRoute(PATH);
  const dialog = await openAddDialog();
  const input = within(dialog).getByLabelText('Unit name');
  fireEvent.change(input, { target: { value: 'ocean' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add Unit' }));
  expect(await within(dialog).findByText('Unit "ocean" already exists.')).toBeInTheDocument();
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('Unit "ocean" already exists.');
  expect(input).toHaveFocus();
  expect(screen.getByRole('dialog', { name: 'Add Unit' })).toBeInTheDocument();
});

const rowOf = async (name: string) => within(await table()).getByRole('row', { name: new RegExp(`^${name}\\b`) });

test('đổi tên Unit: dialog điền sẵn tên cũ, gửi PUT, danh sách tải lại', async () => {
  const s = setup([unit('1', 'Ocean'), unit('2', 'Pixel')], adminMe, {
    [`PUT ${API}/1`]: () => {
      s.set([unit('1', 'Biển'), unit('2', 'Pixel')]);
      return json(unit('1', 'Biển'));
    },
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
  const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
  const input = within(dialog).getByLabelText('Unit name');
  expect(input).toHaveValue('Ocean');
  fireEvent.change(input, { target: { value: 'Biển' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Biển' });
  expect(await within(await table()).findByText('Biển')).toBeInTheDocument();
});

test('đổi tên trùng Unit khác: hiện lỗi server trong dialog, không đóng', async () => {
  setup([unit('1', 'Ocean'), unit('2', 'Pixel')], adminMe, {
    [`PUT ${API}/2`]: () => json({ error: 'Unit "ocean" already exists.' }, 400),
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('Pixel')).getByRole('button', { name: 'Rename Pixel' }));
  const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
  fireEvent.change(within(dialog).getByLabelText('Unit name'), { target: { value: 'ocean' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(await within(dialog).findByText('Unit "ocean" already exists.')).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Rename Unit' })).toBeInTheDocument();
});

test('công tắc Active: tắt là ngừng dùng, bật là dùng lại, gửi PUT active, danh sách tải lại', async () => {
  const s = setup([unit('1', 'Ocean'), unit('2', 'Old', false)], adminMe, {
    [`PUT ${API}/1`]: () => {
      s.set([unit('1', 'Ocean', false), unit('2', 'Old', false)]);
      return json(unit('1', 'Ocean', false));
    },
    [`PUT ${API}/2`]: () => json(unit('2', 'Old')),
  });
  renderRoute(PATH);
  const ocean = within(await rowOf('Ocean')).getByRole('switch', { name: 'Active: Ocean' });
  expect(ocean).toBeChecked();
  fireEvent.click(ocean);
  await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ active: false });
  expect(await within(await rowOf('Ocean')).findByText('Inactive')).toBeInTheDocument();
  const old = within(await rowOf('Old')).getByRole('switch', { name: 'Active: Old' });
  expect(old).not.toBeChecked();
  fireEvent.click(old);
  await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/2`)).toHaveLength(1));
  expect(bodyOf(callsTo(s.mock, `PUT ${API}/2`)[0]!)).toEqual({ active: true });
});

test('Unit còn nhân viên Active: công tắc khóa kèm lý do, không gửi PUT; Unit ngừng dùng vẫn bật lại được', async () => {
  const s = setup([unit('1', 'Ocean', true, true, ['Phạm Head Ocean'], 8), unit('2', 'Old', false)]);
  renderRoute(PATH);
  const ocean = within(await rowOf('Ocean')).getByRole('switch', { name: 'Active: Ocean' });
  expect(ocean).toBeDisabled();
  expect(ocean).toHaveAccessibleDescription('Has 8 active members. Move or deactivate them first.');
  fireEvent.click(ocean);
  expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(0);
  expect(within(await rowOf('Old')).getByRole('switch', { name: 'Active: Old' })).toBeEnabled();
});

test('nút Delete chỉ có ở Unit chưa từng dùng', async () => {
  setup([unit('1', 'Ocean'), unit('2', 'Fresh', true, false), unit('3', 'Old', false)]);
  renderRoute(PATH);
  expect(within(await rowOf('Fresh')).getByRole('button', { name: 'Delete Fresh' })).toBeInTheDocument();
  expect(within(await rowOf('Ocean')).queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
  expect(within(await rowOf('Old')).queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
});

test('xóa Unit: hỏi xác nhận, gửi DELETE, danh sách tải lại', async () => {
  const s = setup([unit('1', 'Ocean'), unit('2', 'Fresh', true, false)], adminMe, {
    [`DELETE ${API}/2`]: () => {
      s.set([unit('1', 'Ocean')]);
      return json({ id: '2' });
    },
  });
  renderRoute(PATH);
  fireEvent.click(within(await rowOf('Fresh')).getByRole('button', { name: 'Delete Fresh' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Fresh?' });
  expect(callsTo(s.mock, `DELETE ${API}/2`)).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(callsTo(s.mock, `DELETE ${API}/2`)).toHaveLength(1));
  await waitFor(async () => expect(within(await table()).queryByText('Fresh')).not.toBeInTheDocument());
});

describe('Folder ClickUp', () => {
  const FOLDER = '901813005462';

  test('server chưa bật bản lưu ClickUp: không có cột và ô Folder ClickUp, body chỉ có tên', async () => {
    const s = setup([unit('1', 'Ocean')], adminMe, { [`PUT ${API}/1`]: () => json(unit('1', 'Biển')) });
    renderRoute(PATH);
    expect(within(await table()).queryByRole('columnheader', { name: /ClickUp/ })).not.toBeInTheDocument();
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
    expect(within(dialog).queryByLabelText(/ClickUp/)).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Unit name'), { target: { value: 'Biển' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Biển' });
  });

  test('danh sách cho biết Unit nào có Folder ClickUp', async () => {
    setup([{ ...unit('1', 'Ocean'), clickUpFolderId: FOLDER }, unit('2', 'Pixel')], clickUpAdminMe);
    renderRoute(PATH);
    expect(within(await table()).getByRole('columnheader', { name: 'ClickUp Folder' })).toBeInTheDocument();
    expect(within(await rowOf('Ocean')).getByText(FOLDER)).toBeInTheDocument();
    expect(within(await rowOf('Pixel')).getByText('Not set')).toBeInTheDocument();
  });

  test.each([
    ['Admin', clickUpAdminMe],
    ['owner', clickUpOwnerMe],
  ])('%s đổi Folder: dialog điền sẵn Folder cũ, gửi PUT kèm Folder mới', async (_who, me) => {
    const s = setup([{ ...unit('1', 'Ocean'), clickUpFolderId: FOLDER }], me, {
      [`PUT ${API}/1`]: () => json({ ...unit('1', 'Ocean'), clickUpFolderId: '901800000000' }),
    });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
    const folder = within(dialog).getByLabelText('ClickUp Folder id');
    expect(folder).toHaveValue(FOLDER);
    fireEvent.change(folder, { target: { value: '901800000000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Ocean', clickUpFolderId: '901800000000' });
  });

  test('xóa trống ô Folder rồi lưu: gửi Folder rỗng', async () => {
    const s = setup([{ ...unit('1', 'Ocean'), clickUpFolderId: FOLDER }], clickUpAdminMe, {
      [`PUT ${API}/1`]: () => json(unit('1', 'Ocean')),
    });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
    fireEvent.change(within(dialog).getByLabelText('ClickUp Folder id'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(callsTo(s.mock, `PUT ${API}/1`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `PUT ${API}/1`)[0]!)).toEqual({ name: 'Ocean', clickUpFolderId: '' });
  });

  test('thêm Unit kèm Folder: POST có Folder', async () => {
    const s = setup([unit('1', 'Ocean')], clickUpAdminMe, {
      [`POST ${API}`]: () => json({ ...unit('2', 'Pixel'), clickUpFolderId: FOLDER }),
    });
    renderRoute(PATH);
    const dialog = await openAddDialog();
    expect(within(dialog).getByLabelText('ClickUp Folder id')).toHaveValue('');
    fireEvent.change(within(dialog).getByLabelText('Unit name'), { target: { value: 'Pixel' } });
    fireEvent.change(within(dialog).getByLabelText('ClickUp Folder id'), { target: { value: FOLDER } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Unit' }));
    await waitFor(() => expect(callsTo(s.mock, `POST ${API}`)).toHaveLength(1));
    expect(bodyOf(callsTo(s.mock, `POST ${API}`)[0]!)).toEqual({ name: 'Pixel', clickUpFolderId: FOLDER });
  });

  test('lỗi có field clickUpFolderId: hiện dưới ô Folder, ô Folder nhận focus, dialog không đóng', async () => {
    setup([unit('1', 'Ocean')], clickUpAdminMe, {
      [`PUT ${API}/1`]: () => json({ error: 'Folder 123 is missing.', field: 'clickUpFolderId' } satisfies UnitErrorDto, 400),
    });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
    const folder = within(dialog).getByLabelText('ClickUp Folder id');
    fireEvent.change(folder, { target: { value: '123' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Folder 123 is missing.')).toBeInTheDocument();
    expect(folder).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText('Unit name')).not.toHaveAttribute('aria-invalid', 'true');
    expect(folder).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Rename Unit' })).toBeInTheDocument();
  });

  test('lỗi không có field: hiện dưới ô tên, kể cả khi câu lỗi nhắc ClickUp', async () => {
    setup([unit('1', 'Ocean')], clickUpAdminMe, {
      [`PUT ${API}/1`]: () => json({ error: 'ClickUp is not a valid Unit name.' } satisfies UnitErrorDto, 400),
    });
    renderRoute(PATH);
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Rename Ocean' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Unit' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('ClickUp is not a valid Unit name.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Unit name')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText('ClickUp Folder id')).not.toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Admin sync ClickUp một tuần (ADR 0005)', () => {
  const withFolder = { ...unit('1', 'Ocean'), clickUpFolderId: '901813005462' };

  test('chỉ Admin, khi server bật bản lưu ClickUp, thấy nút sync ở Unit có Folder', async () => {
    setup([withFolder, unit('2', 'Pixel')], clickUpAdminMe);
    renderRoute(PATH);
    expect(within(await rowOf('Ocean')).getByRole('button', { name: 'Sync Ocean to ClickUp' })).toBeInTheDocument();
    expect(within(await rowOf('Pixel')).queryByRole('button', { name: /ClickUp/ })).not.toBeInTheDocument();
  });

  test.each([
    ['owner', clickUpOwnerMe],
    ['Admin khi server tắt bản lưu ClickUp', adminMe],
  ])('%s: không có nút sync', async (_who, me) => {
    setup([withFolder], me);
    renderRoute(PATH);
    expect(within(await rowOf('Ocean')).queryByRole('button', { name: /ClickUp/ })).not.toBeInTheDocument();
  });

  const employee = (personnelId: string, fullName: string, unitId: string | null) => ({
    personnelId,
    fullName,
    email: `${personnelId.toLowerCase()}@x.vn`,
    unit: unitId === null ? null : { id: unitId, name: unitId === '1' ? 'Ocean' : 'Pixel' },
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: '2026-01-01',
    endDate: null,
    shortName: null,
  });
  const syncResult = {
    week: '2026-W48',
    unit: 'Ocean',
    people: [
      { personnelId: 'P1', fullName: 'Nguyễn Văn A', outcome: 'synced', error: null, tasks: [{ category: 'MS', url: 'https://app.clickup.com/t/task-1' }] },
      { personnelId: 'P2', fullName: 'Trần Thị B', outcome: 'failed', error: 'MS: No sprint list in the ClickUp Folder for this week.', tasks: [] },
    ],
  };

  /** Mở dialog sync của Ocean. */
  const openSync = async () => {
    fireEvent.click(within(await rowOf('Ocean')).getByRole('button', { name: 'Sync Ocean to ClickUp' }));
    return screen.findByRole('dialog', { name: 'Sync Ocean to ClickUp' });
  };

  test('sync cả Unit một tuần: gửi Unit và tuần, hiện kết quả từng người kèm lỗi và link task', async () => {
    const s = setup([withFolder], clickUpAdminMe, {
      'GET /api/employees': () => json([employee('P1', 'Nguyễn Văn A', '1'), employee('P3', 'Lê Văn C', '2')]),
      'POST /api/admin/clickup-sync': () => json(syncResult),
    });
    renderRoute(PATH);
    const dialog = await openSync();
    fireEvent.change(within(dialog).getByLabelText('Week'), { target: { value: '2026-W48' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync' }));
    const results = await within(dialog).findByRole('list', { name: 'Sync results' });
    expect(bodyOf(callsTo(s.mock, 'POST /api/admin/clickup-sync')[0]!)).toEqual({ unitId: '1', week: '2026-W48' });
    const items = within(results).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(/^Nguyễn Văn A.*Synced.*MS$/),
      expect.stringMatching(/^Trần Thị B.*Failed.*MS: No sprint list in the ClickUp Folder for this week\.$/),
    ]);
    expect(within(items[0]!).getByRole('link', { name: 'MS' })).toHaveAttribute('href', 'https://app.clickup.com/t/task-1');
  });

  test('chọn một người: danh sách chỉ có người trong Unit, gửi kèm mã người đó', async () => {
    const s = setup([withFolder], clickUpAdminMe, {
      'GET /api/employees': () => json([employee('P1', 'Nguyễn Văn A', '1'), employee('P3', 'Lê Văn C', '2')]),
      'POST /api/admin/clickup-sync': () => json({ ...syncResult, people: [syncResult.people[0]] }),
    });
    renderRoute(PATH);
    const dialog = await openSync();
    const trigger = within(dialog).getByLabelText('Person');
    await waitFor(() => expect(trigger).toBeEnabled());
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Everyone with Sync ClickUp on', 'Nguyễn Văn A']);
    fireEvent.click(screen.getByRole('option', { name: 'Nguyễn Văn A' }));
    fireEvent.change(within(dialog).getByLabelText('Week'), { target: { value: '2026-W48' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync' }));
    await within(dialog).findByRole('list', { name: 'Sync results' });
    expect(bodyOf(callsTo(s.mock, 'POST /api/admin/clickup-sync')[0]!)).toEqual({ unitId: '1', week: '2026-W48', personnelId: 'P1' });
  });

  test('server từ chối (không ai bật, người chưa bật): hiện lỗi, không có kết quả', async () => {
    setup([withFolder], clickUpAdminMe, {
      'GET /api/employees': () => json([]),
      'POST /api/admin/clickup-sync': () => json({ error: 'Nobody in this Unit has Sync ClickUp on, so nothing was synced.' }, 400),
    });
    renderRoute(PATH);
    const dialog = await openSync();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nobody in this Unit has Sync ClickUp on, so nothing was synced.');
    expect(within(dialog).queryByRole('list', { name: 'Sync results' })).not.toBeInTheDocument();
  });
});
