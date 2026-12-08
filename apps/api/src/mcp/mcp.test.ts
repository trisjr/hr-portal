import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { todayTopic } from '../shared/ports/events.js';
import { parseLocalDate } from '../shared/time.js';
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

const setup = (o: { enabled?: boolean; cachedEmployees?: boolean } = {}) => setupMcpServer({ now: NOW, distDir: dist, ...o });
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

  test('import:hr cho chủ token nghỉ hay thôi phải logwork: request ngay sau đó trả 401, không chờ làm mới cache', async () => {
    const { t, rawMcp, createToken } = await setup({ cachedEmployees: true });
    const { secret } = await createToken(MEMBER);
    expect((await rawMcp(bearer(secret))).status).toBe(200);
    const id = t.employee('TNM001').id;
    t.repos.employees.update(id, { active: false });
    expect((await rawMcp(bearer(secret))).status).toBe(401);
    t.repos.employees.update(id, { active: true, logworkRequired: false });
    expect((await rawMcp(bearer(secret))).status).toBe(401);
    t.repos.employees.update(id, { logworkRequired: true });
    expect((await rawMcp(bearer(secret))).status).toBe(200);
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
  test('kết nối được bằng 2025-11-25 và 2026-07-28; tools/list đúng 5 tool kèm annotations, chỉ delete_logwork_entry đòi người dùng xác nhận', async () => {
    const { connect, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    for (const version of ['legacy', '2026-07-28'] as const) {
      const { client, protocolVersion } = await connect(secret, version);
      expect(protocolVersion()).toBe(version === 'legacy' ? '2025-11-25' : '2026-07-28');
      const { tools } = await client.listTools();
      expect(Object.fromEntries(tools.map((x) => [x.name, x.annotations])), version).toEqual({
        get_logwork_context: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
        list_logwork_days: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
        add_logwork_entry: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        update_logwork_entry: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
        delete_logwork_entry: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      });
      expect(Object.fromEntries(tools.filter((x) => x._meta !== undefined).map((x) => [x.name, x._meta])), version).toEqual({
        delete_logwork_entry: { 'anthropic/requiresUserInteraction': true },
      });
    }
  });
});

describe('get_logwork_context', () => {
  test('trả chủ token, hôm nay theo giờ VN, hạng mục đang dùng theo thứ tự Admin và giờ chốt tháng này, tháng trước', async () => {
    const { t, connect, createToken } = await setup();
    const categories = t.repos.logworkCategories;
    const dev = (await categories.add('Dev'))!;
    const old = (await categories.add('Old'))!;
    const meeting = (await categories.add('Meeting'))!;
    await categories.update(old.id, { active: false });
    await categories.reorder([meeting.id, old.id, dev.id]);
    // 23:30 giờ VN ngày 7/12 vẫn là "hôm nay" 7/12, dù giờ UTC đã sang 16:30.
    t.clock.set(vn('2026-12-07', '23:30'));
    const { secret } = await createToken(MEMBER);
    const { client } = await connect(secret);

    const result = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      person: { personnelId: 'TNM001', fullName: 'Nguyễn Văn A' },
      required: true,
      today: '2026-12-07',
      categories: ['Meeting', 'Dev'],
      months: [
        { month: '2026-12', closesAt: '2027-01-01T03:30:00.000Z', closed: false },
        { month: '2026-11', closesAt: '2026-12-01T03:30:00.000Z', closed: true },
      ],
      drafts: [],
      rules: expect.any(String) as string,
    });
  });
});

