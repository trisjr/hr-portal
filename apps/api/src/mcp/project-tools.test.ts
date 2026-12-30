// Tool quản lý Dự án logwork qua MCP (ADR 0021, #346).
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { setupMcpServer } from './testing.js';

const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const LIST = 'list_logwork_projects';
const CHAT = '19:nhom-gla@thread.v2';

/** Server ngày 07/12/2026 09:00, token quản lý Dự án logwork của Admin và client của nó. */
async function setup() {
  const s = await setupMcpServer({ now: vn('2026-12-07', '09:00') });
  const { secret } = await s.createToken(ADMIN, { canManageProjects: true });
  const { client } = await s.connect(secret);
  const list = () => client.callTool({ name: LIST, arguments: {} });
  /** Tên mọi tool mà token thấy. */
  const seen = async (use = secret) => (await (await s.connect(use)).client.listTools()).tools.map((x) => x.name);
  return { ...s, secret, client, list, seen };
}

describe('ai thấy tool Dự án logwork', () => {
  test('token có quyền của Admin và CEO thấy thêm đúng một tool, chỉ đọc; owner không phải Admin, CEO thì không thấy', async () => {
    const s = await setup();
    s.t.repos.employees.update(s.t.employee('TNM001').id, { email: OWNER_EMAIL });
    const base = await s.seen((await s.createToken(ADMIN)).secret);
    expect(base).not.toContain(LIST);
    for (const upn of [ADMIN, CEO]) {
      expect(await s.seen((await s.createToken(upn, { canManageProjects: true })).secret), upn).toEqual([...base, LIST]);
    }
    expect(await s.seen((await s.createToken(OWNER_EMAIL, { canManageHolidays: true })).secret)).not.toContain(LIST);
    const tool = (await s.client.listTools()).tools.find((x) => x.name === LIST)!;
    expect(tool.annotations?.readOnlyHint).toBe(true);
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
    const add = async (body: Record<string, unknown>) => {
      const res = await s.api('POST', '/api/admin/logwork-projects', ADMIN, body);
      expect(res.status).toBe(200);
      return ((await res.json()) as { id: string }).id;
    };
    const gla = await add({ name: 'GLA Talent Platform', code: 'GLA', description: 'Sản phẩm GLA', chatId: CHAT });
    const internal = await add({ name: 'Internal' });
    const old = await add({ name: 'Dự án cũ', code: 'OLD' });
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
