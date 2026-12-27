import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { vn } from '../bot/testing/fixtures.js';
import type { LogworkProject } from '../shared/model/logwork.js';
import { todayTopic } from '../shared/ports/events.js';
import { parseLocalDate } from '../shared/time.js';
import { TEST_ORIGIN } from '../site/testing.js';
import { setupMcpServer } from './testing.js';

const NOW = vn('2026-12-07', '09:00');
const MEMBER = 'tnm001@tenomad.test';
const DAY_MS = 86_400_000;
const NO_CODE = (code: string) =>
  `No project has the code "${code}". Send the code of an active project, exactly as listed by get_logwork_context.`;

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

  test('chủ token không còn Active: 401, không tool nào chạy, không ghi lần dùng', async () => {
    const { t, rawMcp, createToken, tokens } = await setup();
    const { secret, token } = await createToken(MEMBER);
    t.repos.employees.update(t.employee('TNM001').id, { active: false });
    expect((await rawMcp(bearer(secret), 'tools/call')).status).toBe(401);
    expect((await tokens.listOwn('TNM001')).find((x) => x.id === token.id)?.lastUsedAt).toBeNull();
  });

  test('import:hr thôi bắt chủ token logwork: token vẫn dùng được (ADR 0013); cho nghỉ: request ngay sau đó trả 401, không chờ làm mới cache', async () => {
    const { t, rawMcp, createToken } = await setup({ cachedEmployees: true });
    const { secret } = await createToken(MEMBER);
    const id = t.employee('TNM001').id;
    t.repos.employees.update(id, { logworkRequired: false });
    expect((await rawMcp(bearer(secret))).status).toBe(200);
    t.repos.employees.update(id, { active: false });
    expect((await rawMcp(bearer(secret))).status).toBe(401);
    t.repos.employees.update(id, { active: true });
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
        delete_logwork_entry: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      });
      expect(Object.fromEntries(tools.filter((x) => x._meta !== undefined).map((x) => [x.name, x._meta])), version).toEqual({
        delete_logwork_entry: { 'anthropic/requiresUserInteraction': true },
      });
    }
  });

  test('schema, mô tả tool và rules chỉ nói project, không còn category (#301)', async () => {
    const { connect, createToken } = await setup();
    const { client } = await connect((await createToken(MEMBER)).secret);
    const { tools } = await client.listTools();
    expect(JSON.stringify(tools)).not.toMatch(/categor/i);
    for (const name of ['add_logwork_entry', 'update_logwork_entry']) {
      expect(tools.find((x) => x.name === name)!.inputSchema.required, name).toContain('project');
    }
    const context = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { rules: string }).rules).toContain('a project from the active list');
    expect(JSON.stringify(context)).not.toMatch(/categor/i);
  });
});

describe('get_logwork_context', () => {
  test('trả chủ token, hôm nay theo giờ VN, dự án đang dùng có mã kèm mô tả theo thứ tự Admin (bỏ dự án chưa có mã) và giờ chốt tháng này, tháng trước', async () => {
    const { t, connect, createToken } = await setup();
    const projects = t.repos.logworkProjects;
    const dev = (await projects.add('Dev', { code: 'DEV', description: 'Viết và sửa code' })) as LogworkProject;
    const old = (await projects.add('Old')) as LogworkProject;
    const meeting = (await projects.add('Meeting', { code: 'MTG' })) as LogworkProject;
    const uncoded = (await projects.add('Chưa có mã')) as LogworkProject;
    await projects.update(old.id, { active: false });
    await projects.reorder([meeting.id, uncoded.id, old.id, dev.id]);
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
      projects: [
        { code: 'MTG', name: 'Meeting', description: null, hasChat: false },
        { code: 'DEV', name: 'Dev', description: 'Viết và sửa code', hasChat: false },
      ],
      months: [
        { month: '2026-12', closesAt: '2027-01-01T03:30:00.000Z', closed: false },
        { month: '2026-11', closesAt: '2026-12-01T03:30:00.000Z', closed: true },
      ],
      drafts: [],
      rules: expect.any(String) as string,
    });
  });
});