describe('list_logwork_days', () => {
  test('các ngày phải logwork tới hôm nay kèm dòng; ngày không dòng và không nghỉ cả ngày có cờ empty', async () => {
    const { t, connect, createToken } = await setup();
    t.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-04'), type: 'P', half: 'Cả ngày' }]);
    const line = await t.repos.logworkEntries.add({
      personnelId: 'TNM001',
      workDate: parseLocalDate('2026-12-03'),
      addedAt: vn('2026-12-03', '17:00'),
      category: 'Dev',
      content: 'Sửa lỗi đăng nhập',
      links: ['https://github.com/x/y/pull/1'],
    });
    await t.repos.logworkEntries.add({
      personnelId: 'TNM002',
      workDate: parseLocalDate('2026-12-02'),
      addedAt: vn('2026-12-02', '17:00'),
      category: 'Dev',
      content: 'Dòng của người khác',
      links: [],
    });
    const { secret } = await createToken(MEMBER);
    const { client } = await connect(secret, '2026-07-28');

    const result = await client.callTool({ name: 'list_logwork_days', arguments: { month: '2026-12' } });
    expect(result.isError).toBeFalsy();
    const page = result.structuredContent as { month: string; closed: boolean; days: { date: string; onLeave: boolean; empty: boolean; entries: unknown[] }[] };
    expect(page.month).toBe('2026-12');
    expect(page.closed).toBe(false);
    expect(page.days.map(({ date, onLeave, empty }) => ({ date, onLeave, empty }))).toEqual([
      { date: '2026-12-07', onLeave: false, empty: true },
      { date: '2026-12-04', onLeave: true, empty: false },
      { date: '2026-12-03', onLeave: false, empty: false },
      { date: '2026-12-02', onLeave: false, empty: true },
      { date: '2026-12-01', onLeave: false, empty: true },
    ]);
    expect(page.days[2]!.entries).toEqual([
      {
        lineId: line.lineId,
        addedAt: '2026-12-03T10:00:00.000Z',
        category: 'Dev',
        content: 'Sửa lỗi đăng nhập',
        links: ['https://github.com/x/y/pull/1'],
      },
    ]);
  });

  test('không truyền month thì lấy tháng hiện tại theo giờ VN', async () => {
    const { connect, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    const { client } = await connect(secret);
    const result = await client.callTool({ name: 'list_logwork_days', arguments: {} });
    expect((result.structuredContent as { month: string }).month).toBe('2026-12');
  });

  test('tháng không có ngày nào phải logwork trả danh sách rỗng; month sai định dạng trả isError', async () => {
    const { connect, createToken } = await setup();
    const { secret } = await createToken(MEMBER);
    const { client } = await connect(secret);
    const future = await client.callTool({ name: 'list_logwork_days', arguments: { month: '2027-01' } });
    expect((future.structuredContent as { days: unknown[] }).days).toEqual([]);
    const bad = await client.callTool({ name: 'list_logwork_days', arguments: { month: '12/2026' } });
    expect(bad.isError).toBe(true);
    expect(bad.content).toEqual([{ type: 'text', text: 'month must be in YYYY-MM format, e.g. 2026-12.' }]);
  });
});

describe('giới hạn lượt đọc theo token', () => {
  test('lượt đọc thứ 121 trong một phút trả isError; token khác không bị ảnh hưởng; qua phút thì đọc lại được', async () => {
    const { t, connect, createToken } = await setup();
    const busy = await createToken(MEMBER, { name: 'Bận' });
    const idle = await createToken(MEMBER, { name: 'Rảnh' });
    const { client } = await connect(busy.secret);
    for (let i = 1; i <= 120; i++) {
      const ok = await client.callTool({ name: i % 2 === 0 ? 'get_logwork_context' : 'list_logwork_days', arguments: {} });
      expect(ok.isError, `lượt ${i}`).toBeFalsy();
    }
    const limited = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect(limited.isError).toBe(true);
    expect(JSON.stringify(limited.content)).toMatch(/Too many read calls.*Stop/);

    const other = (await connect(idle.secret)).client;
    expect((await other.callTool({ name: 'get_logwork_context', arguments: {} })).isError).toBeFalsy();

    t.clock.set(new Date(NOW.getTime() + 60_000));
    expect((await client.callTool({ name: 'get_logwork_context', arguments: {} })).isError).toBeFalsy();
  });
});

/**
 * Dựng server có một hạng mục đang dùng `Dev` và một hạng mục ngừng dùng `Old`, rồi nối client MCP của `upn` (mặc định
 * TNM001). Mặc định người đó đã bấm In sáng lúc NOW nên đang trong ca và dòng agent thêm vào logwork; `punchedIn: false`
 * thì không có mốc nào.
 */
async function writer(o: { enabled?: boolean; punchedIn?: boolean; upn?: string } = {}) {
  const s = await setup(o);
  const upn = o.upn ?? MEMBER;
  await s.t.repos.logworkCategories.add('Dev');
  const old = (await s.t.repos.logworkCategories.add('Old'))!;
  await s.t.repos.logworkCategories.update(old.id, { active: false });
  if (o.punchedIn !== false) await s.punch(upn, 'CHECK_IN', 'Sáng');
  const created = await s.createToken(upn);
  const { client } = await s.connect(created.secret);
  const add = (args: Record<string, unknown>) =>
    client.callTool({
      name: 'add_logwork_entry',
      arguments: { workDate: '2026-12-07', category: 'Dev', content: 'Sửa lỗi đăng nhập', requestId: 'req-1', ...args },
    });
  const update = (args: Record<string, unknown>) =>
    client.callTool({
      name: 'update_logwork_entry',
      arguments: { workDate: '2026-12-07', category: 'Dev', content: 'Đã sửa nội dung', ...args },
    });
  const remove = (args: Record<string, unknown>) =>
    client.callTool({ name: 'delete_logwork_entry', arguments: { workDate: '2026-12-07', ...args } });
  /** Thêm một dòng qua MCP lúc NOW, trả id dòng. */
  const added = async (requestId = 'req-seed') =>
    ((await add({ requestId })).structuredContent as { line: { lineId: string } }).line.lineId;
  return { ...s, client, token: created.token, secret: created.secret, add, update, remove, added };
}

describe('add_logwork_entry', () => {
  test('dòng thêm qua MCP hiện ở GET /api/logwork/:month, đóng ngày thiếu logwork đang mở thành Has logwork, phát tín hiệu realtime', async () => {
    const { t, deps, api, add } = await writer();
    const missing = await t.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), shift: null, reason: '', note: null,
      status: 'Chờ duyệt', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    const signals: string[] = [];
    deps.events.connect('TNM001', [todayTopic('TNM001')], { send: (s) => signals.push(s), close: () => undefined });

    const result = await add({ links: ['https://github.com/x/y/pull/1'] });

    expect(result.isError).toBeFalsy();
    const out = result.structuredContent as { line: { lineId: string; workDate: string }; lines: { lineId: string }[] };
    expect(out.line).toEqual({
      lineId: expect.any(String) as string,
      workDate: '2026-12-07',
      addedAt: '2026-12-07T02:00:00.000Z',
      category: 'Dev',
      content: 'Sửa lỗi đăng nhập',
      links: ['https://github.com/x/y/pull/1'],
    });
    expect(out.lines.map((l) => l.lineId)).toEqual([out.line.lineId]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as { days: { date: string; entries: { lineId: string; content: string }[] }[] };
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries).toEqual([
      expect.objectContaining({ lineId: out.line.lineId, content: 'Sửa lỗi đăng nhập' }),
    ]);
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Đã có logwork');
    expect(signals).toContain('today');
  });

  test('dòng thêm trên site có source site, không token; dòng thêm qua MCP có source mcp và id của token', async () => {
    const { t, api, add, token } = await writer();
    const site = await api('POST', '/api/actions', MEMBER, {
      verb: 'addLogwork', personnelId: 'TNM001', workDate: '2026-12-07', category: 'Dev', content: 'Gõ tay trên site',
    });
    expect(site.status).toBe(200);
    const mcp = (await add({ requestId: 'req-mcp' })).structuredContent as { line: { lineId: string } };

    const [typed, viaMcp] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(viaMcp!.lineId).toBe(mcp.line.lineId);
    expect(await t.repos.logworkEntries.originOf(typed!)).toEqual({ source: 'site', tokenId: null, requestId: null });
    expect(await t.repos.logworkEntries.originOf(viaMcp!)).toEqual({ source: 'mcp', tokenId: token.id, requestId: 'req-mcp' });
  });

  test('gọi lại cùng requestId cùng nội dung trả đúng dòng cũ, không thêm dòng; khác nội dung thì isError, không đổi gì', async () => {
    const { t, add } = await writer();
    const payload = { requestId: 'req-retry', links: ['https://github.com/x/y/pull/1'] };
    const first = (await add(payload)).structuredContent as { line: { lineId: string } };
    t.clock.set(vn('2026-12-07', '09:05'));
    const retry = await add(payload);
    expect(retry.isError).toBeFalsy();
    expect(retry.structuredContent).toEqual(await add(payload).then((r) => r.structuredContent));
    expect((retry.structuredContent as { line: { lineId: string; addedAt: string } }).line).toMatchObject({
      lineId: first.line.lineId,
      addedAt: '2026-12-07T02:00:00.000Z',
    });

    const reused = 'This requestId was already used for a different line. Send a new requestId to add a new line.';
    for (const changed of [{ content: 'Nội dung khác' }, { category: 'Khác' }, { links: [] }, { workDate: '2026-12-04' }]) {
      const result = await add({ ...payload, ...changed });
      expect(result.isError, JSON.stringify(changed)).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: reused }]);
    }
    const lines = await t.repos.logworkEntries.listRange('TNM001', parseLocalDate('2026-12-01'), parseLocalDate('2026-12-07'));
    expect(lines.map((l) => [l.lineId, l.content])).toEqual([[first.line.lineId, 'Sửa lỗi đăng nhập']]);
  });

  test('lượt ghi thứ 31 trong một phút trên một token trả isError và không ghi; lượt đọc vẫn theo hạn mức riêng', async () => {
    const { t, client, add } = await writer();
    for (let i = 1; i <= 30; i++) {
      expect((await add({ requestId: `req-${i}` })).isError, `lượt ${i}`).toBeFalsy();
    }
    const limited = await add({ requestId: 'req-31' });
    expect(limited.isError).toBe(true);
    expect(JSON.stringify(limited.content)).toMatch(/Too many write calls.*Stop/);
    expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'))).toHaveLength(30);
    expect((await client.callTool({ name: 'get_logwork_context', arguments: {} })).isError).toBeFalsy();
  });

  test('mỗi lượt ghi qua MCP thành công ghi đúng một dòng log: mã nhân sự, id dòng, verb, id token; lượt bị từ chối thì không', async () => {
    const { t, add, token } = await writer();
    const before = t.logger.lines.length;
    await add({ content: '', requestId: 'req-bad' });
    expect(t.logger.lines.slice(before)).toEqual([]);
    const { line } = (await add({ requestId: 'req-ok' })).structuredContent as { line: { lineId: string } };
    await add({ requestId: 'req-ok' });
    const written = t.logger.lines.slice(before).filter((l) => l.includes('MCP'));
    expect(written).toEqual([
      `INFO Ghi logwork qua MCP ${JSON.stringify({ personnelId: 'TNM001', lineId: line.lineId, verb: 'addLogwork', tokenId: token.id })}`,
    ]);
  });

  test('nội dung đúng 500 ký tự được nhận', async () => {
    const { add } = await writer();
    const result = await add({ content: 'x'.repeat(500) });
    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { line: { content: string } }).line.content).toBe('x'.repeat(500));
  });

  test('mỗi luật ghi trả isError với lời báo của site và không ghi gì', async () => {
    const { t, api, add } = await writer();
    const cases: [Record<string, unknown>, string][] = [
      [{ workDate: '2026-12-08' }, 'You cannot log work for a future day.'],
      [{ workDate: '2026-12-06' }, 'This is not a working day for you.'],
      [{ category: 'Old' }, 'Choose a category from the list.'],
      [{ category: 'Không có' }, 'Choose a category from the list.'],
      [{ content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ content: 'x'.repeat(501) }, 'Content must be 1 to 500 characters.'],
      [{ links: ['https://ok.example.com', 'ftp://files.example.com/a'] }, 'Links must start with http:// or https://.'],
      [{ workDate: '07/12/2026' }, 'workDate must be a date in YYYY-MM-DD format, e.g. 2026-12-07.'],
      [{ requestId: '  ' }, 'requestId must not be empty. Send a new unique id, e.g. a UUID, for each new line.'],
    ];
    for (const [i, [args, message]] of cases.entries()) {
      const result = await add({ requestId: `req-${i}`, ...args });
      expect(result.isError, message).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: message }]);
    }
    // Qua giờ chốt công tháng 12 (03:30 ngày 1/1 giờ UTC), token 30 ngày vẫn còn hạn.
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const closed = await add({ requestId: 'req-closed' });
    expect(closed.content).toEqual([{ type: 'text', text: 'This month is closed. Logwork can no longer be changed.' }]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as { days: { entries: unknown[] }[] };
    expect(page.days.flatMap((d) => d.entries)).toEqual([]);
  });
});

