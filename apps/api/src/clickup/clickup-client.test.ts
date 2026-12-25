import { describe, expect, test } from 'vitest';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { createClickUpClient } from './clickup-client.js';

const TOKEN = 'pk_secret_token';
const NOW = new Date('2026-12-07T01:00:00Z');

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** `fetch` giả trả lần lượt các response trong `replies`, ghi lại mọi lần gọi. */
function setup(...replies: (() => Response)[]) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const clock = new FakeClock(NOW);
  const fetch = (input: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const reply = replies.shift();
    if (!reply) throw new Error('Hết response giả');
    return Promise.resolve(reply());
  };
  const client = createClickUpClient({
    token: TOKEN,
    fetch: fetch as typeof globalThis.fetch,
    clock,
    sleep: (ms) => {
      sleeps.push(ms);
      clock.advance(ms);
      return Promise.resolve();
    },
  });
  return { client, calls, sleeps };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const TASK = { id: '86abc', url: 'https://app.clickup.com/t/86abc', name: 'x', assignees: [] };
const CONTENT = { name: 'MS - TrisJr - 2026-W49 - Logwork', markdownDescription: '# Logwork 2026-W49' };

describe('listLists', () => {
  test('GET các List chưa lưu trữ của Folder, token trong Authorization; trả id, tên, trạng thái', async () => {
    const { client, calls } = setup(
      json({
        lists: [
          { id: '901', name: 'Sprint 12 (12/1 - 12/14)', status: { status: 'active', color: '#fff' }, task_count: 3 },
          { id: '902', name: 'Backlog', status: null },
        ],
      }),
    );
    expect(await client.listLists('901813005462')).toEqual({
      ok: true,
      value: [
        { id: '901', name: 'Sprint 12 (12/1 - 12/14)', status: 'active' },
        { id: '902', name: 'Backlog', status: null },
      ],
    });
    expect(calls).toEqual([
      {
        url: 'https://api.clickup.com/api/v2/folder/901813005462/list?archived=false',
        method: 'GET',
        headers: expect.objectContaining({ Authorization: TOKEN }) as Record<string, string>,
        body: undefined,
      },
    ]);
  });

  test('id lạ được mã hóa trong đường dẫn', async () => {
    const { client, calls } = setup(json({ lists: [] }));
    await client.listLists('../team/1?x=y');
    expect(calls[0]!.url).toBe('https://api.clickup.com/api/v2/folder/..%2Fteam%2F1%3Fx%3Dy/list?archived=false');
  });
});

describe('listMembers', () => {
  test('GET /team: member của mọi Workspace token thấy được, mỗi người một lần theo id; Workspace không có member thì không thêm ai', async () => {
    const { client, calls } = setup(
      json({
        teams: [
          {
            id: '1',
            name: 'Tenomad',
            members: [
              { user: { id: 183, username: 'A', email: 'a@tenomad.vn', color: '#000' } },
              { user: { id: 184, username: 'B', email: 'B@Tenomad.vn' } },
            ],
          },
          { id: '2', name: 'Trống', members: [] },
          { id: '3', name: 'Khách hàng', members: [{ user: { id: 183, username: 'A', email: 'a@tenomad.vn' } }] },
        ],
      }),
    );
    expect(await client.listMembers()).toEqual({
      ok: true,
      value: [
        { id: '183', email: 'a@tenomad.vn' },
        { id: '184', email: 'B@Tenomad.vn' },
      ],
    });
    expect(calls).toEqual([
      {
        url: 'https://api.clickup.com/api/v2/team',
        method: 'GET',
        headers: expect.objectContaining({ Authorization: TOKEN }) as Record<string, string>,
        body: undefined,
      },
    ]);
  });
});

describe('create và update', () => {
  test('createTask có assignee: body có assignees là mảng user ID', async () => {
    const { client, calls } = setup(json(TASK));
    await client.createTask('901', CONTENT, '183');
    expect(calls[0]!.body).toEqual({ name: CONTENT.name, markdown_description: CONTENT.markdownDescription, assignees: [183] });
  });

  test('updateTask có assignee: body chỉ thêm người (assignees.add, rem rỗng), không bỏ ai', async () => {
    const { client, calls } = setup(json(TASK));
    await client.updateTask('86abc', CONTENT, '183');
    expect(calls[0]!.body).toEqual({ name: CONTENT.name, markdown_description: CONTENT.markdownDescription, assignees: { add: [183], rem: [] } });
  });

  test.each([
    ['createTask', (c: ReturnType<typeof createClickUpClient>) => c.createTask('901', CONTENT, '183')],
    ['updateTask', (c: ReturnType<typeof createClickUpClient>) => c.updateTask('86abc', CONTENT, '183')],
  ])('%s trả user ID của những người được gán trên task ClickUp trả về', async (_name, call) => {
    const { client } = setup(json({ ...TASK, assignees: [{ id: 183, username: 'A' }, { id: 777, username: 'B' }] }));
    expect(await call(client)).toEqual({ ok: true, value: { id: '86abc', url: TASK.url, assignees: ['183', '777'] } });
  });

  test('task trả về không có trường assignees: assignees là null (không biết ai được gán)', async () => {
    const { client } = setup(json({ id: '86abc', url: TASK.url, name: 'x' }));
    expect(await client.updateTask('86abc', CONTENT, '183')).toEqual({ ok: true, value: { id: '86abc', url: TASK.url, assignees: null } });
  });

  test('createTask: POST vào List, không có assignee thì body chỉ có name và markdown_description', async () => {
    const { client, calls } = setup(json(TASK));
    expect(await client.createTask('901', CONTENT, null)).toEqual({ ok: true, value: { id: '86abc', url: 'https://app.clickup.com/t/86abc', assignees: [] } });
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe('https://api.clickup.com/api/v2/list/901/task');
    expect(calls[0]!.headers).toEqual(expect.objectContaining({ Authorization: TOKEN, 'Content-Type': 'application/json' }));
    expect(calls[0]!.body).toEqual({ name: CONTENT.name, markdown_description: CONTENT.markdownDescription });
  });

  test('updateTask: PUT task theo id, không có assignee thì body chỉ có name và markdown_description', async () => {
    const { client, calls } = setup(json(TASK));
    expect(await client.updateTask('86abc', CONTENT, null)).toEqual({ ok: true, value: { id: '86abc', url: 'https://app.clickup.com/t/86abc', assignees: [] } });
    expect(calls[0]!.method).toBe('PUT');
    expect(calls[0]!.url).toBe('https://api.clickup.com/api/v2/task/86abc');
    expect(calls[0]!.body).toEqual({ name: CONTENT.name, markdown_description: CONTENT.markdownDescription });
  });
});