describe('get_logwork_context của người có LogworkRequired mà không chấm công', () => {
  test('required false: không chấm công thì không phải logwork', async () => {
    const { t, connect, createToken } = await setup();
    const member = (await t.repos.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    t.repos.employees.update(member.id, { attendanceRequired: false });
    const { secret } = await createToken(MEMBER);
    const { client } = await connect(secret);

    const result = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect(result.structuredContent).toMatchObject({ required: false });
  });
});

describe('list_logwork_days', () => {
  type Line = { lineId: string; addedAt: string; project: string; content: string; links: string[]; detail?: string | null };
  type Listed = { mode: string; from?: string; to?: string; logworkDay?: boolean; days?: { date: string; lines: Line[] }[]; emptyDays?: string[]; lines?: (Line & { workDate: string })[] };
  const line = (o: { personnelId?: string; date: string; time: string; content: string; detail?: string | null }) => ({
    personnelId: o.personnelId ?? 'TNM001',
    workDate: parseLocalDate(o.date),
    addedAt: vn(o.date, o.time),
    project: 'Dev',
    content: o.content,
    links: [],
    detail: o.detail ?? null,
  });
  const listing = async () => {
    const s = await setup();
    const { client } = await s.connect((await s.createToken(MEMBER)).secret, '2026-07-28');
    const list = async (args: Record<string, unknown>) => client.callTool({ name: 'list_logwork_days', arguments: args });
    const out = async (args: Record<string, unknown>) => {
      const r = await list(args);
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      return r.structuredContent as Listed;
    };
    return { ...s, client, list, out };
  };

  test('không truyền gì: daily của hôm nay theo giờ VN, chỉ dòng của chủ token, không kèm detail, không projects hay drafts', async () => {
    const { t, out } = await listing();
    const today = await t.repos.logworkEntries.add(line({ date: '2026-12-07', time: '08:30', content: 'Họp sáng', detail: 'Chi tiết dài' }));
    await t.repos.logworkEntries.add(line({ date: '2026-12-03', time: '17:00', content: 'Việc ngày khác' }));
    await t.repos.logworkEntries.add(line({ personnelId: 'TNM002', date: '2026-12-07', time: '08:40', content: 'Dòng của người khác' }));

    expect(await out({})).toEqual({
      mode: 'daily',
      from: '2026-12-07',
      to: '2026-12-07',
      logworkDay: true,
      days: [{ date: '2026-12-07', lines: [{ lineId: today.lineId, addedAt: '2026-12-07T01:30:00.000Z', project: 'Dev', content: 'Họp sáng', links: [] }] }],
      emptyDays: [],
    });
  });

  test('daily một ngày đã qua: includeDetail trả detail; ngày không dòng vào emptyDays', async () => {
    const { t, out } = await listing();
    await t.repos.logworkEntries.add(line({ date: '2026-12-03', time: '17:00', content: 'Sửa lỗi', detail: 'Cách làm' }));
    await t.repos.logworkEntries.add(line({ date: '2026-12-03', time: '17:30', content: 'Review' }));

    const detailed = await out({ mode: 'daily', date: '2026-12-03', includeDetail: true });
    expect(detailed.days![0]!.lines.map((l) => [l.content, l.detail])).toEqual([['Sửa lỗi', 'Cách làm'], ['Review', null]]);
    const plain = await out({ mode: 'daily', date: '2026-12-03' });
    for (const l of plain.days![0]!.lines) expect(l).not.toHaveProperty('detail');
    expect(await out({ mode: 'daily', date: '2026-12-02' })).toEqual({ mode: 'daily', from: '2026-12-02', to: '2026-12-02', logworkDay: true, days: [], emptyDays: ['2026-12-02'] });
  });

  test('daily ngày cuối tuần hay ngày lễ: logworkDay false; nghỉ phép cả ngày không dòng: không thuộc days lẫn emptyDays', async () => {
    const { t, out } = await listing();
    await t.repos.holidays.addDates([parseLocalDate('2026-12-02')], 'Lễ thử');
    t.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-04'), type: 'P', half: 'FULL_DAY' }]);

    for (const date of ['2026-12-05', '2026-12-02']) {
      expect(await out({ mode: 'daily', date }), date).toEqual({ mode: 'daily', from: date, to: date, logworkDay: false, days: [], emptyDays: [] });
    }
    expect(await out({ mode: 'daily', date: '2026-12-04' })).toMatchObject({ logworkDay: true, days: [], emptyDays: [] });
  });

  test('date sai định dạng hay sau hôm nay trả isError', async () => {
    const { list } = await listing();
    const bad = await list({ date: '07/12/2026' });
    expect(bad.isError).toBe(true);
    expect(bad.content).toEqual([{ type: 'text', text: 'date must be a date in YYYY-MM-DD format, e.g. 2026-12-07.' }]);
    const future = await list({ mode: 'monthly', date: '2026-12-08' });
    expect(future.isError).toBe(true);
    expect(future.content).toEqual([{ type: 'text', text: 'date must not be after today, 2026-12-07 in Asia/Ho_Chi_Minh.' }]);
  });

  test('monthly: các ngày của tháng tới hôm nay, ngày có dòng mới nhất trước, emptyDays bỏ ngày nghỉ phép cả ngày', async () => {
    const { t, out } = await listing();
    t.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-04'), type: 'P', half: 'FULL_DAY' }]);
    await t.repos.logworkEntries.add(line({ date: '2026-12-03', time: '17:00', content: 'Ngày 3' }));
    await t.repos.logworkEntries.add(line({ date: '2026-12-07', time: '08:30', content: 'Hôm nay' }));

    const month = await out({ mode: 'monthly' });
    expect(month).toMatchObject({ mode: 'monthly', from: '2026-12-01', to: '2026-12-07', emptyDays: ['2026-12-02', '2026-12-01'] });
    expect(month.days!.map((d) => [d.date, d.lines.map((l) => l.content)])).toEqual([['2026-12-07', ['Hôm nay']], ['2026-12-03', ['Ngày 3']]]);
    expect(month).not.toHaveProperty('logworkDay');
    for (const l of month.days!.flatMap((d) => d.lines)) expect(l).not.toHaveProperty('detail');
    const detailed = await out({ mode: 'monthly', includeDetail: true });
    expect(detailed.days!.flatMap((d) => d.lines).map((l) => l.detail)).toEqual([null, null]);
    const week = await out({ mode: 'weekly', includeDetail: true });
    // Tuần của thứ 2 07/12 chỉ có hôm nay.
    expect(week.days!.flatMap((d) => d.lines).map((l) => l.detail)).toEqual([null]);
  });

  test('top5: 5 dòng mới nhất theo giờ nhập, có thể khác tháng, mỗi dòng kèm workDate; bỏ qua date; không có dòng của người khác', async () => {
    const { t, out } = await listing();
    t.clock.set(vn('2027-01-05', '09:00'));
    const add = (date: string, time: string, content: string, detail?: string) => t.repos.logworkEntries.add(line({ date, time, content, detail }));
    await add('2026-12-29', '17:00', 'Cũ nhất');
    await add('2026-12-30', '17:00', 'A');
    await add('2026-12-30', '17:30', 'B');
    await add('2027-01-04', '17:00', 'C', 'Chi tiết C');
    await add('2027-01-04', '17:30', 'D');
    // Dòng ghi bù: ngày cũ nhưng giờ nhập mới nhất.
    await t.repos.logworkEntries.add({ ...line({ date: '2026-12-31', time: '17:00', content: 'Ghi bù' }), addedAt: vn('2027-01-05', '08:00') });
    await t.repos.logworkEntries.add(line({ personnelId: 'TNM002', date: '2027-01-05', time: '08:30', content: 'Người khác' }));

    const top = await out({ mode: 'top5' });
    expect(top).toEqual({ mode: 'top5', lines: expect.any(Array) as unknown[] });
    expect(top.lines!.map((l) => [l.workDate, l.content])).toEqual([
      ['2026-12-31', 'Ghi bù'],
      ['2027-01-04', 'D'],
      ['2027-01-04', 'C'],
      ['2026-12-30', 'B'],
      ['2026-12-30', 'A'],
    ]);
    for (const l of top.lines!) expect(l).not.toHaveProperty('detail');
    expect((await out({ mode: 'top5', includeDetail: true })).lines!.find((l) => l.content === 'C')!.detail).toBe('Chi tiết C');
    expect(await out({ mode: 'top5', date: '2099-01-01' })).toEqual(top);
  });

  test('top5 khi chưa có dòng nào: lines rỗng', async () => {
    const { out } = await listing();
    expect(await out({ mode: 'top5' })).toEqual({ mode: 'top5', lines: [] });
  });

  test('weekly: thứ 2 tới chủ nhật của tuần chứa date, vắt qua hai tháng; tuần hiện tại dừng ở hôm nay', async () => {
    const { t, out } = await listing();
    t.clock.set(vn('2027-01-05', '09:00'));
    await t.repos.logworkEntries.add(line({ date: '2026-12-30', time: '17:00', content: 'Cuối năm' }));
    await t.repos.logworkEntries.add(line({ date: '2027-01-04', time: '17:00', content: 'Đầu năm' }));

    const spanning = await out({ mode: 'weekly', date: '2026-12-31' });
    expect(spanning).toMatchObject({ mode: 'weekly', from: '2026-12-28', to: '2027-01-03' });
    expect(spanning.days!.map((d) => [d.date, d.lines.map((l) => l.content)])).toEqual([['2026-12-30', ['Cuối năm']]]);
    expect(spanning.emptyDays).toEqual(expect.arrayContaining(['2026-12-31', '2026-12-29', '2026-12-28']));
    expect(spanning.emptyDays).not.toContain('2026-12-30');

    const current = await out({ mode: 'weekly' });
    expect(current).toMatchObject({ from: '2027-01-04', to: '2027-01-05', emptyDays: ['2027-01-05'] });
    expect(current.days!.map((d) => d.date)).toEqual(['2027-01-04']);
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
 * Dựng server có một dự án đang dùng `Dev` (mã `DEV`) và một dự án ngừng dùng `Old` (mã `OLD`), rồi nối client MCP của `upn` (mặc định
 * TNM001). Mặc định người đó đã bấm In sáng lúc NOW nên đang trong ca và dòng agent thêm vào logwork; `punchedIn: false`
 * thì không có mốc nào.
 */
async function writer(o: { enabled?: boolean; punchedIn?: boolean; upn?: string } = {}) {
  const s = await setup(o);
  const upn = o.upn ?? MEMBER;
  await s.t.repos.logworkProjects.add('Dev', { code: 'DEV' });
  const old = (await s.t.repos.logworkProjects.add('Old', { code: 'OLD' })) as LogworkProject;
  await s.t.repos.logworkProjects.update(old.id, { active: false });
  if (o.punchedIn !== false) await s.punch(upn, 'CHECK_IN', 'MORNING');
  const created = await s.createToken(upn);
  const { client } = await s.connect(created.secret);
  const add = (args: Record<string, unknown>) =>
    client.callTool({
      name: 'add_logwork_entry',
      arguments: { workDate: '2026-12-07', project: 'DEV', content: 'Sửa lỗi đăng nhập', requestId: 'req-1', ...args },
    });
  const update = (args: Record<string, unknown>) =>
    client.callTool({ name: 'update_logwork_entry', arguments: { project: 'DEV', content: 'Đã sửa nội dung', ...args } });
  const remove = (args: Record<string, unknown>) => client.callTool({ name: 'delete_logwork_entry', arguments: args });
  /** Thêm một dòng qua MCP lúc NOW, trả id dòng (người đó đang trong ca). */
  const added = async (requestId = 'req-seed') =>
    ((await add({ requestId })).structuredContent as { line: { lineId: string } }).line.lineId;
  /** Thêm một dòng qua MCP lúc NOW, trả id bản nháp (người đó không đang trong ca). */
  const drafted = async (requestId = 'req-seed', args: Record<string, unknown> = {}) =>
    ((await add({ requestId, ...args })).structuredContent as { draft: { draftId: string } }).draft.draftId;
  return { ...s, client, token: created.token, secret: created.secret, add, update, remove, added, drafted };
}

describe('add_logwork_entry', () => {
  test('dòng thêm qua MCP hiện ở GET /api/logwork/:month, đóng ngày thiếu logwork đang mở thành Has logwork, phát tín hiệu realtime', async () => {
    const { t, deps, api, add } = await writer();
    const missing = await t.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), shift: null, reason: '', note: null,
      status: 'OPEN', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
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
      project: 'Dev',
      content: 'Sửa lỗi đăng nhập',
      links: ['https://github.com/x/y/pull/1'],
      detail: null,
    });
    expect(out.lines.map((l) => l.lineId)).toEqual([out.line.lineId]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as { days: { date: string; entries: { lineId: string; content: string }[] }[] };
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries).toEqual([
      expect.objectContaining({ lineId: out.line.lineId, content: 'Sửa lỗi đăng nhập' }),
    ]);
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('HAS_LOGWORK');
    expect(signals).toContain('today');
  });

  test('dòng thêm trên site có source site, không token; dòng thêm qua MCP có source mcp và id của token', async () => {
    const { t, api, add, token } = await writer();
    const site = await api('POST', '/api/actions', MEMBER, {
      verb: 'addLogwork', personnelId: 'TNM001', workDate: '2026-12-07', project: 'Dev', content: 'Gõ tay trên site',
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
    await t.repos.logworkProjects.add('Meeting', { code: 'MTG' });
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
    for (const changed of [{ content: 'Nội dung khác' }, { project: 'MTG' }, { links: [] }, { workDate: '2026-12-04' }]) {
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

  test('project là mã, không phân biệt hoa thường; dòng ghi tên dự án; gửi tên hay dự án chưa có mã thì isError', async () => {
    const { t, add } = await writer();
    await t.repos.logworkProjects.add('Backend Development', { code: 'BE' });
    await t.repos.logworkProjects.add('Meeting');
    for (const project of ['Backend Development', 'Meeting']) {
      const result = await add({ requestId: `req-${project}`, project });
      expect(result.content, project).toEqual([{ type: 'text', text: NO_CODE(project) }]);
    }
    const result = await add({ requestId: 'req-be', project: 'be' });
    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { line: { project: string } }).line.project).toBe('Backend Development');
    expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'))).toEqual([
      expect.objectContaining({ project: 'Backend Development' }),
    ]);
  });

  test('chỉ gửi trường cũ category (#301): isError, không ghi dòng', async () => {
    const { t, client } = await writer();
    const result = await client.callTool({
      name: 'add_logwork_entry',
      arguments: { workDate: '2026-12-07', category: 'DEV', content: 'Agent cũ', requestId: 'req-old' },
    });
    expect(result.isError).toBe(true);
    expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'))).toEqual([]);
    expect(await t.repos.logworkDrafts.list('TNM001')).toEqual([]);
  });

  test('mỗi luật ghi trả isError với lời báo của site và không ghi gì', async () => {
    const { t, api, add } = await writer();
    const cases: [Record<string, unknown>, string][] = [
      [{ workDate: '2026-12-08' }, 'You cannot log work for a future day.'],
      [{ workDate: '2026-12-06' }, 'This is not a working day for you.'],
      [{ project: 'OLD' }, 'Choose a project from the list.'],
      [{ project: 'Không có' }, NO_CODE('Không có')],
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
    // Thứ 2 04/01/2027 đang trong ca, ghi bù vào tháng 12 đã chốt (10:30 ngày 1/1); token 30 ngày vẫn còn hạn.
    t.clock.set(vn('2027-01-04', '09:00'));
    const jan4 = emptyRecord(t.employee('TNM001'), parseLocalDate('2027-01-04'));
    await t.repos.attendance.mutate(jan4.recordId, () => ({ ...jan4, inMorning: vn('2027-01-04', '08:00') }));
    const closed = await add({ requestId: 'req-closed', workDate: '2026-12-31' });
    expect(closed.content).toEqual([{ type: 'text', text: 'This month is closed. Logwork can no longer be changed.' }]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as { days: { entries: unknown[] }[] };
    expect(page.days.flatMap((d) => d.entries)).toEqual([]);
  });
});

const CONFIRM_ON_SITE = /confirm.*Logwork page.*https:\/\/hr\.example\.com\/logwork\/2026-12/;
type AddOut = {
  result: 'recorded' | 'draft';
  line?: { lineId: string; workDate: string; addedAt: string; content: string };
  lines?: object[];
  draft?: { draftId: string; createdAt: string; project: string; content: string; links: string[] };
  message?: string;
};
const outOf = (r: { structuredContent?: unknown }) => r.structuredContent as AddOut;
type MonthPage = {
  days: { date: string; entries: { lineId: string; addedAt: string; content: string }[] }[];
  drafts: { draftId: string; createdAt: string; project: string; content: string; links: string[] }[];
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
    expect(page.drafts).toEqual([]);
  });

  test('chưa có In: trả draft kèm lời nhắc xác nhận trên trang Logwork; không thêm dòng, ngày thiếu logwork vẫn mở, phát tín hiệu realtime', async () => {
    const { t, deps, api, add, token } = await writer({ punchedIn: false });
    const missing = await t.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), shift: null, reason: '', note: null,
      status: 'OPEN', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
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
      createdAt: '2026-12-07T02:00:00.000Z',
      project: 'Dev',
      content: 'Sửa lỗi đăng nhập',
      links: ['https://github.com/x/y/pull/1'],
      detail: null,
    });
    expect(out.message).toMatch(CONFIRM_ON_SITE);
    expect(JSON.stringify(result.content)).toMatch(CONFIRM_ON_SITE);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    const today = page.days.find((d) => d.date === '2026-12-07')!;
    expect(today.entries).toEqual([]);
    expect(page.drafts).toEqual([expect.objectContaining({ draftId: out.draft!.draftId, content: 'Sửa lỗi đăng nhập' })]);
    expect(page.days).not.toContainEqual(expect.objectContaining({ drafts: expect.anything() as unknown }));
    expect((await t.repos.requests.get(missing.requestId))?.status).toBe('OPEN');
    // Nguồn logwork của ngày thiếu logwork, báo cáo và Sync ClickUp không thấy bản nháp.
    expect(await deps.logwork.getDailyLogwork(t.employee('TNM001'), parseLocalDate('2026-12-07'))).toEqual({ status: 'MISSING', lines: [] });
    expect(signals).toContain('today');
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([
      `INFO Ghi bản nháp logwork qua MCP ${JSON.stringify({ personnelId: 'TNM001', draftId: out.draft!.draftId, verb: 'addLogwork', tokenId: token.id })}`,
    ]);
  });

  test('đã Out sáng, chưa In chiều: draft', async () => {
    const { t, punch, add } = await writer();
    t.clock.set(vn('2026-12-07', '12:00'));
    await punch(MEMBER, 'CHECK_OUT', 'MORNING');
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
    await punch(MEMBER, 'CHECK_IN', 'AFTERNOON');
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
    const old = outOf(await add({ workDate: '2026-12-04', requestId: 'req-old' }));
    expect(old.result).toBe('recorded');
    expect(old.line!.workDate).toBe('2026-12-04');
    t.clock.set(vn('2026-12-07', '13:30'));
    await punch(MEMBER, 'CHECK_IN', 'AFTERNOON');
    t.clock.set(vn('2026-12-07', '17:30'));
    await punch(MEMBER, 'CHECK_OUT', 'AFTERNOON');
    t.clock.set(vn('2026-12-07', '21:00'));
    expect(outOf(await add({ requestId: 'req-today' })).result).toBe('draft');
  });

  test('gọi lại cùng requestId cùng nội dung trả đúng bản nháp cũ, kể cả khác workDate (bản nháp không mang ngày); khác nội dung thì isError; không thêm gì', async () => {
    const { t, api, add } = await writer({ punchedIn: false });
    const payload = { requestId: 'req-retry', links: ['https://github.com/x/y/pull/1'] };
    const first = outOf(await add(payload));
    t.clock.set(vn('2026-12-07', '09:05'));
    const retry = await add(payload);
    expect(retry.isError).toBeFalsy();
    expect(outOf(retry)).toEqual(first);
    expect(outOf(await add({ ...payload, workDate: '2026-12-04' }))).toEqual(first);
    const reused = 'This requestId was already used for a different line. Send a new requestId to add a new line.';
    for (const changed of [{ content: 'Nội dung khác' }, { links: [] }]) {
      const result = await add({ ...payload, ...changed });
      expect(result.isError, JSON.stringify(changed)).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: reused }]);
    }
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts.map((x) => x.draftId)).toEqual([first.draft!.draftId]);
    expect(page.days.flatMap((d) => d.entries)).toEqual([]);
  });

  test('tạo bản nháp tính vào hạn mức 30 lượt ghi mỗi phút', async () => {
    const { api, add } = await writer({ punchedIn: false });
    for (let i = 1; i <= 30; i++) expect(outOf(await add({ requestId: `req-${i}` })).result, `lượt ${i}`).toBe('draft');
    const limited = await add({ requestId: 'req-31' });
    expect(limited.isError).toBe(true);
    expect(JSON.stringify(limited.content)).toMatch(/Too many write calls.*Stop/);
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts).toHaveLength(30);
  });

  test('dự án, nội dung, link phạm luật: từ chối bản nháp với lời báo của site và không lưu gì', async () => {
    const { api, add } = await writer({ punchedIn: false });
    const cases: [Record<string, unknown>, string][] = [
      [{ project: 'Old' }, 'Choose a project from the list.'],
      [{ content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ content: 'x'.repeat(501) }, 'Content must be 1 to 500 characters.'],
      [{ links: ['ftp://files.example.com/a'] }, 'Links must start with http:// or https://.'],
    ];
    for (const [i, [args, message]] of cases.entries()) {
      const result = await add({ requestId: `req-${i}`, ...args });
      expect(result.isError, message).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: message }]);
    }
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts).toEqual([]);
  });

  test('workDate gửi lúc ngoài ca bị bỏ qua: ngày đã qua, tương lai, cuối tuần hay của tháng đã chốt vẫn lưu bản nháp', async () => {
    const { t, api, add } = await writer({ punchedIn: false });
    for (const [i, workDate] of ['2026-12-04', '2026-12-08', '2026-12-06', '2026-11-30'].entries()) {
      const result = await add({ requestId: `req-${i}`, workDate, content: `Việc ${workDate}` });
      expect(outOf(result).result, workDate).toBe('draft');
    }
    // Qua giờ chốt công tháng 12: bản nháp vẫn lưu được.
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    expect(outOf(await add({ requestId: 'req-closed', workDate: '2026-12-31', content: 'Sau chốt tháng' })).result).toBe('draft');
    const page = (await (await api('GET', '/api/logwork/2027-01', MEMBER)).json()) as MonthPage;
    expect(page.drafts.map((d) => d.content)).toEqual([
      'Việc 2026-12-04', 'Việc 2026-12-08', 'Việc 2026-12-06', 'Việc 2026-11-30', 'Sau chốt tháng',
    ]);
  });

  test('get_logwork_context trả bản nháp của chủ thành một danh sách, không theo ngày, đánh dấu draft; list_logwork_days không trả bản nháp, ngày không dòng vẫn vào emptyDays', async () => {
    const { t, client, add } = await writer({ punchedIn: false });
    const { draft } = outOf(await add({ workDate: '2026-12-04', content: 'Việc tối thứ 6' }));
    t.clock.set(vn('2026-12-07', '09:30'));
    const second = outOf(await add({ requestId: 'req-2', content: 'Việc sáng' })).draft!;
    const flagged = [
      { draft: true, draftId: draft!.draftId, createdAt: '2026-12-07T02:00:00.000Z', project: 'Dev', content: 'Việc tối thứ 6', links: [], detail: null },
      { draft: true, draftId: second.draftId, createdAt: '2026-12-07T02:30:00.000Z', project: 'Dev', content: 'Việc sáng', links: [], detail: null },
    ];

    const list = await client.callTool({ name: 'list_logwork_days', arguments: { mode: 'monthly' } });
    expect(list.structuredContent).not.toHaveProperty('drafts');
    expect(list.structuredContent).toMatchObject({ days: [], emptyDays: expect.arrayContaining(['2026-12-07', '2026-12-04']) as string[] });

    const context = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { drafts: unknown[] }).drafts).toEqual(flagged);
    const description = (await client.listTools()).tools.find((x) => x.name === 'add_logwork_entry')!.description!;
    expect(description).toMatch(/recorded/);
    expect(description).toMatch(/draft/);
  });

  test('Head, Admin xem logwork của người đó không thấy bản nháp', async () => {
    const { api, add } = await writer({ punchedIn: false });
    await add({});
    for (const viewer of ['tnm010@tenomad.test', 'tnm020@tenomad.test']) {
      const res = await api('GET', '/api/logwork/2026-12?person=TNM001', viewer);
      expect(res.status, viewer).toBe(200);
      const page = (await res.json()) as MonthPage;
      expect(page.days.length, viewer).toBeGreaterThan(1);
      expect(page.drafts, viewer).toEqual([]);
    }
  });

  test('Head dùng token của mình theo cùng luật: chưa In là draft, In rồi là recorded', async () => {
    const { t, punch, add } = await writer({ punchedIn: false, upn: 'tnm010@tenomad.test' });
    expect(outOf(await add({ requestId: 'req-a' })).result).toBe('draft');
    t.clock.set(vn('2026-12-07', '09:01'));
    await punch('tnm010@tenomad.test', 'CHECK_IN', 'MORNING');
    expect(outOf(await add({ requestId: 'req-b' })).result).toBe('recorded');
  });
});