const CONFIRM_ON_SITE = /confirm.*Logwork page.*https:\/\/hr\.example\.com\/logwork\/2026-12/;
type AddOut = {
  result: 'recorded' | 'draft';
  line?: { lineId: string; workDate: string; addedAt: string; content: string };
  draft?: { draftId: string; workDate: string; createdAt: string; category: string; content: string; links: string[] };
  message?: string;
};
const outOf = (r: { structuredContent?: unknown }) => r.structuredContent as AddOut;
type MonthPage = {
  days: { date: string; entries: { lineId: string; content: string }[]; drafts: { draftId: string; content: string }[] }[];
};

describe('bản nháp logwork: agent thêm dòng lúc chủ không đang trong ca (ADR 0011)', () => {
  test('có In, chưa Out: trả recorded và dòng vào logwork như cũ', async () => {
    const { api, add } = await writer();
    const result = await add({});
    expect(result.isError).toBeFalsy();
    expect(outOf(result).result).toBe('recorded');
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    const today = page.days.find((d) => d.date === '2026-12-07')!;
    expect(today.entries.map((e) => e.lineId)).toEqual([outOf(result).line!.lineId]);
    expect(today.drafts).toEqual([]);
  });

  test('chưa có In: trả draft kèm lời nhắc xác nhận trên trang Logwork; không thêm dòng, ngày thiếu logwork vẫn mở, phát tín hiệu realtime', async () => {
    const { t, deps, api, add, token } = await writer({ punchedIn: false });
    const missing = await t.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), shift: null, reason: '', note: null,
      status: 'Chờ duyệt', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    const signals: string[] = [];
    deps.events.connect('TNM001', [todayTopic('TNM001')], { send: (s) => signals.push(s), close: () => undefined });
    const before = t.logger.lines.length;

    const result = await add({ links: ['https://github.com/x/y/pull/1'] });

    expect(result.isError).toBeFalsy();
    const out = outOf(result);
    expect(out.result).toBe('draft');
    expect(out.line).toBeUndefined();
    expect(out.draft).toEqual({
      draftId: expect.any(String) as string,
      workDate: '2026-12-07',
      createdAt: '2026-12-07T02:00:00.000Z',
      category: 'Dev',
      content: 'Sửa lỗi đăng nhập',
      links: ['https://github.com/x/y/pull/1'],
    });
    expect(out.message).toMatch(CONFIRM_ON_SITE);
    expect(JSON.stringify(result.content)).toMatch(CONFIRM_ON_SITE);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    const today = page.days.find((d) => d.date === '2026-12-07')!;
    expect(today.entries).toEqual([]);
    expect(today.drafts).toEqual([expect.objectContaining({ draftId: out.draft!.draftId, content: 'Sửa lỗi đăng nhập' })]);
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Chờ duyệt');
    // Nguồn logwork của ngày thiếu logwork, báo cáo và Sync ClickUp không thấy bản nháp.
    expect(await deps.logwork.getDailyLogwork(t.employee('TNM001'), parseLocalDate('2026-12-07'))).toEqual({ status: 'Không', lines: [] });
    expect(signals).toContain('today');
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([
      `INFO Ghi bản nháp logwork qua MCP ${JSON.stringify({ personnelId: 'TNM001', draftId: out.draft!.draftId, verb: 'addLogwork', tokenId: token.id })}`,
    ]);
  });

  test('đã Out sáng, chưa In chiều: draft', async () => {
    const { t, punch, add } = await writer();
    t.clock.set(vn('2026-12-07', '12:00'));
    await punch(MEMBER, 'CHECK_OUT', 'Sáng');
    expect(outOf(await add({})).result).toBe('draft');
  });

  test('quên Out sáng: trong ca tới trước 13:30, từ 13:30 là draft', async () => {
    const { t, add } = await writer();
    t.clock.set(vn('2026-12-07', '13:29'));
    expect(outOf(await add({ requestId: 'req-a' })).result).toBe('recorded');
    t.clock.set(vn('2026-12-07', '13:30'));
    expect(outOf(await add({ requestId: 'req-b' })).result).toBe('draft');
  });

  test('quên Out chiều: vẫn recorded tới 23:58, từ 23:59 là draft', async () => {
    const { t, punch, add } = await writer({ punchedIn: false });
    t.clock.set(vn('2026-12-07', '13:30'));
    await punch(MEMBER, 'CHECK_IN', 'Chiều');
    t.clock.set(vn('2026-12-07', '23:58'));
    expect(outOf(await add({ requestId: 'req-a' })).result).toBe('recorded');
    t.clock.set(vn('2026-12-07', '23:59'));
    expect(outOf(await add({ requestId: 'req-b' })).result).toBe('draft');
  });

  test('mốc In Admin chấm hộ tính như In tự bấm', async () => {
    const { api, add } = await writer({ punchedIn: false });
    const proxy = await api('POST', '/api/actions', 'tnm020@tenomad.test', {
      verb: 'proxy', mode: 'one', personnelId: 'TNM001', slot: 'inMorning', workDate: '2026-12-07', time: '08:00', reason: 'quên bấm',
    });
    expect(proxy.status).toBe(200);
    expect(outOf(await add({})).result).toBe('recorded');
  });

  test('xét theo lúc gọi, không theo ngày của dòng: trong ca thì ghi bù ngày cũ vào logwork; 21:00 sau Out chiều thì dòng hôm nay thành draft', async () => {
    const { t, punch, add } = await writer();
    expect(outOf(await add({ workDate: '2026-12-04', requestId: 'req-old' })).result).toBe('recorded');
    t.clock.set(vn('2026-12-07', '13:30'));
    await punch(MEMBER, 'CHECK_IN', 'Chiều');
    t.clock.set(vn('2026-12-07', '17:30'));
    await punch(MEMBER, 'CHECK_OUT', 'Chiều');
    t.clock.set(vn('2026-12-07', '21:00'));
    expect(outOf(await add({ requestId: 'req-today' })).result).toBe('draft');
  });

  test('gọi lại cùng requestId cùng nội dung trả đúng bản nháp cũ; khác nội dung thì isError; không thêm gì', async () => {
    const { t, api, add } = await writer({ punchedIn: false });
    const payload = { requestId: 'req-retry', links: ['https://github.com/x/y/pull/1'] };
    const first = outOf(await add(payload));
    t.clock.set(vn('2026-12-07', '09:05'));
    const retry = await add(payload);
    expect(retry.isError).toBeFalsy();
    expect(outOf(retry)).toEqual(first);
    const reused = 'This requestId was already used for a different line. Send a new requestId to add a new line.';
    for (const changed of [{ content: 'Nội dung khác' }, { links: [] }, { workDate: '2026-12-04' }]) {
      const result = await add({ ...payload, ...changed });
      expect(result.isError, JSON.stringify(changed)).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: reused }]);
    }
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.days.flatMap((d) => d.drafts.map((x) => x.draftId))).toEqual([first.draft!.draftId]);
    expect(page.days.flatMap((d) => d.entries)).toEqual([]);
  });

  test('tạo bản nháp tính vào hạn mức 30 lượt ghi mỗi phút', async () => {
    const { api, add } = await writer({ punchedIn: false });
    for (let i = 1; i <= 30; i++) expect(outOf(await add({ requestId: `req-${i}` })).result, `lượt ${i}`).toBe('draft');
    const limited = await add({ requestId: 'req-31' });
    expect(limited.isError).toBe(true);
    expect(JSON.stringify(limited.content)).toMatch(/Too many write calls.*Stop/);
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.days.find((d) => d.date === '2026-12-07')!.drafts).toHaveLength(30);
  });

  test('mỗi luật ghi từ chối bản nháp với lời báo của site và không lưu gì', async () => {
    const { t, api, add } = await writer({ punchedIn: false });
    const cases: [Record<string, unknown>, string][] = [
      [{ workDate: '2026-12-08' }, 'You cannot log work for a future day.'],
      [{ workDate: '2026-12-06' }, 'This is not a working day for you.'],
      [{ category: 'Old' }, 'Choose a category from the list.'],
      [{ content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ content: 'x'.repeat(501) }, 'Content must be 1 to 500 characters.'],
      [{ links: ['ftp://files.example.com/a'] }, 'Links must start with http:// or https://.'],
    ];
    for (const [i, [args, message]] of cases.entries()) {
      const result = await add({ requestId: `req-${i}`, ...args });
      expect(result.isError, message).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: message }]);
    }
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const closed = await add({ requestId: 'req-closed', workDate: '2026-12-04' });
    expect(closed.content).toEqual([{ type: 'text', text: 'This month is closed. Logwork can no longer be changed.' }]);
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.days.flatMap((d) => d.drafts)).toEqual([]);
  });

  test('tool đọc trả bản nháp của chủ, đánh dấu draft; ngày chỉ có bản nháp vẫn empty', async () => {
    const { client, add } = await writer({ punchedIn: false });
    const { draft } = outOf(await add({ workDate: '2026-12-04', content: 'Việc tối thứ 6' }));

    const list = await client.callTool({ name: 'list_logwork_days', arguments: { month: '2026-12' } });
    const days = (list.structuredContent as { days: { date: string; empty: boolean; entries: unknown[]; drafts: unknown[] }[] }).days;
    const dec4 = days.find((d) => d.date === '2026-12-04')!;
    expect(dec4.empty).toBe(true);
    expect(dec4.entries).toEqual([]);
    expect(dec4.drafts).toEqual([
      { draft: true, draftId: draft!.draftId, createdAt: '2026-12-07T02:00:00.000Z', category: 'Dev', content: 'Việc tối thứ 6', links: [] },
    ]);
    expect(days.find((d) => d.date === '2026-12-07')!.drafts).toEqual([]);

    const context = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { drafts: unknown[] }).drafts).toEqual([
      { draft: true, draftId: draft!.draftId, workDate: '2026-12-04', createdAt: '2026-12-07T02:00:00.000Z', category: 'Dev', content: 'Việc tối thứ 6', links: [] },
    ]);
    const description = (await client.listTools()).tools.find((x) => x.name === 'add_logwork_entry')!.description!;
    expect(description).toMatch(/recorded/);
    expect(description).toMatch(/draft/);
  });

  test('Head, Admin xem logwork của người đó không thấy bản nháp, kể cả ngày không có bản nháp', async () => {
    const { api, add } = await writer({ punchedIn: false });
    await add({});
    for (const viewer of ['tnm010@tenomad.test', 'tnm020@tenomad.test']) {
      const res = await api('GET', '/api/logwork/2026-12?person=TNM001', viewer);
      expect(res.status, viewer).toBe(200);
      const page = (await res.json()) as MonthPage;
      expect(page.days.length, viewer).toBeGreaterThan(1);
      for (const d of page.days) expect(d.drafts, `${viewer} ${d.date}`).toEqual([]);
    }
  });

  test('Head dùng token của mình theo cùng luật: chưa In là draft, In rồi là recorded', async () => {
    const { t, punch, add } = await writer({ punchedIn: false, upn: 'tnm010@tenomad.test' });
    expect(outOf(await add({ requestId: 'req-a' })).result).toBe('draft');
    t.clock.set(vn('2026-12-07', '09:01'));
    await punch('tnm010@tenomad.test', 'CHECK_IN', 'Sáng');
    expect(outOf(await add({ requestId: 'req-b' })).result).toBe('recorded');
  });
});

