import type { ClickUpSyncWeekDto, MeDto, PersonalAccessTokenCreatedDto, PersonalAccessTokenDto } from '@hr-portal/contract';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { NO_RIGHTS, OWNER_RIGHTS } from '@/test-permissions';
import { bodyOf, callsTo, json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, ceoMe, headMe, meDto, memberMe, ownerMe } from '@/testing/me';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** Không hồ sơ nhân viên, không quyền nào. */
const unknownMe = meDto('Member', { employee: null });

/** Mở trang thật tại `/cai-dat`. Chỉ khai báo `/api/me` và `extra`: trang gọi thêm đường dẫn nào là lỗi. */
async function openSettings(me: MeDto, extra: Parameters<typeof mockApi>[0] = {}) {
  const mock = mockApi({ 'GET /api/me': () => json(me), ...extra });
  renderRoute('/cai-dat');
  await screen.findByRole('heading', { level: 1, name: 'Settings' });
  return mock;
}

const primaryNav = () => screen.getByRole('navigation', { name: 'Primary navigation' });

test.each([
  ['Member', memberMe],
  ['owner không có hồ sơ', ownerMe],
  ['người không hồ sơ, không quyền', unknownMe],
])('%s mở được trang: breadcrumb, mục đang chọn và tiêu đề tab đều là Settings', async (_, me) => {
  await openSettings(me);
  expect(within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByText('Settings')).toBeInTheDocument();
  expect(within(primaryNav()).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  expect(document.title).toBe('Settings - HR');
});

describe('Giao diện', () => {
  const openAccountMenu = async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Account and appearance' }), { key: 'Enter' });
    return screen.findByRole('menu');
  };
  const scheme = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;

  test('chưa chọn gì thì là System; đổi ở Settings thì áp dụng ngay và menu tài khoản theo cùng', async () => {
    await openSettings(unknownMe);
    const appearance = within(screen.getByRole('region', { name: 'Appearance' }));
    expect(appearance.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['System (Light)', 'Light', 'Dark']);
    expect(appearance.getByRole('radio', { name: 'System (Light)' })).toBeChecked();

    fireEvent.click(appearance.getByRole('radio', { name: 'Dark' }));
    expect(appearance.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(scheme()).toBe('dark');
    expect(within(await openAccountMenu()).getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
  });

  test('đổi ở menu tài khoản thì Settings theo cùng', async () => {
    await openSettings(memberMe);
    fireEvent.click(within(await openAccountMenu()).getByRole('menuitemradio', { name: 'Light' }));
    expect(await screen.findByRole('radio', { name: 'Light' })).toBeChecked();
    expect(scheme()).toBe('light');
  });
});

describe('AI agents', () => {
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
  const MCP_ON = { logworkMcpEnabled: true };
  const panel = () => screen.getByRole('region', { name: 'AI agents' });
  const findPanel = () => screen.findByRole('region', { name: 'AI agents' });

  function setupAgent(tokens: PersonalAccessTokenDto[], extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({ 'GET /api/me': () => json(mcpMe), [TOKENS]: () => json(tokens), ...extra });
  }

  test.each([
    ['Member', memberMe, ['Appearance', 'AI agents']],
    ['Head', headMe, ['Appearance', 'AI agents']],
    ['Admin', adminMe, ['Appearance', 'AI agents', 'Company']],
    ['CEO', ceoMe, ['Appearance', 'AI agents', 'Company']],
    ['owner', { ...ownerMe, employee: memberMe.employee }, ['Appearance', 'AI agents', 'Company']],
  ])('%s có hồ sơ nhân viên: mục đứng ngay sau Appearance, danh sách token hiện sẵn', async (_, me, sections) => {
    const mock = setupAgent([token()], { 'GET /api/me': () => json({ ...me, ...MCP_ON }) });
    renderRoute('/cai-dat');
    expect(await within(await findPanel()).findByText('Claude Code laptop')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(sections);
    expect(callsTo(mock, TOKENS)).toHaveLength(1);
  });

  test.each([
    ['server tắt MCP', adminMe],
    ['owner không có hồ sơ', { ...ownerMe, ...MCP_ON }],
    ['người không hồ sơ, không quyền', { ...unknownMe, ...MCP_ON }],
  ])('%s: không có mục, không gọi API token', async (_, me) => {
    const mock = await openSettings(me);
    expect(screen.queryByRole('region', { name: 'AI agents' })).not.toBeInTheDocument();
    expect(callsTo(mock, TOKENS)).toHaveLength(0);
  });

  test('tải token lỗi: lỗi chỉ nằm trong mục này, các mục khác vẫn dùng được', async () => {
    setupAgent([], { 'GET /api/me': () => json({ ...adminMe, ...MCP_ON }), [TOKENS]: () => json({ error: 'Database is down.' }, 500) });
    renderRoute('/cai-dat');
    await within(await findPanel()).findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByRole('region', { name: 'Company' })).toBeInTheDocument();
  });

  /** Mở trang lúc `now` với `tokens`, trả các dòng của danh sách. */
  async function openRows(tokens: PersonalAccessTokenDto[], now = '2026-12-10T03:00:00.000Z') {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    setupAgent(tokens);
    renderRoute('/cai-dat');
    return within(await within(await findPanel()).findByRole('list', { name: 'Your tokens' })).getAllByRole('listitem');
  }

  test('liệt kê token: tên, lần dùng gần nhất ("Never used" khi chưa dùng), số ngày còn lại và ngày tạo theo ngày giờ VN', async () => {
    const [first, second] = await openRows([
      token(),
      // 18:00 UTC đã sang ngày hôm sau ở VN.
      token({ id: 'T2', name: 'VS Code', createdAt: '2026-11-30T18:00:00.000Z', lastUsedAt: '2026-12-08T03:00:00.000Z' }),
    ]);
    expect(within(first!).getByRole('heading', { name: 'Claude Code laptop' })).toBeInTheDocument();
    expect(first).toHaveTextContent('Never used');
    expect(first).toHaveTextContent('Expires in 81 days, 01/03/2027');
    expect(first).toHaveTextContent('Created 01/12/2026');
    expect(within(first!).queryByText('Expired', { selector: '[data-slot="badge"]' })).not.toBeInTheDocument();
    expect(second).toHaveTextContent('Last used 08/12/2026 10:00');
    expect(second).toHaveTextContent('Created 01/12/2026');
    expect(within(panel()).queryByText('No tokens yet')).not.toBeInTheDocument();
  });

  test('dùng hôm nay (theo ngày VN) thì chỉ ghi giờ', async () => {
    // 23:30 giờ VN ngày 09/12 và 00:10 giờ VN ngày 10/12 cùng là ngày 09/12 theo UTC.
    const [yesterday, today] = await openRows(
      [token({ lastUsedAt: '2026-12-09T16:30:00.000Z' }), token({ id: 'T2', lastUsedAt: '2026-12-09T17:10:00.000Z' })],
      '2026-12-09T17:20:00.000Z',
    );
    expect(yesterday).toHaveTextContent('Last used 09/12/2026 23:30');
    expect(today).toHaveTextContent('Last used today 00:10');
  });

  test.each([
    ['còn 8 ngày', '2026-12-18T02:30:00.000Z', 'Expires in 8 days', false],
    ['còn 7 ngày', '2026-12-17T02:30:00.000Z', 'Expires in 7 days', true],
    ['còn 1 ngày', '2026-12-11T02:30:00.000Z', 'Expires in 1 day,', true],
    ['hết hạn hôm nay', '2026-12-10T10:30:00.000Z', 'Expires today at 17:30', true],
  ])('hạn %s: từ 7 ngày trở xuống là cảnh báo', async (_, expiresAt, text, warned) => {
    const [row] = await openRows([token({ expiresAt })]);
    expect(row).toHaveTextContent(text);
    expect(row!.querySelector('.text-warning') !== null).toBe(warned);
  });

  test.each([
    ['không có quyền thêm', {}, 'Logwork only'],
    ['gửi Tin agent (#326)', { canSendMessages: true }, 'Logwork, messages'],
    ['quản lý Ngày lễ (#343)', { canManageHolidays: true }, 'Logwork, holidays'],
    ['quản lý Dự án logwork (#346)', { canManageProjects: true }, 'Logwork, projects'],
    ['cả ba', { canSendMessages: true, canManageHolidays: true, canManageProjects: true }, 'Logwork, messages, holidays, projects'],
  ])('quyền của token: %s', async (_, rights, text) => {
    const [row] = await openRows([token(rights)]);
    expect(within(row!).getByText(text)).toBeInTheDocument();
  });

  test('chưa có token: trạng thái trống mời tạo token', async () => {
    setupAgent([]);
    renderRoute('/cai-dat');
    expect(await within(await findPanel()).findByText('No tokens yet')).toBeInTheDocument();
    expect(within(panel()).getAllByRole('button', { name: 'Create token' }).length).toBeGreaterThan(0);
  });

  test('tải danh sách lỗi: báo lỗi kèm Retry, bấm Retry tải lại', async () => {
    let calls = 0;
    const mock = setupAgent([], { [TOKENS]: () => (calls++ === 0 ? json({ error: 'Database is down.' }, 500) : json([token()])) });
    renderRoute('/cai-dat');
    const alert = await within(await findPanel()).findByRole('alert');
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
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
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
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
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
        'POST /api/personal-tokens': () => json(created()),
      });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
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
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      expect(openCreate().queryByRole('switch', { name: 'Manage holidays' })).not.toBeInTheDocument();
    });

    test('quyền quản lý Dự án logwork (#346): Admin và CEO thấy công tắc mặc định tắt, bật thì gửi true', async () => {
      const mock = setupAgent([], {
        'GET /api/me': () => json(meDto('Member', { logworkMcpEnabled: true, can: meDto('Admin').can })),
        'POST /api/personal-tokens': () => json(created()),
      });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      const form = openCreate();
      const manage = form.getByRole('switch', { name: 'Manage logwork projects' });
      expect(manage).not.toBeChecked();
      expect(manage).toHaveAccessibleDescription(/for the whole company/);
      expect(form.getByRole('group', { name: 'Also allow' })).toHaveAccessibleDescription('You cannot change these after the token is created.');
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
      });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      expect(openCreate().queryByRole('switch', { name: 'Manage logwork projects' })).not.toBeInTheDocument();
    });

    test.each([
      ['Admin', adminMe, ['Send Teams messages', 'Manage holidays', 'Manage logwork projects']],
      ['CEO', ceoMe, ['Send Teams messages', 'Manage holidays', 'Manage logwork projects']],
      ['owner có hồ sơ', { ...ownerMe, employee: memberMe.employee }, ['Send Teams messages', 'Manage holidays']],
      ['Head', headMe, ['Send Teams messages']],
    ])('%s thấy đúng các công tắc quyền của mình', async (_, me, switches) => {
      setupAgent([], { 'GET /api/me': () => json({ ...me, ...MCP_ON }) });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      const shown = openCreate().getAllByRole('switch');
      expect(shown).toHaveLength(switches.length);
      switches.forEach((name, i) => expect(shown[i]).toHaveAccessibleName(name));
    });

    test('đóng dialog: secret biến mất; tải lại trang cũng không có lại', async () => {
      setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      const first = renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Claude Code laptop' } });
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByDisplayValue(SECRET);

      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Token created' })).not.toBeInTheDocument());
      expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument();

      first.unmount();
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(SECRET);
    });

    test('Esc đóng form còn trống, không đóng form đã nhập tên hay hộp đang hiện secret', async () => {
      setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      const escape = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      openCreate();
      escape();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'Laptop' } });
      escape();
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      await screen.findByDisplayValue(SECRET);
      escape();
      expect(screen.getByDisplayValue(SECRET)).toBeInTheDocument();
    });

    test('Copy chép cấu hình vào clipboard', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      setupAgent([], { 'POST /api/personal-tokens': () => json(created()) });
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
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
      renderRoute('/cai-dat');
      await within(await findPanel()).findByText('No tokens yet');
      const form = openCreate();
      fireEvent.change(form.getByRole('textbox', { name: /Name/ }), { target: { value: 'x' } });
      fireEvent.click(form.getByRole('button', { name: 'Create' }));
      const alert = await within(screen.getByRole('dialog')).findByRole('alert');
      expect(alert).toHaveTextContent('Name must be 1 to 100 characters.');
      // Chân dialog dính đáy nên form có thể đang cuộn: lỗi ở đầu form phải nhận focus để cuộn tới.
      expect(alert.parentElement).toHaveFocus();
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
      renderRoute('/cai-dat');
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
      await waitFor(() => expect(within(panel()).queryByText('Claude Code laptop')).not.toBeInTheDocument());
      expect(within(panel()).getByText('VS Code')).toBeInTheDocument();
      expect(callsTo(mock, 'DELETE /api/personal-tokens/T1')).toHaveLength(1);
    });

    test('thu hồi: bấm Revoke mở hộp xác nhận nêu tên token, chưa gọi API', async () => {
      const mock = setupAgent([token()]);
      renderRoute('/cai-dat');
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('Revoke Claude Code laptop?');
      expect(dialog).toHaveTextContent('stop working immediately');
      expect(callsTo(mock, 'DELETE /api/personal-tokens/T1')).toHaveLength(0);
    });

    test('thu hồi: Cancel không gọi API, token vẫn còn', async () => {
      const mock = setupAgent([token()]);
      renderRoute('/cai-dat');
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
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
      renderRoute('/cai-dat');
      fireEvent.click(await within(await findPanel()).findByRole('button', { name: 'Revoke Claude Code laptop' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
      const alert = await within(panel()).findByRole('alert');
      expect(alert).toHaveTextContent('Not found.');
      expect(within(panel()).getByText('Claude Code laptop')).toBeInTheDocument();
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(deletes).toBe(2));
    });

    test('token API báo hết hạn vẫn hiện, có badge "Expired" và ngày hết hạn', async () => {
      setupAgent([token({ expiresAt: '2026-12-01T02:30:00.000Z', expired: true })]);
      renderRoute('/cai-dat');
      const row = await within(await findPanel()).findByRole('listitem');
      expect(within(row).getByText('Expired', { selector: '[data-slot="badge"]' })).toBeInTheDocument();
      expect(row).toHaveTextContent('Expired 01/12/2026');
      // Agent đã ngừng từ lúc hết hạn, nên hộp xác nhận không nói nó sắp ngừng.
      fireEvent.click(within(row).getByRole('button', { name: 'Revoke Claude Code laptop' }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('has already expired');
      expect(dialog).not.toHaveTextContent('stop working');
    });
  });
});