/** Lượt `/api/actions` của trang Logwork. */
type ActionOut = { kind: string; text?: string };
const noLogwork = (t: { repos: { requests: { create: (r: never) => Promise<{ requestId: string }> } } }, workDate: string) =>
  t.repos.requests.create({
    type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: parseLocalDate(workDate), shift: null, reason: '', note: null,
    status: 'OPEN', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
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
    const confirm = (draft: { draftId: string }, upn = MEMBER, personnelId = 'TNM001') =>
      post({ verb: 'confirmDraft', personnelId, draftId: draft.draftId }, upn);
    const confirmAll = () => post({ verb: 'confirmDrafts', personnelId: 'TNM001' });
    const page = async () => (await (await s.api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    const dayOf = async (date: string) => (await page()).days.find((d) => d.date === date)!;
    const drafts = async () => (await page()).drafts;
    return { ...s, draftOf, post, confirm, confirmAll, page, dayOf, drafts };
  }

  test('xác nhận một bản nháp: thành dòng của hôm nay, giờ nhập là lúc xác nhận; bản nháp biến mất; phát tín hiệu realtime', async () => {
    const { t, deps, draftOf, confirm, dayOf, drafts, token } = await drafter();
    const draft = await draftOf({ links: ['https://github.com/x/y/pull/1'] });
    t.clock.set(vn('2026-12-07', '10:15'));
    const signals: string[] = [];
    deps.events.connect('TNM001', [todayTopic('TNM001')], { send: (s) => signals.push(s), close: () => undefined });

    const result = await confirm(draft);

    expect(result.kind).not.toBe('message');
    const today = await dayOf('2026-12-07');
    expect(await drafts()).toEqual([]);
    expect(today.entries).toEqual([
      expect.objectContaining({ addedAt: '2026-12-07T03:15:00.000Z', project: 'Dev', content: 'Sửa lỗi đăng nhập', links: ['https://github.com/x/y/pull/1'] }),
    ]);
    expect(signals).toContain('today');
    const [line] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    expect(await t.repos.logworkEntries.originOf(line!)).toEqual({ source: 'mcp', tokenId: token.id, requestId: 'req-1' });
  });

  test('bản nháp tạo 21:00 thứ 2 cho thứ 2, xác nhận 09:00 thứ 3: dòng của thứ 3, giờ 09:00 thứ 3, không phải dòng ghi bù; ngày thiếu logwork thứ 2 không đổi, thứ 3 thành Has logwork', async () => {
    const { t, draftOf, confirm, page, drafts } = await drafter();
    const monday = await noLogwork(t, '2026-12-07');
    t.clock.set(vn('2026-12-07', '21:00'));
    const draft = await draftOf({ workDate: '2026-12-07', content: 'Việc tối thứ 2' });
    t.clock.set(vn('2026-12-08', '09:00'));
    const tuesday = await noLogwork(t, '2026-12-08');

    expect((await confirm(draft)).kind).not.toBe('message');

    const days = (await page()).days;
    expect(days.find((d) => d.date === '2026-12-07')!.entries).toEqual([]);
    expect(days.find((d) => d.date === '2026-12-08')!.entries).toEqual([
      expect.objectContaining({ addedAt: '2026-12-08T02:00:00.000Z', content: 'Việc tối thứ 2' }),
    ]);
    expect(await drafts()).toEqual([]);
    expect((await t.repos.requests.get(monday.requestId))?.status).toBe('OPEN');
    expect((await t.repos.requests.get(tuesday.requestId))?.status).toBe('HAS_LOGWORK');
  });

  test('xác nhận tất cả: mọi bản nháp thành dòng của hôm nay cùng giờ xác nhận, theo thứ tự tạo, bất kể workDate agent gửi', async () => {
    const { t, draftOf, confirmAll, dayOf, drafts } = await drafter();
    for (const [i, content] of ['Việc một', 'Việc hai', 'Việc ba'].entries()) {
      t.clock.set(vn('2026-12-07', `09:0${i}`));
      await draftOf({ requestId: `req-${i}`, content });
    }
    t.clock.set(vn('2026-12-07', '09:05'));
    await draftOf({ requestId: 'req-old', workDate: '2026-12-04', content: 'Việc tối thứ 6' });
    t.clock.set(vn('2026-12-07', '11:00'));

    expect((await confirmAll()).kind).not.toBe('message');

    expect(await drafts()).toEqual([]);
    expect((await dayOf('2026-12-07')).entries.map((e) => [e.content, e.addedAt])).toEqual([
      ['Việc một', '2026-12-07T04:00:00.000Z'],
      ['Việc hai', '2026-12-07T04:00:00.000Z'],
      ['Việc ba', '2026-12-07T04:00:00.000Z'],
      ['Việc tối thứ 6', '2026-12-07T04:00:00.000Z'],
    ]);
    expect((await dayOf('2026-12-04')).entries).toEqual([]);
  });

  test('xác nhận tất cả khi không có bản nháp: không xác nhận gì, không báo lỗi', async () => {
    const { confirmAll, dayOf, drafts } = await drafter();
    expect((await confirmAll()).kind).not.toBe('message');
    expect((await dayOf('2026-12-07')).entries).toEqual([]);
    expect(await drafts()).toEqual([]);
  });

  test('xác nhận vào thứ 7, ngày lễ hay ngày nghỉ phép cả ngày: từ chối với lời báo của site, bản nháp còn nguyên', async () => {
    const { t, draftOf, confirm, confirmAll, drafts } = await drafter();
    const draft = await draftOf({});
    const kept = async () => expect((await drafts()).map((d) => d.draftId)).toEqual([draft.draftId]);
    const notWorking = { kind: 'message', text: 'This is not a working day for you.' };

    t.clock.set(vn('2026-12-12', '09:00'));
    expect(await confirm(draft)).toEqual(notWorking);
    expect(await confirmAll()).toEqual(notWorking);
    await kept();

    await t.repos.holidays.addDates([parseLocalDate('2026-12-09')], 'Lễ thử');
    t.clock.set(vn('2026-12-09', '09:00'));
    expect(await confirm(draft)).toEqual(notWorking);
    expect(await confirmAll()).toEqual(notWorking);
    await kept();

    t.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-10'), type: 'P', half: 'FULL_DAY' }]);
    t.clock.set(vn('2026-12-10', '09:00'));
    const onLeave = { kind: 'message', text: 'You are on leave all day today. Confirm drafts on a working day.' };
    expect(await confirm(draft)).toEqual(onLeave);
    expect(await confirmAll()).toEqual(onLeave);
    await kept();
    for (const date of ['2026-12-09', '2026-12-10', '2026-12-12']) {
      expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate(date)), date).toEqual([]);
    }
  });

  test('xác nhận tất cả khi một bản nháp có dự án đã ngừng dùng: không xác nhận bản nào, lời báo nêu bản nháp đó', async () => {
    const { t, draftOf, confirmAll, dayOf, drafts } = await drafter();
    const ops = (await t.repos.logworkProjects.add('Ops', { code: 'OPS' })) as LogworkProject;
    await draftOf({ requestId: 'req-a', content: 'Việc hợp lệ' });
    await draftOf({ requestId: 'req-b', project: 'OPS', content: 'Trực server' });
    await t.repos.logworkProjects.update(ops.id, { active: false });

    const result = await confirmAll();

    expect(result.kind).toBe('message');
    expect(result.text).toMatch(/No drafts were confirmed/);
    expect(result.text).toContain('Ops — "Trực server": Choose a project from the list.');
    expect(result.text).not.toContain('Việc hợp lệ');
    expect((await dayOf('2026-12-07')).entries).toEqual([]);
    expect((await drafts()).map((d) => d.content)).toEqual(['Việc hợp lệ', 'Trực server']);
  });

  test('dự án đã ngừng dùng: từ chối với lời báo của site, bản nháp còn nguyên; bản nháp tạo trước khi tháng chốt vẫn xác nhận được sang tháng mới', async () => {
    const { t, draftOf, confirm, drafts } = await drafter();
    const draft = await draftOf({ workDate: '2026-12-31' });
    const dev = (await t.repos.logworkProjects.list()).find((p) => p.name === 'Dev')!;
    await t.repos.logworkProjects.update(dev.id, { active: false });
    expect(await confirm(draft)).toEqual({ kind: 'message', text: 'Choose a project from the list.' });
    expect((await drafts()).map((d) => d.draftId)).toEqual([draft.draftId]);
    await t.repos.logworkProjects.update(dev.id, { active: true });

    // Thứ 2 04/01/2027, tháng 12 đã chốt.
    t.clock.set(vn('2027-01-04', '09:00'));
    expect((await confirm(draft)).kind).not.toBe('message');
    expect(await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2027-01-04'))).toEqual([
      expect.objectContaining({ content: 'Sửa lỗi đăng nhập', addedAt: vn('2027-01-04', '09:00') }),
    ]);
  });

  test('người khác (Head, Admin, CEO) không xác nhận được bản nháp của chủ, kể cả có đúng id', async () => {
    const { draftOf, confirm, dayOf, drafts } = await drafter();
    const draft = await draftOf({});
    const others: [string, string][] = [['tnm010@tenomad.test', 'TNM010'], ['tnm020@tenomad.test', 'TNM020'], ['tnm030@tenomad.test', 'TNM030']];
    for (const [upn, own] of others) {
      expect(await confirm(draft, upn), upn).toEqual({ kind: 'message', text: 'This card does not belong to you.' });
      expect(await confirm(draft, upn, own), upn).toEqual({ kind: 'message', text: 'This draft no longer exists.' });
    }
    expect((await dayOf('2026-12-07')).entries).toEqual([]);
    expect((await drafts()).map((d) => d.draftId)).toEqual([draft.draftId]);
  });

  test('agent gọi lại requestId của bản nháp đã xác nhận: nhận dòng đã xác nhận, không thêm bản nháp', async () => {
    const { t, add, draftOf, confirm, dayOf, drafts } = await drafter();
    const draft = await draftOf({ requestId: 'req-x' });
    t.clock.set(vn('2026-12-07', '10:00'));
    await confirm(draft);

    const replay = outOf(await add({ requestId: 'req-x' }));

    const today = await dayOf('2026-12-07');
    expect(replay.result).toBe('recorded');
    expect(replay.line).toMatchObject({ lineId: today.entries[0]!.lineId, addedAt: '2026-12-07T03:00:00.000Z' });
    expect(today.entries).toHaveLength(1);
    expect(await drafts()).toEqual([]);
  });

  test('requestId của bản nháp đã có dòng (lượt xác nhận trước dừng giữa chừng): xác nhận lại chỉ gỡ bản nháp, không thêm dòng thứ hai', async () => {
    const { t, draftOf, confirm, dayOf, drafts, token } = await drafter();
    const draft = await draftOf({ requestId: 'req-x' });
    const written = await t.repos.logworkEntries.add(
      { personnelId: 'TNM001', workDate: parseLocalDate('2026-12-07'), addedAt: vn('2026-12-07', '09:30'), project: 'Dev', content: 'Sửa lỗi đăng nhập', links: [], detail: null },
      { source: 'mcp', tokenId: token.id, requestId: 'req-x' },
    );
    t.clock.set(vn('2026-12-07', '10:00'));

    expect((await confirm(draft)).kind).not.toBe('message');

    expect((await dayOf('2026-12-07')).entries.map((e) => e.lineId)).toEqual([written.lineId]);
    expect(await drafts()).toEqual([]);
  });

  test('ghi dòng lỗi lúc xác nhận: bản nháp còn nguyên, giữ id cũ; không có dòng', async () => {
    const { t, api, draftOf, dayOf, drafts } = await drafter();
    const draft = await draftOf({});
    vi.spyOn(t.repos.logworkEntries, 'add').mockRejectedValueOnce(new Error('nơi lưu lỗi'));

    const res = await api('POST', '/api/actions', MEMBER, { verb: 'confirmDraft', personnelId: 'TNM001', draftId: draft.draftId });

    expect(res.status).not.toBe(200);
    expect((await dayOf('2026-12-07')).entries).toEqual([]);
    expect((await drafts()).map((d) => d.draftId)).toEqual([draft.draftId]);
  });
});