describe('closeTask', () => {
  const list = (...statuses: { status: string; type: string }[]) => json({ id: '901', name: 'Sprint 12', statuses });

  test('đọc trạng thái của List rồi PUT task chỉ với tên trạng thái loại closed', async () => {
    const { client, calls } = setup(
      list({ status: 'to do', type: 'open' }, { status: 'shipped', type: 'done' }, { status: 'Hoàn tất', type: 'closed' }),
      json(TASK),
    );
    expect(await client.closeTask('86abc', '901')).toEqual({ ok: true, value: null });
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ['GET', 'https://api.clickup.com/api/v2/list/901', undefined],
      ['PUT', 'https://api.clickup.com/api/v2/task/86abc', { status: 'Hoàn tất' }],
    ]);
  });

  test('List không có trạng thái loại closed: failed, không ghi task', async () => {
    const { client, calls } = setup(list({ status: 'to do', type: 'open' }));
    expect(await client.closeTask('86abc', '901')).toMatchObject({ ok: false, kind: 'failed' });
    expect(calls).toHaveLength(1);
  });

  test('task không còn: notFound', async () => {
    const { client } = setup(list({ status: 'Closed', type: 'closed' }), json({ err: 'Task not found' }, 404));
    expect(await client.closeTask('86abc', '901')).toMatchObject({ ok: false, kind: 'notFound' });
  });
});

describe('lỗi', () => {
  test('429: chờ tới X-RateLimit-Reset rồi gọi lại', async () => {
    const reset = String(NOW.getTime() / 1000 + 12);
    const { client, calls, sleeps } = setup(json({ err: 'Rate limit reached' }, 429, { 'X-RateLimit-Reset': reset }), json(TASK));
    expect(await client.updateTask('86abc', CONTENT, null)).toEqual({ ok: true, value: { id: '86abc', url: TASK.url, assignees: [] } });
    expect(sleeps).toEqual([12_000]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual(calls[0]!.body);
  });

  test('429 mãi: thôi sau vài lần, trả failed', async () => {
    const limited = json({ err: 'Rate limit reached' }, 429, { 'X-RateLimit-Reset': String(NOW.getTime() / 1000 + 1) });
    const { client, calls } = setup(...Array.from({ length: 10 }, () => limited));
    const result = await client.listLists('901');
    expect(result).toMatchObject({ ok: false, kind: 'failed' });
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.length).toBeLessThan(10);
  });

  test.each([
    ['listLists', (c: ReturnType<typeof createClickUpClient>) => c.listLists('901')],
    ['createTask', (c: ReturnType<typeof createClickUpClient>) => c.createTask('901', CONTENT, null)],
    ['updateTask', (c: ReturnType<typeof createClickUpClient>) => c.updateTask('86abc', CONTENT, null)],
    ['closeTask', (c: ReturnType<typeof createClickUpClient>) => c.closeTask('86abc', '901')],
  ])('%s: 401 là auth, 404 là notFound, 500 là failed; lỗi không lộ token', async (_name, call) => {
    const { client } = setup(
      json({ err: `Token invalid ${TOKEN}`, ECODE: 'OAUTH_025' }, 401),
      json({ err: 'Task not found', ECODE: 'ITEM_013' }, 404),
      json({ err: 'boom' }, 500),
    );
    const results = [await call(client), await call(client), await call(client)];
    expect(results.map((r) => (r.ok ? 'ok' : r.kind))).toEqual(['auth', 'notFound', 'failed']);
    for (const r of results) expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  test('lỗi mạng: failed', async () => {
    const { client } = setup(() => {
      throw new TypeError('fetch failed');
    });
    const result = await client.listLists('901');
    expect(result).toMatchObject({ ok: false, kind: 'failed' });
    expect(result).not.toHaveProperty('status');
  });

  test('ClickUp trả lời bằng mã lỗi: lỗi kèm mã HTTP', async () => {
    const { client } = setup(json({ err: 'Assignee invalid' }, 400), json({ err: 'boom' }, 500));
    expect(await client.createTask('901', CONTENT, '183')).toMatchObject({ ok: false, kind: 'failed', status: 400 });
    expect(await client.updateTask('86abc', CONTENT, '183')).toMatchObject({ ok: false, kind: 'failed', status: 500 });
  });
});
