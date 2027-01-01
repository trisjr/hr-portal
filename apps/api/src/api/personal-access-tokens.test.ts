import type { MeDto, PersonalAccessTokenCreatedDto, PersonalAccessTokenDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { setupMcpServer } from '../mcp/testing.js';

const NOW = vn('2026-12-07', '09:00');
const MEMBER = 'tnm001@tenomad.test';
const OTHER_MEMBER = 'tnm002@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';

describe('MCP_ENABLED tắt', () => {
  test('API token cá nhân trả 404 và /api/me báo tính năng tắt', async () => {
    const { api } = await setupMcpServer({ now: NOW, enabled: false });
    expect((await api('GET', '/api/personal-tokens', MEMBER)).status).toBe(404);
    expect((await api('POST', '/api/personal-tokens', MEMBER, { name: 'x', days: 30 })).status).toBe(404);
    expect((await api('DELETE', '/api/personal-tokens/1', MEMBER)).status).toBe(404);
    expect(((await (await api('GET', '/api/me', MEMBER)).json()) as MeDto).logworkMcpEnabled).toBe(false);
  });

  test('bật thì /api/me báo tính năng bật', async () => {
    const { api } = await setupMcpServer({ now: NOW });
    expect(((await (await api('GET', '/api/me', MEMBER)).json()) as MeDto).logworkMcpEnabled).toBe(true);
  });
});

describe('tạo và liệt kê token', () => {
  test('người chưa có token nhận danh sách rỗng', async () => {
    const { api } = await setupMcpServer({ now: NOW });
    const res = await api('GET', '/api/personal-tokens', MEMBER);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  test('tạo trả token đúng một lần; danh sách không bao giờ có token hay hash', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    const created = await createToken(MEMBER, { name: '  Claude Code laptop  ', days: 30 });
    expect(created.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.token).toEqual({
      id: expect.any(String) as string,
      name: 'Claude Code laptop',
      createdAt: '2026-12-07T02:00:00.000Z',
      expiresAt: '2027-01-06T02:00:00.000Z',
      expired: false,
      lastUsedAt: null,
      canSendMessages: false,
      canManageHolidays: false,
      canManageProjects: false,
    });

    const res = await api('GET', '/api/personal-tokens', MEMBER);
    const text = await res.text();
    expect(text).not.toContain(created.secret);
    const list = JSON.parse(text) as PersonalAccessTokenDto[];
    expect(list).toEqual([created.token]);
    expect(Object.keys(list[0]!).sort()).toEqual(['canManageHolidays', 'canManageProjects', 'canSendMessages', 'createdAt', 'expired', 'expiresAt', 'id', 'lastUsedAt', 'name']);
  });

  test('quyền gửi Tin agent (#326): bật lúc tạo thì có, tắt hay không gửi thì không; danh sách trả đúng từng token', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    const on = await createToken(MEMBER, { name: 'Gửi được', canSendMessages: true });
    const off = await createToken(MEMBER, { name: 'Tắt', canSendMessages: false });
    const missing = await createToken(MEMBER, { name: 'Không gửi trường' });
    expect([on, off, missing].map((c) => c.token.canSendMessages)).toEqual([true, false, false]);
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([missing.token, off.token, on.token]);
  });

  test('quyền gửi không phải true hay false: 400, không tạo token; không có API đổi quyền sau khi tạo', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    for (const canSendMessages of ['true', 1, null, {}]) {
      const res = await api('POST', '/api/personal-tokens', MEMBER, { name: 'x', days: 30, canSendMessages });
      expect(res.status, JSON.stringify(canSendMessages)).toBe(400);
      expect(await res.json()).toEqual({ error: 'canSendMessages must be true or false.' });
    }
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([]);
    const { token } = await createToken(MEMBER);
    for (const method of ['PUT', 'PATCH', 'POST']) {
      expect((await api(method, `/api/personal-tokens/${token.id}`, MEMBER, { canSendMessages: true })).status, method).toBe(404);
    }
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([token]);
  });

  test('quyền quản lý Ngày lễ (#343): Admin, CEO và owner có hồ sơ bật được; không gửi thì không có', async () => {
    const { t, createToken } = await setupMcpServer({ now: NOW });
    t.repos.employees.update(t.employee('TNM001').id, { email: OWNER_EMAIL });
    for (const upn of [ADMIN, 'tnm030@tenomad.test', OWNER_EMAIL]) {
      expect((await createToken(upn, { canManageHolidays: true })).token.canManageHolidays, upn).toBe(true);
    }
    expect((await createToken(ADMIN)).token.canManageHolidays).toBe(false);
  });

  test('quyền quản lý Ngày lễ (#343): Member, Head xin thì 403; giá trị không phải true hay false thì 400; không tạo token', async () => {
    const { api } = await setupMcpServer({ now: NOW });
    for (const upn of [MEMBER, 'tnm010@tenomad.test']) {
      const res = await api('POST', '/api/personal-tokens', upn, { name: 'x', days: 30, canManageHolidays: true });
      expect(res.status, upn).toBe(403);
      expect(await res.json()).toEqual({ error: 'Only owner, Admin and CEO can create a token that manages holidays.' });
      expect(await (await api('GET', '/api/personal-tokens', upn)).json()).toEqual([]);
    }
    for (const canManageHolidays of ['true', 1, null]) {
      const res = await api('POST', '/api/personal-tokens', ADMIN, { name: 'x', days: 30, canManageHolidays });
      expect(res.status, JSON.stringify(canManageHolidays)).toBe(400);
      expect(await res.json()).toEqual({ error: 'canManageHolidays must be true or false.' });
    }
    expect(await (await api('GET', '/api/personal-tokens', ADMIN)).json()).toEqual([]);
  });

  test('quyền quản lý Dự án logwork (#346): Admin và CEO bật được; không gửi thì không có; độc lập với hai quyền kia', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    const rights = ({ token: { canSendMessages, canManageHolidays, canManageProjects } }: PersonalAccessTokenCreatedDto) => ({
      canSendMessages,
      canManageHolidays,
      canManageProjects,
    });
    for (const upn of [ADMIN, CEO]) {
      const on = await createToken(upn, { canManageProjects: true });
      expect(rights(on), upn).toEqual({ canSendMessages: false, canManageHolidays: false, canManageProjects: true });
      const others = await createToken(upn, { canSendMessages: true, canManageHolidays: true });
      expect(rights(others), upn).toEqual({ canSendMessages: true, canManageHolidays: true, canManageProjects: false });
      expect(await (await api('GET', '/api/personal-tokens', upn)).json()).toEqual([others.token, on.token]);
    }
  });

  test('quyền quản lý Dự án logwork (#346): Member, Head và owner không phải Admin, CEO xin thì 403; giá trị không phải true hay false thì 400; không tạo token', async () => {
    const { t, api } = await setupMcpServer({ now: NOW });
    t.repos.employees.update(t.employee('TNM001').id, { email: OWNER_EMAIL });
    for (const upn of [OTHER_MEMBER, 'tnm010@tenomad.test', OWNER_EMAIL]) {
      const res = await api('POST', '/api/personal-tokens', upn, { name: 'x', days: 30, canManageProjects: true });
      expect(res.status, upn).toBe(403);
      expect(await res.json()).toEqual({ error: 'Only Admin and CEO can create a token that manages logwork projects.' });
      expect(await (await api('GET', '/api/personal-tokens', upn)).json()).toEqual([]);
    }
    for (const canManageProjects of ['true', 1, null]) {
      const res = await api('POST', '/api/personal-tokens', ADMIN, { name: 'x', days: 30, canManageProjects });
      expect(res.status, JSON.stringify(canManageProjects)).toBe(400);
      expect(await res.json()).toEqual({ error: 'canManageProjects must be true or false.' });
    }
    expect(await (await api('GET', '/api/personal-tokens', ADMIN)).json()).toEqual([]);
  });

  test('danh sách chỉ ghi quyền đang có hiệu lực: chủ thôi là Admin thì mất quyền Ngày lễ và dự án, giữ quyền gửi; là Admin lại thì có lại', async () => {
    const { t, api, createToken } = await setupMcpServer({ now: NOW });
    const { token } = await createToken(ADMIN, { canSendMessages: true, canManageHolidays: true, canManageProjects: true });
    const list = async () => (await api('GET', '/api/personal-tokens', ADMIN)).json();
    const admin = t.employee('TNM020');
    t.repos.employees.update(admin.id, { role: 'Member' });
    expect(await list()).toEqual([{ ...token, canManageHolidays: false, canManageProjects: false }]);
    t.repos.employees.update(admin.id, { role: admin.role });
    expect(await list()).toEqual([token]);
  });

  test('token tới giờ hết hạn theo đồng hồ của service vẫn trong danh sách, có expired', async () => {
    const { t, api, createToken } = await setupMcpServer({ now: NOW });
    const created = await createToken(MEMBER, { days: 30 });
    t.clock.set(new Date('2027-01-06T01:59:00.000Z'));
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([{ ...created.token, expired: false }]);
    t.clock.set(new Date('2027-01-06T02:00:00.000Z'));
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([{ ...created.token, expired: true }]);
  });

  test('hạn 60 và 90 ngày được; hạn khác hoặc thiếu tên bị từ chối', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    expect((await createToken(MEMBER, { days: 60 })).token.expiresAt).toBe('2027-02-05T02:00:00.000Z');
    expect((await createToken(MEMBER, { days: 90 })).token.expiresAt).toBe('2027-03-07T02:00:00.000Z');
    for (const body of [{ name: 'x', days: 7 }, { name: 'x', days: 365 }, { name: 'x', days: '30' }, { name: 'x' }, { name: '  ', days: 30 }, { days: 30 }]) {
      const res = await api('POST', '/api/personal-tokens', MEMBER, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toHaveLength(2);
  });

  test('owner không có hồ sơ nhận 403', async () => {
    const { api } = await setupMcpServer({ now: NOW });
    expect((await api('GET', '/api/personal-tokens', OWNER_EMAIL)).status).toBe(403);
    expect((await api('POST', '/api/personal-tokens', OWNER_EMAIL, { name: 'x', days: 30 })).status).toBe(403);
    expect((await api('DELETE', '/api/personal-tokens/1', OWNER_EMAIL)).status).toBe(403);
  });

  test('người ghi tự nguyện (không bị bắt logwork) tạo, đặt tên, dùng và thu hồi token như người phải logwork (ADR 0013)', async () => {
    const { api, createToken, rawMcp } = await setupMcpServer({ now: NOW });
    const created = await createToken(ADMIN, { name: '  Agent của Admin  ' });
    expect(created.token.name).toBe('Agent của Admin');
    expect(await (await api('GET', '/api/personal-tokens', ADMIN)).json()).toEqual([created.token]);
    const bearer = { Authorization: `Bearer ${created.secret}` };
    expect((await rawMcp(bearer)).status).toBe(200);
    expect((await api('DELETE', `/api/personal-tokens/${created.token.id}`, ADMIN)).status).toBe(200);
    expect((await rawMcp(bearer)).status).toBe(401);
    expect(await (await api('GET', '/api/personal-tokens', ADMIN)).json()).toEqual([]);
  });

  test('người không còn Active nhận 403', async () => {
    const { t, api } = await setupMcpServer({ now: NOW });
    t.repos.employees.update(t.employee('TNM001').id, { active: false });
    expect((await api('POST', '/api/personal-tokens', MEMBER, { name: 'x', days: 30 })).status).toBe(403);
  });
});

describe('thu hồi token', () => {
  test('thu hồi token của mình: biến khỏi danh sách', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    const keep = await createToken(MEMBER, { name: 'Giữ' });
    const gone = await createToken(MEMBER, { name: 'Bỏ' });
    const res = await api('DELETE', `/api/personal-tokens/${gone.token.id}`, MEMBER);
    expect(res.status).toBe(200);
    expect(await (await api('GET', '/api/personal-tokens', MEMBER)).json()).toEqual([keep.token]);
  });

  test('id token của người khác hoặc không có thật bị từ chối và không đổi gì', async () => {
    const { api, createToken } = await setupMcpServer({ now: NOW });
    const theirs = await createToken(OTHER_MEMBER);
    for (const id of [theirs.token.id, '999999', '9999999999', 'abc']) {
      expect((await api('DELETE', `/api/personal-tokens/${id}`, MEMBER)).status, id).toBe(404);
    }
    expect(await (await api('GET', '/api/personal-tokens', OTHER_MEMBER)).json()).toEqual([theirs.token]);
  });
});
