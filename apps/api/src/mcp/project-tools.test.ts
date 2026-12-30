// Tool quản lý Dự án logwork qua MCP (ADR 0021, #346, #347). Luật ghi chi tiết đã có test ở `api/logwork-projects.test.ts`;
// ở đây mỗi loại từ chối một ca để chắc tool dùng đúng luật đó.
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { setupMcpServer } from './testing.js';

const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const LIST = 'list_logwork_projects';
const ADD = 'add_logwork_project';
const UPDATE = 'update_logwork_project';
const TOOLS = [LIST, ADD, UPDATE];
const CHAT = '19:nhom-gla@thread.v2';
const OTHER_CHAT = '19:nhom-khac@thread.v2';

interface ToolResult {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: Record<string, unknown>;
}

/** Server ngày 07/12/2026 09:00, token quản lý Dự án logwork của Admin và client của nó. */
async function setup() {
  const s = await setupMcpServer({ now: vn('2026-12-07', '09:00') });
  const { secret, token } = await s.createToken(ADMIN, { canManageProjects: true });
  const { client } = await s.connect(secret);
  const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as ToolResult;
  const list = () => call(LIST);
  /** Gọi tool ghi phải thành công, trả dự án trong kết quả; kết quả không bao giờ có ID nhóm chat. */
  const write = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args);
    if (r.isError) throw new Error(r.content[0]!.text);
    expect(JSON.stringify(r)).not.toContain('@thread.v2');
    return r.structuredContent!.project as { id: string };
  };
  /** Tên mọi tool mà token thấy. */
  const seen = async (use = secret) => (await (await s.connect(use)).client.listTools()).tools.map((x) => x.name);
  /** Thêm dự án như trang Logwork projects, có thể kèm Nhóm dự án. */
  const siteAdd = async (body: Record<string, unknown>) => {
    const res = await s.api('POST', '/api/admin/logwork-projects', ADMIN, body);
    expect(res.status).toBe(200);
    return (await res.json()) as { id: string };
  };
  /** Mọi dự án đang lưu, kể cả Nhóm dự án. */
  const stored = () => s.t.repos.logworkProjects.list();
  /** Mã các dự án agent thấy trong `get_logwork_context`. */
  const contextCodes = async () =>
    ((await call('get_logwork_context')).structuredContent!.projects as { code: string }[]).map((p) => p.code);
  const logs = () => s.t.logger.lines.filter((l) => l.includes('Sửa Dự án logwork qua MCP'));
  return { ...s, secret, token, client, call, list, write, seen, siteAdd, stored, contextCodes, logs };
}

describe('ai thấy tool Dự án logwork', () => {
  test('token có quyền của Admin và CEO thấy thêm đúng 3 tool, hai tool ghi đòi người dùng xác nhận; owner không phải Admin, CEO thì không thấy', async () => {
    const s = await setup();
    s.t.repos.employees.update(s.t.employee('TNM001').id, { email: OWNER_EMAIL });
    const base = await s.seen((await s.createToken(ADMIN)).secret);
    for (const name of TOOLS) expect(base).not.toContain(name);
    for (const upn of [ADMIN, CEO]) {
      expect(await s.seen((await s.createToken(upn, { canManageProjects: true })).secret), upn).toEqual([...base, ...TOOLS]);
    }
    const ownerSees = await s.seen((await s.createToken(OWNER_EMAIL, { canManageHolidays: true })).secret);
    for (const name of TOOLS) expect(ownerSees).not.toContain(name);
    const tools = (await s.client.listTools()).tools.filter((x) => TOOLS.includes(x.name));
    expect(tools.filter((x) => x.annotations?.readOnlyHint === true).map((x) => x.name)).toEqual([LIST]);
    expect(tools.filter((x) => x._meta?.['anthropic/requiresUserInteraction'] === true).map((x) => x.name)).toEqual([ADD, UPDATE]);
  });

  test('token của Admin chỉ có quyền gửi Tin agent và quản lý Ngày lễ: không thấy tool, gọi thẳng bị từ chối', async () => {
    const s = await setup();
    const { secret } = await s.createToken(ADMIN, { canSendMessages: true, canManageHolidays: true });
    expect(await s.seen(secret)).not.toContain(LIST);
    const { client } = await s.connect(secret);
    const call = client.callTool({ name: LIST, arguments: {} }).then((r) => {
      if (r.isError) throw new Error('isError');
    });
    await expect(call).rejects.toThrow();
  });

  test('chủ thôi là Admin, kể cả khi vẫn là owner: request kế tiếp mất tool, tool logwork vẫn dùng được', async () => {
    const s = await setup();
    expect(await s.seen()).toContain(LIST);
    s.t.repos.employees.update(s.t.employee('TNM020').id, { role: 'Member', email: OWNER_EMAIL });
    expect(await s.seen()).not.toContain(LIST);
    const { client } = await s.connect(s.secret);
    expect((await client.callTool({ name: 'get_logwork_context', arguments: {} })).isError).toBeFalsy();
  });
});