type DayPage = { days: { date: string; entries: { lineId: string; addedAt: string; project: string; content: string; links: string[] }[] }[] };

const CHANGE_ON_SITE = /^This is a Logwork line, not a draft, and it was not changed\. .*change the line on the Logwork page/;
type DraftOut = { draftId: string; createdAt: string; project: string; content: string; links: string[]; detail: string | null };

describe('update_logwork_entry: chỉ sửa bản nháp (ADR 0011)', () => {
  test('sửa bản nháp: trả bản nháp mới; tool đọc và trang Logwork của chủ thấy nội dung mới, giờ tạo giữ nguyên', async () => {
    const { t, client, api, update, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted();
    t.clock.set(vn('2026-12-07', '10:00'));

    const result = await update({ draftId, content: '  Sửa bản nháp  ', links: ['https://github.com/x/y/pull/2'] });

    expect(result.isError).toBeFalsy();
    const edited: DraftOut = {
      draftId,
      createdAt: '2026-12-07T02:00:00.000Z',
      project: 'Dev',
      content: 'Sửa bản nháp',
      links: ['https://github.com/x/y/pull/2'],
      detail: null,
    };
    expect(result.structuredContent).toEqual({ draft: edited });
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts).toEqual([{ draftId, createdAt: edited.createdAt, project: 'Dev', content: 'Sửa bản nháp', links: edited.links, detail: null }]);
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries).toEqual([]);
    const context = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { drafts: unknown[] }).drafts).toEqual([{ draft: true, ...edited }]);
  });

  test('dòng logwork (gõ tay trên site hay agent ghi lúc trong ca): update, delete trả isError bảo sửa trên trang Logwork; dòng không đổi, không log', async () => {
    const { t, api, update, remove, added } = await writer();
    const site = await api('POST', '/api/actions', MEMBER, {
      verb: 'addLogwork', personnelId: 'TNM001', workDate: '2026-12-07', project: 'Dev', content: 'Gõ tay trên site',
    });
    expect(site.status).toBe(200);
    const [typed] = await t.repos.logworkEntries.listDay('TNM001', parseLocalDate('2026-12-07'));
    const recorded = await added();
    const before = t.logger.lines.length;

    for (const lineId of [typed!.lineId, recorded]) {
      for (const result of [await update({ draftId: lineId, content: 'Agent sửa dòng' }), await remove({ draftId: lineId })]) {
        expect(result.isError, lineId).toBe(true);
        expect(result.content).toEqual([{ type: 'text', text: expect.stringMatching(CHANGE_ON_SITE) as string }]);
        expect(JSON.stringify(result.content)).toContain(`${TEST_ORIGIN}/logwork/2026-12`);
      }
    }
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as DayPage;
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries.map((e) => [e.lineId, e.content])).toEqual([
      [typed!.lineId, 'Gõ tay trên site'],
      [recorded, 'Sửa lỗi đăng nhập'],
    ]);
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([]);
  });

  test('chỉ gửi trường cũ category (#301): add và update trả isError, không thêm và không đổi bản nháp', async () => {
    const { t, client, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted();
    const before = await t.repos.logworkDrafts.list('TNM001');
    const old = { category: 'DEV', content: 'Agent cũ' };
    const add = await client.callTool({ name: 'add_logwork_entry', arguments: { ...old, workDate: '2026-12-07', requestId: 'req-old' } });
    const update = await client.callTool({ name: 'update_logwork_entry', arguments: { ...old, draftId } });
    expect([add.isError, update.isError]).toEqual([true, true]);
    expect(await t.repos.logworkDrafts.list('TNM001')).toEqual(before);
  });

  test('dự án, nội dung, link phạm luật trả isError với lời báo của site và không đổi bản nháp, kể cả giữ dự án Admin đã ngừng dùng sau khi tạo; tháng chốt không chặn', async () => {
    const { t, api, update, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted('req-seed', { links: ['https://github.com/x/y/pull/1'] });
    const cases: [Record<string, unknown>, string][] = [
      [{ project: 'Old' }, 'Choose a project from the list.'],
      [{ content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ content: 'x'.repeat(501) }, 'Content must be 1 to 500 characters.'],
      [{ links: ['https://ok.example.com', 'javascript:alert(1)'] }, 'Links must start with http:// or https://.'],
    ];
    for (const [args, message] of cases) {
      const result = await update({ draftId, ...args });
      expect(result.isError, message).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: message }]);
    }
    const dev = (await t.repos.logworkProjects.list()).find((p) => p.name === 'Dev')!;
    await t.repos.logworkProjects.update(dev.id, { active: false });
    const retired = await update({ draftId, project: 'Dev' });
    expect(retired.content).toEqual([{ type: 'text', text: 'Choose a project from the list.' }]);
    await t.repos.logworkProjects.update(dev.id, { active: true });
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts).toEqual([
      expect.objectContaining({ draftId, project: 'Dev', content: 'Sửa lỗi đăng nhập', links: ['https://github.com/x/y/pull/1'] }),
    ]);

    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const afterClose = await update({ draftId, content: 'Sửa sau chốt tháng' });
    expect(afterClose.isError).toBeFalsy();
    expect((afterClose.structuredContent as { draft: DraftOut }).draft.content).toBe('Sửa sau chốt tháng');
  });

  test('nội dung đúng 500 ký tự được nhận', async () => {
    const { update, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted();
    const result = await update({ draftId, content: 'x'.repeat(500) });
    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { draft: DraftOut }).draft.content).toBe('x'.repeat(500));
  });
});