/** Lượt `/api/actions` của trang Logwork. */
type ActionOut = { kind: string; text?: string };
const noLogwork = (t: { repos: { requests: { create: (r: never) => Promise<{ requestId: string }> } } }, workDate: string) =>
  t.repos.requests.create({
    type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate(workDate), shift: null, reason: '', note: null,
    status: 'Chờ duyệt', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
  } as never);

describe('xác nhận bản nháp logwork trên trang Logwork (ADR 0011)', () => {
  /** Chủ chưa In: mọi lượt agent thêm thành bản nháp; `confirm`, `confirmAll` gọi `/api/actions` như trang Logwork. */
  async function drafter() {
    const s = await writer({ punchedIn: false });
    const draftOf = async (args: Record<string, unknown>) => outOf(await s.add(args)).draft!;
    const post = async (body: Record<string, unknown>, upn = MEMBER) => {
      const res = await s.api('POST', '/api/actions', upn, body);
      expect(res.status).toBe(200);
      return (await res.json()) as ActionOut;
    };
    const confirm = (draft: { draftId: string; workDate: string }, upn = MEMBER, personnelId = 'TNM001') =>
      post({ verb: 'confirmDraft', personnelId, workDate: draft.workDate, draftId: draft.draftId }, upn);
    const confirmAll = (workDate: string) => post({ verb: 'confirmDrafts', personnelId: 'TNM001', workDate });
    const page = async () =>
      (await (await s.api('GET', '/api/logwork/2026-12', MEMBER)).json()) as {
        days: { date: string; entries: { lineId: string; addedAt: string; content: string }[]; drafts: { draftId: string; content: string }[] }[];
      };
    const dayOf = async (date: string) => (await page()).days.find((d) => d.date === date)!;
    return { ...s, draftOf, post, confirm, confirmAll, page, dayOf };
  }

  test('xác nhận một bản nháp: thành dòng của ngày đó, giờ nhập là lúc xác nhận; bản nháp biến mất; phát tín hiệu realtime', async () => {
    const { t, deps, draftOf, confirm, dayOf, token } = await drafter();
    const draft = await draftOf({ links: ['https://github.com/x/y/pull/1'] });
    t.clock.set(vn('2026-12-07', '10:15'));
    const signals: string[] = [];
    deps.events.connect('TNM001', [todayTopic('TNM001')], { send: (s) => signals.push(s), close: () => undefined });

    const result = await confirm(draft);

    expect(result.kind).not.toBe('message');
    const today = await dayOf('2026-12-07');
    expect(today.drafts).toEqual([]);
    expect(today.entries).toEqual([
      expect.objectContaining({ addedAt: '2026-12-07T03:15:00.000Z', category: 'Dev', content: 'Sửa lỗi đăng nhập', links: ['https://github.com/x/y/pull/1'] }),
    ]);
    expect(signals).toContain('today');
    const [line] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(await t.repos.logworkEntries.originOf(line!)).toEqual({ source: 'mcp', tokenId: token.id, requestId: 'req-1' });
  });

  test('xác nhận bản nháp của ngày trước: dòng ghi bù của ngày đó; ngày thiếu logwork đang mở của ngày đó thành Has logwork', async () => {
    const { t, draftOf, confirm, dayOf } = await drafter();
    const missing = await noLogwork(t, '2026-12-04');
    const draft = await draftOf({ workDate: '2026-12-04', content: 'Việc tối thứ 6' });
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Chờ duyệt');
    t.clock.set(vn('2026-12-07', '10:00'));

    expect((await confirm(draft)).kind).not.toBe('message');

    expect((await dayOf('2026-12-04')).entries).toEqual([
      expect.objectContaining({ addedAt: '2026-12-07T03:00:00.000Z', content: 'Việc tối thứ 6' }),
    ]);
    expect((await dayOf('2026-12-04')).drafts).toEqual([]);
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Đã có logwork');
  });

  test('xác nhận cả ngày: mọi dòng cùng giờ xác nhận, theo thứ tự tạo bản nháp; bản nháp ngày khác giữ nguyên', async () => {
    const { t, draftOf, confirmAll, dayOf } = await drafter();
    for (const [i, content] of ['Việc một', 'Việc hai', 'Việc ba'].entries()) {
      t.clock.set(vn('2026-12-07', `09:0${i}`));
      await draftOf({ requestId: `req-${i}`, content });
    }
    const other = await draftOf({ requestId: 'req-old', workDate: '2026-12-04' });
    t.clock.set(vn('2026-12-07', '11:00'));

    expect((await confirmAll('2026-12-07')).kind).not.toBe('message');

    const today = await dayOf('2026-12-07');
    expect(today.drafts).toEqual([]);
    expect(today.entries.map((e) => [e.content, e.addedAt])).toEqual([
      ['Việc một', '2026-12-07T04:00:00.000Z'],
      ['Việc hai', '2026-12-07T04:00:00.000Z'],
      ['Việc ba', '2026-12-07T04:00:00.000Z'],
    ]);
    expect((await dayOf('2026-12-04')).drafts.map((d) => d.draftId)).toEqual([other.draftId]);
  });

  test('xác nhận cả ngày không có bản nháp: không xác nhận gì, không báo lỗi', async () => {
    const { confirmAll, dayOf } = await drafter();
    expect((await confirmAll('2026-12-07')).kind).not.toBe('message');
    expect(await dayOf('2026-12-07')).toMatchObject({ entries: [], drafts: [] });
  });

  test('xác nhận cả ngày khi một bản nháp có hạng mục đã ngừng dùng: không xác nhận bản nào, lời báo nêu bản nháp đó', async () => {
    const { t, draftOf, confirmAll, dayOf } = await drafter();
    const ops = (await t.repos.logworkCategories.add('Ops'))!;
    await draftOf({ requestId: 'req-a', content: 'Việc hợp lệ' });
    await draftOf({ requestId: 'req-b', category: 'Ops', content: 'Trực server' });
    await t.repos.logworkCategories.update(ops.id, { active: false });

    const result = await confirmAll('2026-12-07');

    expect(result.kind).toBe('message');
    expect(result.text).toMatch(/No drafts were confirmed/);
    expect(result.text).toContain('Ops — "Trực server": Choose a category from the list.');
    expect(result.text).not.toContain('Việc hợp lệ');
    const today = await dayOf('2026-12-07');
    expect(today.entries).toEqual([]);
    expect(today.drafts.map((d) => d.content)).toEqual(['Việc hợp lệ', 'Trực server']);
  });

  test('tháng đã chốt hay hạng mục đã ngừng dùng: từ chối với lời báo của site, bản nháp còn nguyên', async () => {
    const { t, draftOf, confirm, dayOf } = await drafter();
    const draft = await draftOf({});
    const dev = (await t.repos.logworkCategories.list()).find((c) => c.name === 'Dev')!;
    await t.repos.logworkCategories.update(dev.id, { active: false });
    expect(await confirm(draft)).toEqual({ kind: 'message', text: 'Choose a category from the list.' });
    await t.repos.logworkCategories.update(dev.id, { active: true });

    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    expect(await confirm(draft)).toEqual({ kind: 'message', text: 'This month is closed. Logwork can no longer be changed.' });
    t.clock.set(vn('2026-12-07', '10:00'));
    const today = await dayOf('2026-12-07');
    expect(today.entries).toEqual([]);
    expect(today.drafts.map((d) => d.draftId)).toEqual([draft.draftId]);
  });

  test('người khác (Head, Admin, CEO) không xác nhận được bản nháp của chủ, kể cả có đúng id', async () => {
    const { draftOf, confirm, dayOf } = await drafter();
    const draft = await draftOf({});
    const others: [string, string][] = [['tnm010@tenomad.test', 'TNM010'], ['tnm020@tenomad.test', 'TNM020'], ['tnm030@tenomad.test', 'TNM030']];
    for (const [upn, own] of others) {
      expect(await confirm(draft, upn), upn).toEqual({ kind: 'message', text: 'This card does not belong to you.' });
      expect(await confirm(draft, upn, own), upn).toEqual({ kind: 'message', text: 'This draft no longer exists.' });
    }
    const today = await dayOf('2026-12-07');
    expect(today.entries).toEqual([]);
    expect(today.drafts.map((d) => d.draftId)).toEqual([draft.draftId]);
  });

  test('agent gọi lại requestId của bản nháp đã xác nhận: nhận dòng đã xác nhận, không thêm bản nháp', async () => {
    const { t, add, draftOf, confirm, dayOf } = await drafter();
    const draft = await draftOf({ requestId: 'req-x' });
    t.clock.set(vn('2026-12-07', '10:00'));
    await confirm(draft);

    const replay = outOf(await add({ requestId: 'req-x' }));

    const today = await dayOf('2026-12-07');
    expect(replay.result).toBe('recorded');
    expect(replay.line).toMatchObject({ lineId: today.entries[0]!.lineId, addedAt: '2026-12-07T03:00:00.000Z' });
    expect(today.entries).toHaveLength(1);
    expect(today.drafts).toEqual([]);
  });
});