describe('list_logwork_projects', () => {
  test('trả mọi dự án theo thứ tự trên trang, cả dự án ngừng dùng và dự án chưa có mã; không có ID nhóm chat', async () => {
    const s = await setup();
    const { id: gla } = await s.siteAdd({ name: 'GLA Talent Platform', code: 'GLA', description: 'Sản phẩm GLA', chatId: CHAT });
    const { id: internal } = await s.siteAdd({ name: 'Internal' });
    const { id: old } = await s.siteAdd({ name: 'Dự án cũ', code: 'OLD' });
    expect((await s.api('PUT', `/api/admin/logwork-projects/${old}`, ADMIN, { active: false })).status).toBe(200);
    expect((await s.api('POST', '/api/admin/logwork-projects/reorder', ADMIN, { ids: [old, gla, internal] })).status).toBe(200);

    const r = await s.list();
    expect(r.structuredContent).toEqual({
      projects: [
        { id: old, name: 'Dự án cũ', code: 'OLD', description: null, active: false, hasChat: false },
        { id: gla, name: 'GLA Talent Platform', code: 'GLA', description: 'Sản phẩm GLA', active: true, hasChat: true },
        { id: internal, name: 'Internal', code: null, description: null, active: true, hasChat: false },
      ],
    });
    expect(JSON.stringify(r)).not.toContain(CHAT);
  });

  test('chưa có dự án nào thì trả danh sách rỗng', async () => {
    const s = await setup();
    const r = await s.list();
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({ projects: [] });
  });

  test('tính vào hạn mức 120 lượt đọc mỗi phút của token', async () => {
    const s = await setup();
    for (let i = 0; i < 119; i++) await s.list();
    expect((await s.list()).isError).toBeFalsy();
    const r = await s.list();
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toMatch(/Too many read calls/);
  });
});

describe('add_logwork_project', () => {
  test('thêm dự án đang dùng vào cuối danh sách, mã và mô tả không bắt buộc; dự án có mã hiện trong get_logwork_context', async () => {
    const s = await setup();
    const gla = await s.write(ADD, { name: ' GLA Talent Platform ', code: 'GLA', description: 'Sản phẩm GLA' });
    const internal = await s.write(ADD, { name: 'Internal' });
    expect(gla).toEqual({ id: gla.id, name: 'GLA Talent Platform', code: 'GLA', description: 'Sản phẩm GLA', active: true, hasChat: false });
    expect(internal).toEqual({ id: internal.id, name: 'Internal', code: null, description: null, active: true, hasChat: false });
    expect((await s.list()).structuredContent).toEqual({ projects: [gla, internal] });
    expect(await s.contextCodes()).toEqual(['GLA']);
  });

  test('mã và mô tả gửi null thì như chuỗi rỗng: dự án mới không có mã, không có mô tả', async () => {
    const s = await setup();
    for (const [name, empty] of [['Internal', null], ['Vận hành', '']] as const) {
      const added = await s.write(ADD, { name, code: empty, description: empty });
      expect(added).toEqual({ id: added.id, name, code: null, description: null, active: true, hasChat: false });
    }
  });
});