describe('sửa, bỏ bản nháp của người khác', () => {
  test('draftId của người khác trả isError; bản nháp đó không đổi', async () => {
    const { t, update, remove } = await writer({ punchedIn: false });
    const theirs = await t.repos.logworkDrafts.add({
      personnelId: 'TNM002', createdAt: NOW, project: 'Dev', content: 'Bản nháp của người khác',
      links: [], detail: null, tokenId: 'token-khac', requestId: 'req-khac',
    });
    for (const result of [await update({ draftId: theirs.draftId }), await remove({ draftId: theirs.draftId })]) {
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: 'This draft no longer exists.' }]);
    }
    const drafts = await t.repos.logworkDrafts.list('TNM002');
    expect(drafts.map((d) => [d.draftId, d.content])).toEqual([[theirs.draftId, 'Bản nháp của người khác']]);
  });
});

describe('giới hạn lượt ghi và log của sửa, bỏ bản nháp', () => {
  test('sửa, bỏ bản nháp tính chung hạn mức 30 lượt ghi mỗi phút với thêm dòng', async () => {
    const { api, update, remove, drafted } = await writer({ punchedIn: false });
    const ids: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const draftId = await drafted(`req-${i}`);
      ids.push(draftId);
      expect((await update({ draftId })).isError, `sửa ${i}`).toBeFalsy();
      if (i <= 5) expect((await remove({ draftId })).isError, `bỏ ${i}`).toBeFalsy();
    }
    // 10 thêm + 10 sửa + 5 bỏ = 25 lượt; thêm 5 lượt sửa cho đủ 30.
    const kept = ids[5]!;
    for (let i = 1; i <= 5; i++) expect((await update({ draftId: kept })).isError, `sửa thêm ${i}`).toBeFalsy();
    for (const limited of [await update({ draftId: kept, content: 'Quá hạn mức' }), await remove({ draftId: kept })]) {
      expect(limited.isError).toBe(true);
      expect(JSON.stringify(limited.content)).toMatch(/Too many write calls.*Stop/);
    }
    const { drafts } = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(drafts).toHaveLength(5);
    expect(drafts[0]!.content).toBe('Đã sửa nội dung');
  });

  test('mỗi lượt sửa, bỏ bản nháp thành công ghi đúng một dòng log; lượt bị từ chối thì không', async () => {
    const { t, update, remove, drafted, token } = await writer({ punchedIn: false });
    const draftId = await drafted();
    const before = t.logger.lines.length;
    await update({ draftId, content: '' });
    await remove({ draftId: 'draft-khong-co' });
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([]);
    await update({ draftId });
    await remove({ draftId });
    const log = (verb: string) =>
      `INFO Ghi bản nháp logwork qua MCP ${JSON.stringify({ personnelId: 'TNM001', draftId, verb, tokenId: token.id })}`;
    expect(t.logger.lines.slice(before).filter((l) => l.includes('MCP'))).toEqual([log('editDraft'), log('discardDraft')]);
  });
});