type DayPage = { days: { date: string; entries: { lineId: string; addedAt: string; category: string; content: string; links: string[] }[] }[] };

describe('update_logwork_entry', () => {
  test('sửa được dòng gõ tay trên site và dòng thêm qua MCP; giờ thêm giữ nguyên, GET /api/logwork/:month thấy nội dung mới', async () => {
    const { t, api, update, added } = await writer();
    const site = await api('POST', '/api/actions', MEMBER, {
      verb: 'addLogwork', personnelId: 'TNM001', workDate: '2026-12-07', category: 'Dev', content: 'Gõ tay trên site',
    });
    expect(site.status).toBe(200);
    const [typed] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    const viaMcp = await added();
    t.clock.set(vn('2026-12-07', '10:00'));

    const first = await update({ lineId: typed!.lineId, content: 'Sửa dòng gõ tay', links: ['https://github.com/x/y/pull/2'] });
    expect(first.isError).toBeFalsy();
    expect((first.structuredContent as { line: unknown }).line).toEqual({
      lineId: typed!.lineId,
      workDate: '2026-12-07',
      addedAt: '2026-12-07T02:00:00.000Z',
      category: 'Dev',
      content: 'Sửa dòng gõ tay',
      links: ['https://github.com/x/y/pull/2'],
    });
    const second = await update({ lineId: viaMcp, content: '  Sửa dòng MCP  ' });
    expect(second.isError).toBeFalsy();
    expect((second.structuredContent as { lines: { lineId: string; content: string }[] }).lines.map((l) => [l.lineId, l.content])).toEqual([
      [typed!.lineId, 'Sửa dòng gõ tay'],
      [viaMcp, 'Sửa dòng MCP'],
    ]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as DayPage;
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries.map((e) => [e.lineId, e.addedAt, e.content])).toEqual([
      [typed!.lineId, '2026-12-07T02:00:00.000Z', 'Sửa dòng gõ tay'],
      [viaMcp, '2026-12-07T02:00:00.000Z', 'Sửa dòng MCP'],
    ]);
  });

  test('giữ được hạng mục Admin đã ngừng dùng khi đó là hạng mục hiện tại của dòng; đổi sang hạng mục ngừng dùng khác thì isError', async () => {
    const { t, update, added } = await writer();
    const retired = (await t.repos.logworkCategories.add('Retired'))!;
    await t.repos.logworkCategories.update(retired.id, { active: false });
    const old = await t.repos.logworkEntries.add({
      personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), addedAt: NOW, category: 'Old', content: 'Dòng hạng mục cũ', links: [],
    });
    const dev = await added();

    const kept = await update({ lineId: old.lineId, category: 'Old', content: 'Vẫn hạng mục cũ' });
    expect(kept.isError).toBeFalsy();
    expect((kept.structuredContent as { line: { category: string } }).line.category).toBe('Old');

    for (const [lineId, category] of [[old.lineId, 'Retired'], [dev, 'Old']]) {
      const result = await update({ lineId, category, content: 'Đổi hạng mục' });
      expect(result.isError, category).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: 'Choose a category from the list.' }]);
    }
    const lines = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(lines.map((l) => [l.category, l.content])).toEqual([['Old', 'Vẫn hạng mục cũ'], ['Dev', 'Sửa lỗi đăng nhập']]);
  });

  test('nội dung đúng 500 ký tự được nhận', async () => {
    const { update, added } = await writer();
    const lineId = await added();
    const result = await update({ lineId, content: 'x'.repeat(500) });
    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { line: { content: string } }).line.content).toBe('x'.repeat(500));
  });

  test('mỗi luật ghi trả isError với lời báo của site và không đổi dòng', async () => {
    const { t, update, added } = await writer();
    const lineId = await added();
    const cases: [Record<string, unknown>, string][] = [
      [{ content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ content: 'x'.repeat(501) }, 'Content must be 1 to 500 characters.'],
      [{ links: ['https://ok.example.com', 'javascript:alert(1)'] }, 'Links must start with http:// or https://.'],
      [{ workDate: '2026-12-08' }, 'You cannot log work for a future day.'],
      [{ workDate: '07/12/2026' }, 'workDate must be a date in YYYY-MM-DD format, e.g. 2026-12-07.'],
    ];
    for (const [args, message] of cases) {
      const result = await update({ lineId, ...args });
      expect(result.isError, message).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: message }]);
    }
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const closed = await update({ lineId });
    expect(closed.content).toEqual([{ type: 'text', text: 'This month is closed. Logwork can no longer be changed.' }]);

    const lines = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(lines.map((l) => [l.lineId, l.content, l.links])).toEqual([[lineId, 'Sửa lỗi đăng nhập', []]]);
  });
});