describe('update_logwork_project', () => {
  test('chỉ đổi trường được gửi, chuỗi rỗng xóa mã và mô tả; Nhóm dự án đã gắn giữ nguyên', async () => {
    const s = await setup();
    const { id } = await s.siteAdd({ name: 'GLA', code: 'GLA', description: 'Sản phẩm GLA', chatId: CHAT });
    const before = { id, name: 'GLA', code: 'GLA', description: 'Sản phẩm GLA', active: true, hasChat: true };

    expect(await s.write(UPDATE, { id, name: 'GLA Talent Platform' })).toEqual({ ...before, name: 'GLA Talent Platform' });
    expect(await s.write(UPDATE, { id, code: 'GTP', description: 'Nền tảng tuyển dụng' })).toEqual({
      ...before,
      name: 'GLA Talent Platform',
      code: 'GTP',
      description: 'Nền tảng tuyển dụng',
    });
    const cleared = await s.write(UPDATE, { id, code: '', description: '' });
    expect(cleared).toEqual({ ...before, name: 'GLA Talent Platform', code: null, description: null });
    expect((await s.list()).structuredContent).toEqual({ projects: [cleared] });
    expect((await s.stored())[0]!.chatId).toBe(CHAT);
  });

  test('null xóa mã và mô tả như chuỗi rỗng; trường không gửi vẫn giữ nguyên', async () => {
    const s = await setup();
    const { id } = await s.siteAdd({ name: 'GLA', code: 'GLA', description: 'Sản phẩm GLA', chatId: CHAT });
    const before = { id, name: 'GLA', code: 'GLA', description: 'Sản phẩm GLA', active: true, hasChat: true };

    expect(await s.write(UPDATE, { id, code: null })).toEqual({ ...before, code: null });
    const cleared = await s.write(UPDATE, { id, description: null });
    expect(cleared).toEqual({ ...before, code: null, description: null });
    expect((await s.list()).structuredContent).toEqual({ projects: [cleared] });
  });

  test('ngừng dùng thì dự án biến khỏi get_logwork_context, dùng lại thì hiện lại', async () => {
    const s = await setup();
    const { id } = await s.write(ADD, { name: 'GLA Talent Platform', code: 'GLA' });
    expect(await s.write(UPDATE, { id, active: false })).toMatchObject({ code: 'GLA', active: false });
    expect(await s.contextCodes()).toEqual([]);
    expect(await s.write(UPDATE, { id, active: true })).toMatchObject({ code: 'GLA', active: true });
    expect(await s.contextCodes()).toEqual(['GLA']);
  });
});