describe('delete_logwork_entry: chỉ bỏ bản nháp (ADR 0011)', () => {
  test('bỏ bản nháp: trả deleted, trang Logwork và tool đọc không còn thấy, phát tín hiệu realtime; bỏ lại thì isError', async () => {
    const { client, deps, api, remove, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted();
    const signals: string[] = [];
    deps.events.connect('TNM001', [todayTopic('TNM001')], { send: (s) => signals.push(s), close: () => undefined });

    const result = await remove({ draftId });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ deleted: true });
    expect(signals).toContain('today');
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage;
    expect(page.drafts).toEqual([]);
    const context = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { drafts: unknown[] }).drafts).toEqual([]);

    const again = await remove({ draftId });
    expect(again.isError).toBe(true);
    expect(again.content).toEqual([{ type: 'text', text: 'This draft no longer exists.' }]);
  });

  test('tháng đã chốt vẫn bỏ được bản nháp', async () => {
    const { t, api, remove, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted();
    t.clock.set(new Date('2027-01-02T02:00:00Z'));
    const page = async () => ((await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage).drafts;
    expect(await page()).toHaveLength(1);
    const closed = await remove({ draftId });
    expect(closed.isError).toBeFalsy();
    expect(await page()).toEqual([]);
  });
});

describe('trang Logwork: chủ sửa, bỏ bản nháp qua /api/actions (ADR 0011)', () => {
  type Action = { kind: string; text?: string };
  const act = async (s: Awaited<ReturnType<typeof writer>>, upn: string, body: Record<string, string>) => {
    const res = await s.api('POST', '/api/actions', upn, body);
    expect(res.status).toBe(200);
    return (await res.json()) as Action;
  };
  const draftsOf = async (s: Awaited<ReturnType<typeof writer>>) =>
    ((await (await s.api('GET', '/api/logwork/2026-12', MEMBER)).json()) as MonthPage).drafts;

  test('sửa: nội dung mới hiện trên trang và ở tool đọc của agent; bỏ: bản nháp mất', async () => {
    const s = await writer({ punchedIn: false });
    const draftId = await s.drafted();
    const target = { personnelId: 'TNM001', draftId };

    const edited = await act(s, MEMBER, { verb: 'editDraft', ...target, project: 'Dev', content: ' Chủ sửa ', links: 'https://a.example.com\n\nhttps://b.example.com' });
    expect(edited.kind).not.toBe('message');
    expect(await draftsOf(s)).toEqual([
      expect.objectContaining({ draftId, content: 'Chủ sửa', links: ['https://a.example.com', 'https://b.example.com'] }),
    ]);
    const context = await s.client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect((context.structuredContent as { drafts: { content: string }[] }).drafts.map((d) => d.content)).toEqual(['Chủ sửa']);

    const discarded = await act(s, MEMBER, { verb: 'discardDraft', ...target });
    expect(discarded.kind).not.toBe('message');
    expect(await draftsOf(s)).toEqual([]);
  });

  test('sửa phạm luật ghi: báo lời của site, bản nháp không đổi', async () => {
    const s = await writer({ punchedIn: false });
    const draftId = await s.drafted();
    const target = { personnelId: 'TNM001', draftId };
    for (const [fields, text] of [
      [{ project: 'Old', content: 'Đổi' }, 'Choose a project from the list.'],
      [{ project: 'Dev', content: '   ' }, 'Content must be 1 to 500 characters.'],
      [{ project: 'Dev', content: 'Đổi', links: 'ftp://x' }, 'Links must start with http:// or https://.'],
    ] as const) {
      expect(await act(s, MEMBER, { verb: 'editDraft', ...target, ...fields })).toEqual({ kind: 'message', text });
    }
    expect(await draftsOf(s)).toEqual([expect.objectContaining({ draftId, project: 'Dev', content: 'Sửa lỗi đăng nhập' })]);
  });

  test('editDraft chỉ gửi trường cũ category (tab web cũ, #301): thẻ không hợp lệ, bản nháp không đổi', async () => {
    const s = await writer({ punchedIn: false });
    const draftId = await s.drafted();
    const before = await draftsOf(s);
    expect(await act(s, MEMBER, { verb: 'editDraft', personnelId: 'TNM001', draftId, category: 'Dev', content: 'Từ tab cũ' })).toEqual({
      kind: 'message',
      text: 'This card is invalid or no longer usable.',
    });
    expect(await draftsOf(s)).toEqual(before);
  });

  test('tháng đã chốt: sửa, bỏ vẫn được', async () => {
    const s = await writer({ punchedIn: false });
    const draftId = await s.drafted();
    const target = { personnelId: 'TNM001', draftId };
    s.t.clock.set(new Date('2027-01-02T02:00:00Z'));
    expect((await act(s, MEMBER, { verb: 'editDraft', ...target, project: 'Dev', content: 'Muộn' })).kind).not.toBe('message');
    expect(await draftsOf(s)).toEqual([expect.objectContaining({ draftId, content: 'Muộn' })]);
    expect((await act(s, MEMBER, { verb: 'discardDraft', ...target })).kind).not.toBe('message');
    expect(await draftsOf(s)).toEqual([]);
  });

  test('chỉ chủ: Head gửi PersonnelID của người đó bị từ chối; draftId của người khác báo không còn; không đổi gì', async () => {
    const s = await writer({ punchedIn: false });
    const draftId = await s.drafted();
    for (const verb of ['editDraft', 'discardDraft']) {
      const body = { verb, personnelId: 'TNM001', draftId, project: 'Dev', content: 'Head sửa' };
      expect(await act(s, 'tnm010@tenomad.test', body)).toEqual({ kind: 'message', text: 'This card does not belong to you.' });
      expect(await act(s, 'tnm010@tenomad.test', { ...body, personnelId: 'TNM010' })).toEqual({
        kind: 'message',
        text: 'This draft no longer exists.',
      });
    }
    expect(await draftsOf(s)).toEqual([expect.objectContaining({ draftId, content: 'Sửa lỗi đăng nhập' })]);
  });
});