describe('sửa, xóa dòng của người khác', () => {
  test('lineId đoán được và đúng workDate vẫn trả isError, dòng của người khác không đổi', async () => {
    const { t, update, remove } = await writer();
    const theirs = await t.repos.logworkEntries.add({
      personnelId: 'TNM002', workDate: parseLocalDate('2026-12-07'), addedAt: NOW, category: 'Dev', content: 'Dòng của người khác', links: [],
    });
    for (const result of [await update({ lineId: theirs.lineId }), await remove({ lineId: theirs.lineId })]) {
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: 'This logwork line no longer exists.' }]);
    }
    const lines = await t.repos.logworkEntries.listDay('TNM002', parseLocalDate('2026-12-07'));
    expect(lines.map((l) => [l.lineId, l.content])).toEqual([[theirs.lineId, 'Dòng của người khác']]);
  });
});

describe('giới hạn lượt ghi và log của sửa, xóa', () => {
  test('sửa, xóa tính chung hạn mức 30 lượt ghi mỗi phút với thêm dòng', async () => {
    const { t, add, update, remove } = await writer();
    for (let i = 1; i <= 10; i++) {
      const lineId = ((await add({ requestId: `req-${i}` })).structuredContent as { line: { lineId: string } }).line.lineId;
      expect((await update({ lineId })).isError, `sửa ${i}`).toBeFalsy();
      if (i <= 5) expect((await remove({ lineId })).isError, `xóa ${i}`).toBeFalsy();
    }
    // 10 thêm + 10 sửa + 5 xóa = 25 lượt; thêm 5 lượt sửa cho đủ 30.
    const [first] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    for (let i = 1; i <= 5; i++) expect((await update({ lineId: first!.lineId })).isError, `sửa thêm ${i}`).toBeFalsy();
    for (const limited of [await update({ lineId: first!.lineId, content: 'Quá hạn mức' }), await remove({ lineId: first!.lineId })]) {
      expect(limited.isError).toBe(true);
      expect(JSON.stringify(limited.content)).toMatch(/Too many write calls.*Stop/);
    }
    const lines = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(lines).toHaveLength(5);
    expect(lines[0]!.content).toBe('Đã sửa nội dung');
  });

  test('mỗi lượt sửa, xóa thành công ghi đúng một dòng log; lượt bị từ chối thì không', async () => {
    const { t, update, remove, added, token } = await writer();
    const lineId = await added();
    const before = t.logger.lines.length;
    await update({ lineId, content: '' });
    await remove({ lineId: 'khong-co' });
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([]);
    await update({ lineId });
    await remove({ lineId });
    const log = (verb: string) =>
      `INFO Ghi logwork qua MCP ${JSON.stringify({ personnelId: 'TNM001', lineId, verb, tokenId: token.id })}`;
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([log('editLogwork'), log('deleteLogwork')]);
  });
});