describe('ClickUp', () => {
  const SYNC = 'GET /api/clickup-sync';
  const PUT = 'PUT /api/clickup-sync';
  const ARCHIVE_ON = { clickUpArchiveEnabled: true };
  const NO_FOLDER = 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.';
  const week = (over: Partial<ClickUpSyncWeekDto> = {}): ClickUpSyncWeekDto => ({
    week: '2026-W50',
    enabled: false,
    blockedReason: null,
    canSync: false,
    lastSync: null,
    tasks: [],
    ...over,
  });
  const enabledWith = (lastSync: ClickUpSyncWeekDto['lastSync']) => week({ enabled: true, canSync: true, lastSync });
  const synced = enabledWith({ at: '2026-12-09T03:00:00.000Z', outcome: 'synced', error: null });
  const section = () => within(screen.getByRole('region', { name: 'ClickUp' }));
  const findToggle = () => screen.findByRole('switch', { name: 'Sync to ClickUp' });
  const toggle = () => screen.getByRole('switch', { name: 'Sync to ClickUp' });
  const lock = () => screen.getByRole('button', { name: 'Off, locked: Sync to ClickUp' });

  function openSync(sync: ClickUpSyncWeekDto, extra: Parameters<typeof mockApi>[0] = {}, me: MeDto = memberMe) {
    return openSettings({ ...me, ...ARCHIVE_ON }, { [SYNC]: () => json(sync), ...extra });
  }

  test.each([
    ['Member', memberMe, ['Appearance', 'AI agents', 'ClickUp']],
    ['Head', headMe, ['Appearance', 'AI agents', 'ClickUp']],
    ['Admin', adminMe, ['Appearance', 'AI agents', 'ClickUp', 'Company']],
    ['CEO', ceoMe, ['Appearance', 'AI agents', 'ClickUp', 'Company']],
    ['owner', { ...ownerMe, employee: memberMe.employee }, ['Appearance', 'AI agents', 'ClickUp', 'Company']],
  ])('%s có hồ sơ nhân viên: mục đứng sau AI agents, trước Company', async (_, me, sections) => {
    const mock = await openSync(week(), { 'GET /api/personal-tokens': () => json([]) }, { ...me, logworkMcpEnabled: true });
    await findToggle();
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(sections);
    expect(callsTo(mock, SYNC)).toHaveLength(1);
  });

  test.each([
    ['server tắt bản lưu ClickUp', adminMe],
    ['owner không có hồ sơ', { ...ownerMe, ...ARCHIVE_ON }],
    ['người không hồ sơ, không quyền', { ...unknownMe, ...ARCHIVE_ON }],
  ])('%s: không có mục, không gọi API sync', async (_, me) => {
    const mock = await openSettings(me);
    expect(screen.queryByRole('region', { name: 'ClickUp' })).not.toBeInTheDocument();
    expect(callsTo(mock, SYNC)).toHaveLength(0);
  });

  test('bật: gửi enabled true, hiện kết quả sync cạnh công tắc', async () => {
    const mock = await openSync(week(), { [PUT]: () => json(synced) });
    expect(await findToggle()).not.toBeChecked();
    expect(section().queryByText(/synced/i)).not.toBeInTheDocument();
    fireEvent.click(toggle());
    expect(await section().findByText('Synced W50 on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(toggle()).toBeChecked();
    expect(bodyOf(callsTo(mock, PUT)[0]!)).toEqual({ enabled: true });
  });

  test('bật mà sync lỗi: công tắc vẫn bật, hiện lỗi', async () => {
    const error = 'MS: No sprint list in the ClickUp Folder for this week.';
    await openSync(week(), { [PUT]: () => json(enabledWith({ at: '2026-12-09T03:00:00.000Z', outcome: 'failed', error })) });
    fireEvent.click(await findToggle());
    expect(await section().findByText('Sync failed on 09/12/2026 10:00.')).toBeInTheDocument();
    expect(section().getByText(error)).toBeInTheDocument();
    expect(toggle()).toBeChecked();
  });

  test('bật mà Unit không có Folder lúc sync: công tắc vẫn bật, hiện noFolder', async () => {
    await openSync(week(), { [PUT]: () => json(enabledWith({ at: '2026-12-09T03:00:00.000Z', outcome: 'noFolder', error: null })) });
    fireEvent.click(await findToggle());
    expect(await section().findByText('Not synced on 09/12/2026 10:00: your Unit has no ClickUp Folder.')).toBeInTheDocument();
    expect(toggle()).toBeChecked();
  });

  test('đang bật: báo đang ghi, bấm thêm không gửi lần nữa', async () => {
    let finish: (r: Response) => void = () => undefined;
    const mock = await openSync(week(), { [PUT]: () => new Promise<Response>((resolve) => (finish = resolve)) });
    fireEvent.click(await findToggle());
    expect(await section().findByText('Saving…')).toBeInTheDocument();
    fireEvent.click(toggle());
    finish(json(synced));
    expect(await section().findByText(/^Synced/)).toBeInTheDocument();
    expect(section().queryByText('Saving…')).not.toBeInTheDocument();
    expect(callsTo(mock, PUT)).toHaveLength(1);
  });

  test('mở Settings lúc khác: chỉ có công tắc, không có kết quả sync cũ', async () => {
    await openSync(enabledWith({ at: '2026-12-09T03:00:00.000Z', outcome: 'failed', error: 'MS: ClickUp 401 Token invalid' }));
    expect(await findToggle()).toBeChecked();
    expect(section().queryByText(/sync failed|401/i)).not.toBeInTheDocument();
  });

  test('tắt: gửi enabled false, không hiện kết quả sync', async () => {
    const mock = await openSync(synced, { [PUT]: () => json({ ...synced, enabled: false }) });
    fireEvent.click(await findToggle());
    await waitFor(() => expect(toggle()).not.toBeChecked());
    expect(bodyOf(callsTo(mock, PUT)[0]!)).toEqual({ enabled: false });
    expect(section().queryByText(/^Synced/)).not.toBeInTheDocument();
  });

  test('không có Unit hay Folder: icon khóa thay công tắc, lý do ở dòng chữ và ở tooltip khi focus', async () => {
    await openSync(week({ blockedReason: NO_FOLDER }));
    expect(await section().findByText(NO_FOLDER)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(lock()).toHaveAccessibleDescription(NO_FOLDER);
    expect(section().getByText('Off')).toBeInTheDocument();
    lock().focus();
    expect(lock()).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`Off. ${NO_FOLDER}`);
  });

  test('công tắc có chữ trạng thái cạnh nó: Off, bật xong thành On', async () => {
    await openSync(week(), { [PUT]: () => json(synced) });
    expect((await findToggle()).closest('label')).toHaveTextContent('Off');
    fireEvent.click(toggle());
    await waitFor(() => expect(toggle().closest('label')).toHaveTextContent('On'));
  });

  test('đang bật mà Unit mất Folder: vẫn tắt được', async () => {
    const mock = await openSync(week({ enabled: true, blockedReason: NO_FOLDER }), {
      [PUT]: () => json(week({ blockedReason: NO_FOLDER })),
    });
    expect(await findToggle()).toBeEnabled();
    expect(section().getByText(NO_FOLDER)).toBeInTheDocument();
    fireEvent.click(toggle());
    await waitFor(() => expect(lock()).toBeInTheDocument());
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(bodyOf(callsTo(mock, PUT)[0]!)).toEqual({ enabled: false });
  });

  test('server từ chối bật: báo lỗi, công tắc giữ trạng thái cũ', async () => {
    await openSync(week(), { [PUT]: () => json({ error: 'Your Unit has no ClickUp Folder yet.' }, 400) });
    fireEvent.click(await findToggle());
    expect(await section().findByRole('alert')).toHaveTextContent('Your Unit has no ClickUp Folder yet.');
    expect(toggle()).not.toBeChecked();
  });

  /** PUT lỗi; `GET` lần đầu trả `before`, các lần sau trả `reread`. */
  function openFailedPut(before: ClickUpSyncWeekDto, reread: () => Response) {
    let loads = 0;
    return openSync(before, {
      [SYNC]: () => (loads++ === 0 ? json(before) : reread()),
      [PUT]: () => json({ error: 'Server error.' }, 500),
    });
  }

  test('bật lỗi nhưng server đã lưu: đọc lại thấy đang bật, giữ lỗi, không coi lần sync cũ là kết quả mới', async () => {
    const mock = await openFailedPut(week(), () => json(synced));
    fireEvent.click(await findToggle());
    expect(await section().findByRole('alert')).toHaveTextContent('Server error.');
    expect(toggle()).toBeChecked();
    expect(toggle().closest('label')).toHaveTextContent('On');
    expect(section().queryByText(/^Synced/)).not.toBeInTheDocument();
    expect(section().queryByText('Saving…')).not.toBeInTheDocument();
    expect(callsTo(mock, SYNC)).toHaveLength(2);
  });

  test('bật lỗi, đọc lại thấy vừa bị khóa: hiện khóa kèm lý do và lỗi', async () => {
    await openFailedPut(week(), () => json(week({ blockedReason: NO_FOLDER })));
    fireEvent.click(await findToggle());
    expect(await section().findByRole('alert')).toHaveTextContent('Server error.');
    expect(lock()).toHaveAccessibleDescription(NO_FOLDER);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  test('tắt lỗi và đọc lại cũng lỗi: giữ trạng thái trước và lỗi của lượt ghi', async () => {
    await openFailedPut(synced, () => json({ error: 'Read failed.' }, 500));
    fireEvent.click(await findToggle());
    expect(await section().findByRole('alert')).toHaveTextContent('Server error.');
    expect(toggle()).toBeChecked();
    expect(section().queryByText('Read failed.')).not.toBeInTheDocument();
  });

  test('đang tải: mục hiện skeleton, chưa có công tắc', async () => {
    await openSync(week(), { [SYNC]: () => new Promise<Response>(() => undefined) });
    expect(section().getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  test('tải lỗi: lỗi và Retry chỉ nằm trong mục này, các mục khác vẫn dùng được', async () => {
    let loads = 0;
    const mock = await openSync(week(), { [SYNC]: () => (loads++ === 0 ? json({ error: 'Server error.' }, 500) : json(week())) }, adminMe);
    expect(await section().findByRole('alert')).toHaveTextContent('Server error.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByRole('region', { name: 'Company' })).toBeInTheDocument();
    fireEvent.click(section().getByRole('button', { name: 'Retry' }));
    expect(await findToggle()).not.toBeChecked();
    expect(callsTo(mock, SYNC)).toHaveLength(2);
  });
});

describe('Kết nối hệ thống (Company)', () => {
  const ON = { clickUpArchiveEnabled: true, logworkMcpEnabled: true, timesheetSyncEnabled: true };
  const OFF = { clickUpArchiveEnabled: false, logworkMcpEnabled: false, timesheetSyncEnabled: false };
  /** Người có hồ sơ còn thấy mục AI agents và ClickUp khi kết nối bật, nên trang tải thêm hai API này. */
  const PERSONAL = {
    'GET /api/personal-tokens': () => json([]),
    'GET /api/clickup-sync': () =>
      json({ week: '2026-W50', enabled: false, blockedReason: null, canSync: false, lastSync: null, tasks: [] } satisfies ClickUpSyncWeekDto),
  };
  const company = () => within(screen.getByRole('region', { name: 'Company' }));
  /** Tên và trạng thái của từng kết nối, theo thứ tự trên trang. */
  const states = () =>
    company()
      .getAllByRole('listitem')
      .map((li) => [within(li).getByRole('heading').textContent, within(li).getByText(/^(On|Off)$/).textContent]);
  const links = () => company().queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

  const UNITS = ['Manage in Units', '/admin/don-vi'];
  const EXPORT = ['Export timesheet', '/admin/xuat-cong'];

  test.each([
    ['Admin', adminMe, [UNITS, EXPORT]],
    ['CEO', ceoMe, [UNITS, EXPORT]],
    ['owner', ownerMe, [UNITS]],
  ])('%s thấy cả ba kết nối đang bật và link tới trang mình vào được', async (_, me, expected) => {
    await openSettings({ ...me, ...ON }, PERSONAL);
    expect(states()).toEqual([
      ['ClickUp archive', 'On'],
      ['AI agents (MCP)', 'On'],
      ['SharePoint timesheet', 'On'],
    ]);
    expect(links()).toEqual(expected);
  });

  test.each([
    ['Admin', adminMe],
    ['CEO', ceoMe],
    ['owner', ownerMe],
  ])('%s: cả ba đang tắt thì vẫn liệt kê đủ là Off, không có link', async (_, me) => {
    const mock = await openSettings({ ...me, ...OFF });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(states()).toEqual([
      ['ClickUp archive', 'Off'],
      ['AI agents (MCP)', 'Off'],
      ['SharePoint timesheet', 'Off'],
    ]);
    expect(links()).toEqual([]);
  });

  test('mỗi kết nối theo đúng cờ của nó', async () => {
    await openSettings({ ...adminMe, ...OFF, timesheetSyncEnabled: true });
    expect(states().map(([, state]) => state)).toEqual(['Off', 'Off', 'On']);
    expect(links()).toEqual([EXPORT]);
  });

  test('nói chỉ người vận hành hệ thống bật tắt được, và không có công tắc', async () => {
    await openSettings({ ...adminMe, ...ON }, PERSONAL);
    expect(company().getByText(/Only the system operator can turn these on or off/)).toBeInTheDocument();
    expect(company().queryByRole('switch')).not.toBeInTheDocument();
    expect(company().queryByRole('button')).not.toBeInTheDocument();
  });

  test.each([
    ['Member', memberMe],
    ['Head', headMe],
    ['người không hồ sơ, không quyền', unknownMe],
  ])('%s, MCP và bản lưu ClickUp tắt: chỉ có Appearance, không có Company, và trang không gọi API nào khác', async (_, me) => {
    const mock = await openSettings({ ...me, ...OFF, timesheetSyncEnabled: true });
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Appearance']);
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe('Điện thoại', () => {
  /** Màn 390px: chỉ các query `max-width` từ 390 trở lên là khớp. */
  const phone = () =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0) >= 390,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

  test.each([
    ['Member', memberMe, ['Today', 'Logwork', 'My month']],
    ['Head', headMe, ['Today', 'Logwork', 'My month', 'Overview', 'More']],
    ['Admin', adminMe, ['Today', 'Logwork', 'My month', 'Overview', 'More']],
    ['CEO', ceoMe, ['Today', 'Logwork', 'Overview', 'Approvals', 'More']],
    ['owner', ownerMe, ['Today', 'Overview', 'Employees', 'Units', 'More']],
  ])('thanh dưới của %s: trang cá nhân trước, mục thừa nằm sau More, không có Settings', async (_, me, items) => {
    phone();
    await openSettings(me);
    expect(within(primaryNav()).getAllByRole('listitem').map((li) => li.textContent)).toEqual(items);
  });

  test('mở Settings từ nút menu ở góc trên bên trái', async () => {
    phone();
    mockApi({ 'GET /api/me': () => json(unknownMe), 'GET /api/today': () => json({ error: 'x' }, 500) });
    renderRoute('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Toggle navigation sidebar' }));
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'Navigation menu' })).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });
});