describe('người ghi tự nguyện dùng agent (ADR 0013)', () => {
  /** TNM020 là Admin: chấm công nhưng không bị bắt logwork. TNM030 là CEO: không chấm công, không bị bắt logwork. */
  const VOLUNTARY = 'tnm020@tenomad.test';
  const NON_PUNCHER = 'tnm030@tenomad.test';

  test('người ghi tự nguyện có chấm công: trong ca thì recorded, ngoài ca thì draft', async () => {
    const { t, punch, add } = await writer({ punchedIn: false, upn: VOLUNTARY });
    expect(outOf(await add({ requestId: 'req-a' })).result).toBe('draft');
    await punch(VOLUNTARY, 'CHECK_IN', 'MORNING');
    const recorded = outOf(await add({ requestId: 'req-b' }));
    expect(recorded.result).toBe('recorded');
    expect(await t.repos.logworkEntries.listDay('TNM020', parseLocalDate('2026-12-07'))).toEqual([
      expect.objectContaining({ lineId: recorded.line!.lineId }),
    ]);
  });

  test('người không chấm công: agent ghi lúc nào cũng thành draft', async () => {
    const { t, add } = await writer({ punchedIn: false, upn: NON_PUNCHER });
    for (const [i, at] of (['09:00', '14:00', '21:00'] as const).entries()) {
      t.clock.set(vn('2026-12-07', at));
      expect(outOf(await add({ requestId: `req-${i}` })).result, at).toBe('draft');
    }
    expect(await t.repos.logworkEntries.listDay('TNM030', parseLocalDate('2026-12-07'))).toEqual([]);
  });

  test('người không chấm công xác nhận bản nháp vào ngày Logwork: thành dòng của ngày xác nhận; cuối tuần, ngày lễ, nghỉ phép cả ngày bị từ chối, bản nháp còn nguyên', async () => {
    const { t, api, add } = await writer({ punchedIn: false, upn: NON_PUNCHER });
    const first = outOf(await add({ requestId: 'req-a', content: 'Việc thứ 2' })).draft!;
    const second = outOf(await add({ requestId: 'req-b', content: 'Việc khác' })).draft!;
    const confirm = async (draftId: string) =>
      (await (await api('POST', '/api/actions', NON_PUNCHER, { verb: 'confirmDraft', personnelId: 'TNM030', draftId })).json()) as ActionOut;
    const draftIds = async () =>
      (((await (await api('GET', '/api/logwork/2026-12', NON_PUNCHER)).json()) as MonthPage).drafts).map((d) => d.draftId);
    const notWorking = { kind: 'message', text: 'This is not a working day for you.' };

    t.clock.set(vn('2026-12-12', '09:00'));
    expect(await confirm(second.draftId)).toEqual(notWorking);
    await t.repos.holidays.addDates([parseLocalDate('2026-12-09')], 'Lễ thử');
    t.clock.set(vn('2026-12-09', '09:00'));
    expect(await confirm(second.draftId)).toEqual(notWorking);
    t.repos.leaves.seed([{ personnelId: 'TNM030', date: parseLocalDate('2026-12-10'), type: 'P', half: 'FULL_DAY' }]);
    t.clock.set(vn('2026-12-10', '09:00'));
    expect(await confirm(second.draftId)).toEqual({ kind: 'message', text: 'You are on leave all day today. Confirm drafts on a working day.' });
    expect(await draftIds()).toEqual([first.draftId, second.draftId]);

    t.clock.set(vn('2026-12-08', '10:00'));
    expect((await confirm(first.draftId)).kind).not.toBe('message');
    expect(await t.repos.logworkEntries.listDay('TNM030', parseLocalDate('2026-12-08'))).toEqual([
      expect.objectContaining({ content: 'Việc thứ 2', addedAt: vn('2026-12-08', '10:00') }),
    ]);
    expect(await draftIds()).toEqual([second.draftId]);
  });
});