describe('luật chung của hai tool ghi', () => {
  test('bị từ chối thì trả đúng câu lỗi của trang, không đổi gì, không ghi log', async () => {
    const s = await setup();
    const { id: gla } = await s.siteAdd({ name: 'GLA Talent Platform', code: 'GLA', chatId: CHAT });
    const { id: old } = await s.siteAdd({ name: 'Dự án cũ', code: 'OLD' });
    expect((await s.api('PUT', `/api/admin/logwork-projects/${old}`, ADMIN, { active: false })).status).toBe(200);
    const before = await s.stored();
    const longCode = 'x'.repeat(21);
    const longDescription = 'x'.repeat(501);
    const cases: [string, Record<string, unknown>, string][] = [
      [ADD, { name: ' ' }, 'Enter a project name.'],
      [ADD, { name: 'Mới', code: longCode }, 'Code must be at most 20 characters.'],
      [ADD, { name: 'Mới', description: longDescription }, 'Description must be at most 500 characters.'],
      [ADD, { name: 'dự án CŨ' }, 'Project "dự án CŨ" already exists.'],
      [ADD, { name: 'Mới', code: 'old' }, 'Code "old" is already used by another project.'],
      [UPDATE, { id: gla, name: 'x'.repeat(101) }, 'Project name must be at most 100 characters.'],
      [UPDATE, { id: gla, code: longCode }, 'Code must be at most 20 characters.'],
      [UPDATE, { id: gla, description: longDescription }, 'Description must be at most 500 characters.'],
      [UPDATE, { id: gla, name: 'dự án CŨ' }, 'Project "dự án CŨ" already exists.'],
      [UPDATE, { id: gla, name: 'Tên mới', code: 'old' }, 'Code "old" is already used by another project.'],
      [UPDATE, { id: gla }, 'Nothing to change.'],
      [UPDATE, { id: '999', name: 'Mới' }, 'Project not found.'],
    ];
    for (const [tool, args, message] of cases) {
      const r = await s.call(tool, args);
      expect(r.isError, `${tool} ${JSON.stringify(args)}`).toBe(true);
      expect(r.content[0]!.text).toBe(message);
    }
    expect(await s.stored()).toEqual(before);
    expect(s.logs()).toEqual([]);
  });

  test('gọi lại lượt thêm thì bị từ chối vì trùng tên, không có dự án thứ hai', async () => {
    const s = await setup();
    const added = await s.write(ADD, { name: 'Internal' });
    const r = await s.call(ADD, { name: 'Internal' });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe('Project "Internal" already exists.');
    expect((await s.list()).structuredContent).toEqual({ projects: [added] });
  });

  test('client gửi thêm nhóm chat: không gắn, không đổi, không gỡ Nhóm dự án; chỉ gửi nhóm chat thì không có gì để đổi', async () => {
    const s = await setup();
    const { id } = await s.siteAdd({ name: 'GLA', chatId: CHAT });
    expect(await s.write(ADD, { name: 'Internal', chatId: OTHER_CHAT })).toMatchObject({ hasChat: false });
    for (const chatId of [OTHER_CHAT, '', null]) {
      expect(await s.write(UPDATE, { id, description: 'Mô tả mới', chatId })).toMatchObject({ hasChat: true });
      const r = await s.call(UPDATE, { id, chatId });
      expect(r.isError).toBe(true);
      expect(r.content[0]!.text).toBe('Nothing to change.');
    }
    expect((await s.stored()).map((p) => p.chatId)).toEqual([CHAT, null]);
  });

  test('tính vào hạn mức 30 lượt ghi mỗi phút của token; lượt vượt không ghi gì', async () => {
    const s = await setup();
    const { id } = await s.write(ADD, { name: 'Internal' });
    for (let i = 0; i < 29; i++) await s.call(UPDATE, { id });
    const before = await s.stored();
    for (const [tool, args] of [[ADD, { name: 'Mới' }], [UPDATE, { id, name: 'Mới' }]] as const) {
      const r = await s.call(tool, args);
      expect(r.isError).toBe(true);
      expect(r.content[0]!.text).toMatch(/Too many write calls/);
    }
    expect(await s.stored()).toEqual(before);
    expect(s.logs()).toHaveLength(1);
  });

  test('mỗi lượt ghi xong một dòng log có người, token, tool và dự án, không có token', async () => {
    const s = await setup();
    const { id } = await s.write(ADD, { name: 'Internal' });
    await s.write(UPDATE, { id, code: 'INT' });
    const logs = s.logs();
    expect(logs).toHaveLength(2);
    for (const [i, tool] of [ADD, UPDATE].entries()) {
      expect(logs[i]).toContain(`"personnelId":"TNM020","tokenId":"${s.token.id}","tool":"${tool}","projectId":"${id}"`);
      expect(logs[i]).not.toContain(s.secret);
    }
  });

  test('mô tả tool dặn agent: xem danh sách trước và trước khi gọi lại, hỏi mã; hệ quả của xóa mã, đổi tên và ngừng dùng', async () => {
    const s = await setup();
    const tools = (await s.client.listTools()).tools;
    const description = (name: string) => tools.find((x) => x.name === name)!.description;
    for (const text of [/Call list_logwork_projects first/, /again before you retry/, /ask for one: without a code get_logwork_context leaves the project out and no agent can log to it/]) {
      expect(description(ADD)).toMatch(text);
    }
    for (const text of [
      /Warn the user before you call: after the code is cleared, get_logwork_context leaves the project out and no agent can log to it/,
      /after a rename or after a project is no longer used, people with a Logwork draft on it must choose a project again/,
      /a rename in the middle of a week splits that week's Logwork into two ClickUp archives/,
    ]) {
      expect(description(UPDATE)).toMatch(text);
    }
  });
});
