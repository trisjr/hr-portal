import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { TEST_ORIGIN } from '../site/testing.js';
import { setupMcpServer } from './testing.js';

const NOW = vn('2026-12-07', '09:00');
const MEMBER = 'tnm001@tenomad.test';
const DAY_MS = 86_400_000;

let dist: string;

beforeAll(async () => {
  dist = await mkdtemp(path.join(tmpdir(), 'hr-mcp-'));
  await writeFile(path.join(dist, 'index.html'), '<!doctype html><div id="root">spa-shell</div>');
});

afterAll(async () => {
  await rm(dist, { recursive: true, force: true });
});

const setup = (o: { enabled?: boolean } = {}) => setupMcpServer({ now: NOW, distDir: dist, ...o });
const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` });

describe('cờ, Origin và fallback SPA', () => {
  test('MCP_ENABLED tắt: /mcp trả 404, không rơi sang SPA', async () => {
    const { app, rawMcp } = await setup({ enabled: false });
    const res = await rawMcp({});
    expect(res.status).toBe(404);
    const get = await app.request('/mcp');
    expect(get.status).toBe(404);
    expect(await get.text()).not.toContain('spa-shell');
  });

  test('GET /mcp có token hợp lệ không bao giờ trả trang SPA', async () => {
    const { app, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    const res = await app.request('/mcp', { headers: { ...bearer(secret), Accept: 'text/event-stream' } });
    expect(res.status).toBe(405);
    expect(await res.text()).not.toContain('spa-shell');
  });

  test('Origin khác SITE_BASE_URL: 403; đúng origin hay không có Origin thì chạy', async () => {
    const { rawMcp, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    expect((await rawMcp({ ...bearer(secret), Origin: 'https://evil.example.com' })).status).toBe(403);
    expect((await rawMcp({ ...bearer(secret), Origin: TEST_ORIGIN })).status).toBe(200);
    const res = await rawMcp(bearer(secret));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('token cá nhân ở /mcp', () => {
  test('không có token hoặc token sai: 401 kèm WWW-Authenticate Bearer', async () => {
    const { rawMcp, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    const cases: Record<string, string>[] = [{}, { Authorization: 'Bearer sai' }, { Authorization: secret }, { Authorization: `Basic ${secret}` }];
    for (const headers of cases) {
      const res = await rawMcp(headers);
      expect(res.status, JSON.stringify(headers)).toBe(401);
      expect(res.headers.get('WWW-Authenticate')).toMatch(/^Bearer/);
    }
  });

  test('token hết hạn hoặc đã thu hồi: 401', async () => {
    const { t, api, rawMcp, createToken } = await setup();
    const expiring = await createToken(MEMBER, { days: 30 });
    const revoked = await createToken(MEMBER, { days: 90 });
    await api('DELETE', `/api/personal-tokens/${revoked.token.id}`, MEMBER);
    expect((await rawMcp(bearer(revoked.secret))).status).toBe(401);
    expect((await rawMcp(bearer(expiring.secret))).status).toBe(200);
    t.clock.set(new Date(NOW.getTime() + 30 * DAY_MS));
    expect((await rawMcp(bearer(expiring.secret))).status).toBe(401);
  });

  test('chủ token không còn Active hoặc không còn phải logwork: 401, không tool nào chạy, không ghi lần dùng', async () => {
    const { t, rawMcp, createToken, tokens } = await setup();
    const { secret, token } = await createToken(MEMBER);
    const id = t.employee('TNM001').id;
    t.repos.employees.update(id, { logworkRequired: false });
    expect((await rawMcp(bearer(secret), 'tools/call')).status).toBe(401);
    t.repos.employees.update(id, { logworkRequired: true, active: false });
    expect((await rawMcp(bearer(secret), 'tools/call')).status).toBe(401);
    expect((await tokens.listOwn('TNM001')).find((x) => x.id === token.id)?.lastUsedAt).toBeNull();
  });

  test('request thành công ghi lần dùng gần nhất', async () => {
    const { t, api, rawMcp, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    t.clock.set(new Date(NOW.getTime() + 60_000));
    expect((await rawMcp(bearer(secret))).status).toBe(200);
    const [listed] = (await (await api('GET', '/api/personal-tokens', MEMBER)).json()) as { lastUsedAt: string }[];
    expect(listed!.lastUsedAt).toBe('2026-12-07T02:01:00.000Z');
  });
});

describe('client MCP SDK', () => {
  test('kết nối được bằng 2025-11-25 và 2026-07-28; tools/list đúng hai tool đọc kèm annotations', async () => {
    const { connect, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    for (const version of ['legacy', '2026-07-28'] as const) {
      const { client, protocolVersion } = await connect(secret, version);
      expect(protocolVersion()).toBe(version === 'legacy' ? '2025-11-25' : '2026-07-28');
      const { tools } = await client.listTools();
      expect(tools.map((x) => x.name).sort(), version).toEqual(['get_logwork_context', 'list_logwork_days']);
      for (const tool of tools) {
        expect(tool.annotations, tool.name).toEqual({ readOnlyHint: true, idempotentHint: true, openWorldHint: false });
      }
    }
  });
});