describe('Chi tiết dòng logwork qua MCP (#292)', () => {
  const DETAIL = 'Cách làm: tách gateway\nVướng: test cũ\n\nKết quả: xong';
  type Detailed = { detail: string | null };
  type Page = { days: { date: string; entries: (Detailed & { lineId: string })[] }[]; drafts: (Detailed & { draftId: string })[] };
  type Client = Awaited<ReturnType<typeof writer>>['client'];
  const contextDrafts = async (client: Client) =>
    ((await client.callTool({ name: 'get_logwork_context', arguments: {} })).structuredContent as Page).drafts;
  const todayLines = async (client: Client) =>
    ((await client.callTool({ name: 'list_logwork_days', arguments: { includeDetail: true } })).structuredContent as { days: { lines: Detailed[] }[] }).days[0]!.lines;

  test('add_logwork_entry trong ca: dòng mang Chi tiết đã cắt khoảng trắng, thấy trên GET /api/logwork/:month và list_logwork_days; không gửi detail thì null', async () => {
    const { api, client, add } = await writer();
    const result = await add({ requestId: 'req-d', detail: `  ${DETAIL}\n ` });
    expect(result.isError).toBeFalsy();
    expect(outOf(result).result).toBe('recorded');
    expect((outOf(result).line as unknown as Detailed).detail).toBe(DETAIL);
    const second = outOf(await add({ requestId: 'req-plain', content: 'Không chi tiết' }));
    // Các dòng của ngày trong kết quả ghi không kèm Chi tiết, chỉ dòng vừa ghi có.
    expect(second.lines!.map((l) => Object.keys(l).includes('detail'))).toEqual([false, false]);

    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as Page;
    expect(page.days.find((d) => d.date === '2026-12-07')!.entries.map((e) => e.detail)).toEqual([DETAIL, null]);
    expect((await todayLines(client)).map((e) => e.detail)).toEqual([DETAIL, null]);
  });

  test('add_logwork_entry ngoài ca: bản nháp mang Chi tiết; get_logwork_context và trang Logwork trả detail, null khi không có', async () => {
    const { api, client, add } = await writer({ punchedIn: false });
    const result = await add({ requestId: 'req-d', detail: `\n${DETAIL}  ` });
    expect(outOf(result).result).toBe('draft');
    expect((outOf(result).draft as unknown as Detailed).detail).toBe(DETAIL);
    await add({ requestId: 'req-plain', content: 'Không chi tiết' });

    expect((await contextDrafts(client)).map((d) => d.detail)).toEqual([DETAIL, null]);
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as Page;
    expect(page.drafts.map((d) => d.detail)).toEqual([DETAIL, null]);
  });

  test.each([
    ['trong ca: dòng logwork', true],
    ['ngoài ca: bản nháp', false],
  ])('gọi lại cùng requestId (%s): cùng Chi tiết sau khi cắt khoảng trắng thì trả cái cũ; khác Chi tiết thì isError, không ghi gì', async (_, punchedIn) => {
    const { api, add } = await writer({ punchedIn });
    const reused = 'This requestId was already used for a different line. Send a new requestId to add a new line.';
    const first = outOf(await add({ requestId: 'req-d', detail: DETAIL }));
    expect(outOf(await add({ requestId: 'req-d', detail: ` ${DETAIL}\n` }))).toEqual(first);
    const plain = outOf(await add({ requestId: 'req-plain' }));
    // Không gửi, chuỗi rỗng hay chỉ khoảng trắng đều là không có Chi tiết.
    expect(outOf(await add({ requestId: 'req-plain', detail: '' }))).toEqual(plain);
    expect(outOf(await add({ requestId: 'req-plain', detail: ' \n ' }))).toEqual(plain);

    for (const [requestId, detail] of [['req-d', 'Chi tiết khác'], ['req-d', ''], ['req-plain', 'Thêm Chi tiết']]) {
      const result = await add({ requestId, detail });
      expect(result.isError, `${requestId} ${detail}`).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: reused }]);
    }
    const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as Page;
    const all = [...page.days.flatMap((d) => d.entries), ...page.drafts];
    expect(all.map((x) => x.detail)).toEqual([DETAIL, null]);
  });

  test('update_logwork_entry: có detail thì thay, không có detail thì giữ, detail rỗng thì xóa; mô tả tool nói rõ detail khác links', async () => {
    const { client, update, drafted } = await writer({ punchedIn: false });
    const draftId = await drafted('req-d', { detail: DETAIL });
    const detailOf = (r: { structuredContent?: unknown; isError?: unknown }) => {
      expect(r.isError).toBeFalsy();
      return (r.structuredContent as { draft: Detailed }).draft.detail;
    };

    expect(detailOf(await update({ draftId, detail: ' Đã viết lại\nDòng hai ' }))).toBe('Đã viết lại\nDòng hai');
    expect(detailOf(await update({ draftId, content: 'Agent cũ không biết detail' }))).toBe('Đã viết lại\nDòng hai');
    expect((await contextDrafts(client)).map((d) => d.detail)).toEqual(['Đã viết lại\nDòng hai']);
    expect(detailOf(await update({ draftId, detail: '' }))).toBeNull();
    expect((await contextDrafts(client)).map((d) => d.detail)).toEqual([null]);

    const { tools } = await client.listTools();
    const tool = tools.find((x) => x.name === 'update_logwork_entry')!;
    expect(tool.description).toMatch(/unlike links, omitting detail keeps the current details and an empty string clears them/i);
    expect(Object.keys((tool.inputSchema as { properties: object }).properties)).toContain('detail');
    expect(tools).toHaveLength(5);
  });

  test('Chi tiết 5.001 ký tự sau khi cắt khoảng trắng: add (trong ca, ngoài ca) và update trả isError với lời báo của site, không ghi gì; đúng 5.000 thì nhận', async () => {
    const tooLong = 'Details must be 0 to 5000 characters.';
    const max = 'x'.repeat(5000);
    for (const punchedIn of [true, false]) {
      const { api, add } = await writer({ punchedIn });
      const rejected = await add({ requestId: 'req-long', detail: 'x'.repeat(5001) });
      expect(rejected.isError, String(punchedIn)).toBe(true);
      expect(rejected.content).toEqual([{ type: 'text', text: tooLong }]);
      const page = (await (await api('GET', '/api/logwork/2026-12', MEMBER)).json()) as Page;
      expect([...page.days.flatMap((d) => d.entries), ...page.drafts]).toEqual([]);
      const accepted = await add({ requestId: 'req-max', detail: `  ${max}  ` });
      expect(accepted.isError, String(punchedIn)).toBeFalsy();
    }

    const { update, drafted, client } = await writer({ punchedIn: false });
    const draftId = await drafted('req-d', { detail: DETAIL });
    const rejected = await update({ draftId, detail: 'x'.repeat(5001) });
    expect(rejected.isError).toBe(true);
    expect(rejected.content).toEqual([{ type: 'text', text: tooLong }]);
    expect((await contextDrafts(client)).map((d) => d.detail)).toEqual([DETAIL]);
    expect((await update({ draftId, detail: max })).isError).toBeFalsy();
    expect((await contextDrafts(client)).map((d) => d.detail)).toEqual([max]);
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