describe('delete_logwork_entry', () => {
  test('xóa dòng cuối của ngày trả danh sách rỗng và mở lại ngày thiếu logwork như trên site; xóa lại dòng đã xóa thì isError', async () => {
    const { t, api, remove, added } = await writer();
    const missing = await t.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), shift: null, reason: '', note: null,
      status: 'Chờ duyệt', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    const lineId = await added();
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Đã có logwork');

    const result = await remove({ lineId });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ deleted: true, lines: [] });
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('Chờ duyệt');
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as DayPage;
    expect(page.days.flatMap((d) => d.entries)).toEqual([]);

    const again = await remove({ lineId });
    expect(again.isError).toBe(true);
    expect(again.content).toEqual([{ type: 'text', text: 'This logwork line no longer exists.' }]);
  });

  test('xóa được dòng gõ tay trên site; trả các dòng còn lại của ngày', async () => {
    const { t, api, remove, added } = await writer();
    await api('POST', '/api/actions', MEMBER, {
      verb: 'addLogwork', personnelId: 'TNM001', workDate: '2026-12-07', category: 'Dev', content: 'Gõ tay trên site',
    });
    const [typed] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    const viaMcp = await added();

    const result = await remove({ lineId: typed!.lineId });
    expect(result.isError).toBeFalsy();
    const out = result.structuredContent as { deleted: boolean; lines: { lineId: string }[] };
    expect(out.deleted).toBe(true);
    expect(out.lines.map((l) => l.lineId)).toEqual([viaMcp]);
  });

  test('tháng đã chốt hoặc workDate sai định dạng: isError với lời báo của site, dòng còn nguyên', async () => {
    const { t, remove, added } = await writer();
    const lineId = await added();
    const bad = await remove({ lineId, workDate: '07/12/2026' });
    expect(bad.content).toEqual([{ type: 'text', text: 'workDate must be a date in YYYY-MM-DD format, e.g. 2026-12-07.' }]);
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const closed = await remove({ lineId });
    expect(closed.isError).toBe(true);
    expect(closed.content).toEqual([{ type: 'text', text: 'This month is closed. Logwork can no longer be changed.' }]);
    expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'))).toHaveLength(1);
  });
});

test('log không bao giờ chứa token hay hash của token', async () => {
  const { t, api, rawMcp, connect, createToken } = await setup();
  const { secret, token } = await createToken(MEMBER);
  const { client } = await connect(secret);
  await client.callTool({ name: 'list_logwork_days', arguments: {} });
  await rawMcp({ Authorization: `Bearer ${secret}x` });
  await api('DELETE', `/api/personal-tokens/${token.id}`, MEMBER);
  await rawMcp({ Authorization: `Bearer ${secret}` });
  const hash = createHash('sha256').update(secret).digest('hex');
  const logs = t.logger.lines.join('\n');
  expect(logs).not.toContain(secret);
  expect(logs).not.toContain(hash);
});
