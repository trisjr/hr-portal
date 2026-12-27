import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OverviewDto, PersonalAccessTokenCreatedDto } from '@hr-portal/contract';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { listOf } from '../../tests/uat/support.js';
import { vn } from '../bot/testing/fixtures.js';
import type { Database } from '../data/postgres/db.js';
import { startFlow, startService } from '../notify/testing.js';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { hashPersonalAccessToken } from '../shared/model/personal-access-token.js';
import { parseLocalDate } from '../shared/time.js';
import { loadReport } from '../site/reports.js';
import { postForm, sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { connectMcp } from './testing.js';

const D = parseLocalDate('2026-12-08');
const MIN = 60_000;
const AN = 'tnm001@tenomad.test';
const BINH = 'tnm002@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const PEOPLE = [
  { personnelId: 'TNM001', fullName: 'Nguyễn Văn An', email: AN, shortName: 'AnNV' },
  { personnelId: 'TNM002', fullName: 'Trần Thị Bình', email: BINH, shortName: 'BinhTT' },
  { personnelId: 'TNM003', fullName: 'Lê Đã Nghỉ', email: 'tnm003@tenomad.test', shortName: 'NghiL', active: false, endDate: D },
  { personnelId: 'TNM004', fullName: 'Phạm Không Email', email: '', shortName: 'NoMail' },
  { personnelId: 'TNM020', fullName: 'Hoàng Admin', email: ADMIN, shortName: 'Admin', role: 'Admin' as const },
];
const MESSAGE = { person: 'BinhTT', title: 'Tiến độ sprint', content: 'Đã xong phần đăng nhập.', requestId: 'req-1' };

interface ToolResult {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: { status: string; message?: string };
}

/** Service thật trên PGlite, flow giả (`flow: null`: chưa cấu hình flow) và client MCP. */
async function setup(o: { flow?: null; adminChatId?: string } = {}) {
  const flow = await startFlow();
  onTestFinished(flow.close);
  const clock = new FakeClock(vn(D, '09:00'));
  const start = async (db?: Database) => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-portal-tin-agent-'));
    const s = await startService({ dir, flowUrl: o.flow === null ? null : flow.url, clock, people: PEOPLE, adminChatId: o.adminChatId, db });
    if (!db) onTestFinished(() => s.pg.db.close());
    onTestFinished(s.stop);
    return s;
  };
  const s = await start();

  const api = async (method: string, target: string, upn: string, body?: unknown) =>
    s.app.request(target, {
      method,
      headers: { Cookie: await sessionCookie(s.service.siteDeps, upn), Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const createToken = async (upn: string, canSendMessages = true) => {
    const res = await api('POST', '/api/personal-tokens', upn, { name: 'Laptop', days: 30, canSendMessages });
    return (await res.json()) as PersonalAccessTokenCreatedDto;
  };
  /** Client của một token mới của `upn`; `send` gửi `MESSAGE` với các trường trong `over` thay vào. */
  const agent = async (upn: string, on = s) => {
    const token = await createToken(upn);
    const { client } = await connectMcp(on.app, token.secret);
    const send = async (over: Record<string, unknown> = {}) =>
      (await client.callTool({ name: 'send_teams_message', arguments: { ...MESSAGE, ...over } })) as ToolResult;
    return { client, send, ...token };
  };
  /** Chờ dispatcher gửi hết (kể cả lượt `kick` đang chạy), trả các lượt gọi flow. */
  const delivered = async () => {
    await s.service.dispatcher.drain();
    return flow.calls.map((c) => c.body);
  };
  const stored = async () =>
    (
      await s.pg.db.query<{ key: string; sender_id: string; token_id: string; status: string }>(
        "SELECT key, sender_id, token_id, status FROM notifications WHERE kind = 'AGENT_MESSAGE' ORDER BY created_at, key",
      )
    ).rows;
  return { flow, clock, s, start, api, createToken, agent, delivered, stored };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Lượt gọi bị từ chối với lời báo khớp `message`, không lưu, không gửi gì, không ghi log. */
async function expectRefused(t: Setup, result: Promise<ToolResult>, message: RegExp) {
  const before = (await t.stored()).length;
  const logs = t.s.logs.length;
  const r = await result;
  expect(r.isError).toBe(true);
  expect(r.content[0]!.text).toMatch(message);
  expect(await t.stored()).toHaveLength(before);
  expect(await t.delivered()).toHaveLength(before);
  expect(t.s.logs).toHaveLength(logs);
}

const status = (r: ToolResult) => r.structuredContent?.status;

describe('quyền gọi send_teams_message', () => {
  test('token có quyền thấy 6 tool và tool đòi người dùng xác nhận; token không có quyền thấy 5 tool, gọi thẳng bị từ chối', async () => {
    const t = await setup();
    const { client } = await t.agent(AN);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(6);
    const tool = tools.find((x) => x.name === 'send_teams_message')!;
    expect(tool._meta).toMatchObject({ 'anthropic/requiresUserInteraction': true });
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: true });

    const plain = await connectMcp(t.s.app, (await t.createToken(AN, false)).secret);
    expect((await plain.client.listTools()).tools.map((x) => x.name)).toEqual(tools.map((x) => x.name).filter((n) => n !== 'send_teams_message'));
    const call = plain.client.callTool({ name: 'send_teams_message', arguments: MESSAGE }).then((r) => {
      if (r.isError) throw new Error('isError');
    });
    await expect(call).rejects.toThrow();
    expect(await t.stored()).toEqual([]);
    expect(await t.delivered()).toEqual([]);
  });

  test('người gửi không còn Active: 401, không gửi gì', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    await t.s.pg.db.query("UPDATE employees SET active = false WHERE personnel_id = 'TNM001'");
    await expect(send()).rejects.toThrow();
    expect(await t.stored()).toEqual([]);
    expect(await t.delivered()).toEqual([]);
  });
});

describe('người nhận 1-1', () => {
  test('khớp email hay Tên ngắn không phân biệt hoa thường, gửi cho chính mình được: flow nhận tin 1-1 tới email người đó', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    for (const [i, person] of ['TNM002@Tenomad.test', ' binhtt ', 'AnNV'].entries()) {
      expect(status(await send({ person, requestId: `r${i}` })), person).toBe('queued');
      await t.s.service.dispatcher.drain();
    }
    expect((await t.delivered()).map((c) => [c.kind, c.target, c.recipient])).toEqual([
      ['AGENT_MESSAGE', 'user', BINH],
      ['AGENT_MESSAGE', 'user', BINH],
      ['AGENT_MESSAGE', 'user', AN],
    ]);
  });

  test('người lạ, đã nghỉ, không có email, rỗng hoặc thiếu person: từ chối, không gợi ý tên ai', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    for (const person of ['ai-do', 'Bình', 'NghiL', 'tnm003@tenomad.test', 'NoMail', '   ']) {
      await expectRefused(t, send({ person }), /^(No single active person with an email matches person|Send exactly one of project)/);
      const { content } = await send({ person });
      expect(content[0]!.text).not.toMatch(/BinhTT|Trần|Nghỉ|tenomad/);
    }
    await expectRefused(t, send({ person: undefined }), /Send exactly one of project/);
  });
});

describe('Nhóm dự án (#328)', () => {
  const CHAT = '19:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@thread.v2';
  const CHAT_2 = '19:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb@thread.v2';
  /** Dự án có mã `code`, thêm thẳng vào kho (không qua kiểm Nhóm Admin của trang dự án). */
  const addProject = async (t: Setup, code: string | null, chatId: string | null) => {
    const p = await t.s.pg.repos.logworkProjects.add(`Dự án ${code ?? 'không mã'}`, { code, chatId });
    if (typeof p === 'string') throw new Error(p);
    return p;
  };
  const toProject = (project: string, over: Record<string, unknown> = {}) => ({ project, person: undefined, ...over });

  test('project khớp mã không phân biệt hoa thường: flow nhận tin group tới đúng nhóm; hai dự án chung nhóm đều gửi được', async () => {
    const t = await setup();
    await addProject(t, 'WEB', CHAT);
    await addProject(t, 'APP', CHAT);
    const { send } = await t.agent(AN);
    expect(status(await send(toProject(' web ')))).toBe('queued');
    await t.s.service.dispatcher.drain();
    expect(status(await send(toProject('APP', { requestId: 'req-2' })))).toBe('queued');
    const calls = await t.delivered();
    expect(calls.map((c) => [c.kind, c.target, c.recipient])).toEqual([
      ['AGENT_MESSAGE', 'group', CHAT],
      ['AGENT_MESSAGE', 'group', CHAT],
    ]);
    expect(calls[0]!.card.body.at(-1)!.text).toBe('Sent by Nguyễn Văn An via AI agent');
    expect(t.s.logs.map((l) => l.meta)).toEqual([expect.objectContaining({ target: 'group' }), expect.objectContaining({ target: 'group' })]);
    expect(JSON.stringify(t.s.logs)).not.toContain(CHAT);
  });

  test('gửi cả project lẫn person, hoặc không gửi gì: từ chối', async () => {
    const t = await setup();
    await addProject(t, 'WEB', CHAT);
    const { send } = await t.agent(AN);
    await expectRefused(t, send({ project: 'WEB' }), /exactly one of project .* or person/);
    await expectRefused(t, send(toProject('  ')), /exactly one of project .* or person/);
  });

  test('mã lạ, dự án ngừng dùng, chưa có nhóm, nhóm là Nhóm Admin: mỗi trường hợp một lời báo riêng', async () => {
    const t = await setup({ adminChatId: CHAT_2 });
    const old = await addProject(t, 'OLD', CHAT);
    await t.s.pg.repos.logworkProjects.update(old.id, { active: false });
    await addProject(t, 'NOCHAT', null);
    await addProject(t, 'ADM', CHAT_2);
    const { send } = await t.agent(AN);
    await expectRefused(t, send(toProject('LA')), /No project has this code/);
    await expectRefused(t, send(toProject('Dự án NOCHAT')), /No project has this code/);
    await expectRefused(t, send(toProject('OLD')), /no longer active/);
    await expectRefused(t, send(toProject('NOCHAT')), /has no Teams group chat/);
    await expectRefused(t, send(toProject('ADM')), /Admin chat/);
  });

  test('gọi lại vẫn trả trạng thái khi dự án đổi nhóm, bỏ nhóm hay ngừng dùng; cùng requestId cho dự án khác: từ chối', async () => {
    const t = await setup();
    const web = await addProject(t, 'WEB', CHAT);
    await addProject(t, 'APP', CHAT);
    const { send } = await t.agent(AN);
    await send(toProject('WEB'));
    await t.s.service.dispatcher.drain();
    for (const patch of [{ chatId: CHAT_2 }, { chatId: null }, { active: false }]) {
      await t.s.pg.repos.logworkProjects.update(web.id, patch);
      expect(status(await send(toProject('WEB'))), JSON.stringify(patch)).toBe('sent');
    }
    await expectRefused(t, send(toProject('APP')), /already used for a different message/);
    await expectRefused(t, send(), /already used for a different message/);
    expect(await t.delivered()).toHaveLength(1);
  });

  test('get_logwork_context nói dự án nào có nhóm, không trả ID; không dự án nào có mã thì danh sách rỗng', async () => {
    const t = await setup();
    await addProject(t, null, CHAT);
    const { client } = await t.agent(AN);
    const context = async () => (await client.callTool({ name: 'get_logwork_context', arguments: {} })) as unknown as { structuredContent: { projects: object[] } };
    expect((await context()).structuredContent.projects).toEqual([]);
    await addProject(t, 'WEB', CHAT);
    await addProject(t, 'APP', null);
    const result = await context();
    expect(result.structuredContent.projects).toEqual([
      { code: 'WEB', name: 'Dự án WEB', description: null, hasChat: true },
      { code: 'APP', name: 'Dự án APP', description: null, hasChat: false },
    ]);
    expect(JSON.stringify(result)).not.toContain('thread.v2');
  });

  test('tin vào nhóm gửi lỗi hiện trong báo cáo ngày Admin như tin 1-1', async () => {
    const t = await setup();
    await addProject(t, 'WEB', CHAT);
    const { send } = await t.agent(AN);
    t.flow.reply.status = 202;
    await send(toProject('WEB'));
    await t.s.service.dispatcher.drain();
    const doc = await loadReport(t.s.service.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: D });
    expect(listOf(doc, 'Failed Notifications')).toEqual([expect.stringContaining(`${CHAT}: Agent message`)]);
  });
});

describe('nội dung và thẻ', () => {
  test('thẻ có dòng tiêu đề chung, tiêu đề, nội dung và dòng người gửi; không có link thì không có nút', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    await send({ title: '  Tiến độ sprint  ', content: '  **Xong** đăng nhập\nCòn lại:\n- báo cáo\n- xuất Excel\nCảm ơn.  ' });
    const [call] = await t.delivered();
    expect(call!.card.body.map((b) => b.text)).toEqual([
      '[HR PORTAL - TENOMAD]',
      'Tiến độ sprint',
      // Teams chỉ xuống dòng bằng `\n` trong danh sách, chỗ khác cần `\n\n`.
      '**Xong** đăng nhập\n\nCòn lại:\n\n- báo cáo\n- xuất Excel\n\nCảm ơn.',
      'Sent by Nguyễn Văn An via AI agent',
    ]);
    expect(call!.card.actions).toEqual([]);
  });

  test('có link: đúng một nút ghi tên miền thật của link; link không phải http, https bị từ chối', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    await send({ link: 'https://github.com/a/b/pull/1' });
    await send({ link: 'http://github.com@evil.example/x', requestId: 'req-2' });
    expect((await t.delivered()).map((c) => c.card.actions)).toEqual([
      [{ type: 'Action.OpenUrl', title: 'Open github.com', url: 'https://github.com/a/b/pull/1' }],
      [{ type: 'Action.OpenUrl', title: 'Open evil.example', url: 'http://github.com@evil.example/x' }],
    ]);
    for (const link of ['javascript:alert(1)', 'ftp://a.b/c', 'github.com/a', '']) {
      await expectRefused(t, send({ link, requestId: 'req-3' }), /link must be one http or https URL/);
    }
  });

  test('tiêu đề 100 và nội dung 2.000 ký tự được nhận; dài hơn hoặc rỗng sau khi cắt khoảng trắng bị từ chối', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    expect(status(await send({ title: ` ${'t'.repeat(100)} `, content: ` ${'c'.repeat(2000)} ` }))).toBe('queued');
    await t.s.service.dispatcher.drain();
    for (const title of ['  ', 't'.repeat(101)]) await expectRefused(t, send({ title, requestId: 'x' }), /title must be 1 to 100/);
    for (const content of [' \n ', 'c'.repeat(2001)]) await expectRefused(t, send({ content, requestId: 'x' }), /content must be 1 to 2000/);
  });

  test('link và ảnh Markdown trong tiêu đề hay nội dung bị từ chối; URL trần, ngoặc vuông thường thì được', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    for (const text of ['Xem [PR](https://evil.example)', '![ảnh](https://a.b/c.png)', '[PR][1]\n\n[1]: https://evil.example', '[1]: //evil.example']) {
      await expectRefused(t, send({ content: text, requestId: 'x' }), /must not contain Markdown links or images/);
      await expectRefused(t, send({ title: text, requestId: 'x' }), /must not contain Markdown links or images/);
    }
    expect(status(await send({ content: 'Xem https://github.com/a/b [gấp] (hôm nay)' }))).toBe('queued');
  });
});

describe('gọi lại và trạng thái', () => {
  test('gọi lại cùng tin không gửi thêm và trả queued, sent; failed kèm lời báo ngắn, không có lỗi thô của flow', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    t.flow.reply.status = 500;
    t.flow.reply.body = 'InternalFlowError xyz';
    expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } });
    await t.s.service.dispatcher.drain();
    expect(status(await send())).toBe('queued');
    t.flow.reply.status = 200;
    t.clock.advance(2 * MIN);
    await t.s.service.dispatcher.drain();
    expect(status(await send({ person: 'BINHTT', title: ' Tiến độ sprint ' }))).toBe('sent');
    expect(t.flow.calls).toHaveLength(2);

    t.flow.reply.status = 202;
    await send({ requestId: 'req-2' });
    await t.s.service.dispatcher.drain();
    const failed = await send({ requestId: 'req-2' });
    expect(failed.isError).not.toBe(true);
    expect(failed.structuredContent).toEqual({ status: 'failed', message: expect.stringContaining('Teams did not accept') as string });
    expect(failed.content[0]!.text).not.toMatch(/202|Flow/);
    expect(await t.delivered()).toHaveLength(3);
  });

  test('cùng requestId mà khác người nhận, tiêu đề, nội dung hay link: từ chối; requestId rỗng: từ chối', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    await send();
    await t.s.service.dispatcher.drain();
    for (const over of [{ person: 'AnNV' }, { title: 'Khác' }, { content: 'Khác' }, { link: 'https://a.b' }]) {
      await expectRefused(t, send(over), /already used for a different message/);
    }
    await expectRefused(t, send({ requestId: '  ' }), /requestId must not be empty/);
  });

  test('gọi lại vẫn trả trạng thái khi người gửi đổi tên hoặc người nhận đã nghỉ', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    await send();
    await t.s.service.dispatcher.drain();
    await t.s.pg.db.query("UPDATE employees SET full_name = 'An Tên Mới' WHERE personnel_id = 'TNM001'");
    await t.s.pg.db.query("UPDATE employees SET active = false WHERE personnel_id = 'TNM002'");
    expect(status(await send())).toBe('sent');
    expect(await t.delivered()).toHaveLength(1);
  });

  test('hai người dùng cùng requestId: mỗi người một tin; một người dùng hai token thì vẫn là một tin', async () => {
    const t = await setup();
    const an = await t.agent(AN);
    const an2 = await t.agent(AN);
    const admin = await t.agent(ADMIN);
    expect([status(await an.send()), status(await admin.send()), status(await an2.send())]).toEqual(['queued', 'queued', expect.stringMatching(/queued|sent/)]);
    expect((await t.delivered()).map((c) => c.card.body.at(-1)!.text).sort()).toEqual([
      'Sent by Hoàng Admin via AI agent',
      'Sent by Nguyễn Văn An via AI agent',
    ]);
  });

  test('hai lượt giống hệt cùng lúc chỉ gửi một tin và chỉ ghi một dòng log', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    const results = await Promise.all([send(), send()]);
    for (const r of results) expect(status(r)).toMatch(/queued|sent/);
    expect(await t.delivered()).toHaveLength(1);
    expect(await t.stored()).toHaveLength(1);
    expect(t.s.logs).toHaveLength(1);
  });
});

describe('hạn mức 5 phút và thứ tự gửi (#329)', () => {
  /** Gửi `n` tin liên tiếp, requestId `<prefix><i>`; trả trạng thái từng lượt, `null` khi bị từ chối. */
  const sendMany = async (send: (over: Record<string, unknown>) => Promise<ToolResult>, prefix: string, n: number) => {
    const out: (string | null)[] = [];
    for (let i = 0; i < n; i++) out.push(status(await send({ requestId: `${prefix}${i}` })) ?? null);
    return out;
  };
  const queued = (n: number) => Array<string>(n).fill('queued');

  test('một người 5 tin mỗi 5 phút, tính chung mọi token và cả tin vào Nhóm dự án; tin thứ 6 bị từ chối, qua 5 phút gửi lại được', async () => {
    const t = await setup();
    await t.s.pg.repos.logworkProjects.add('Web', { code: 'WEB', chatId: '19:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@thread.v2' });
    const one = await t.agent(AN);
    const two = await t.agent(AN);
    expect(await sendMany(one.send, 'a', 2)).toEqual(queued(2));
    t.clock.advance(MIN);
    expect(await sendMany((over) => two.send({ ...over, project: 'WEB', person: undefined }), 'b', 3)).toEqual(queued(3));
    expect(await t.delivered()).toHaveLength(5);
    await expectRefused(t, two.send({ requestId: 'c' }), /this person has already sent 5 messages in the last 5 minutes\. Wait/);
    await expectRefused(t, one.send({ requestId: 'c' }), /this person has already sent 5/);

    // Hai tin đầu vừa đủ 5 phút: còn đúng hai chỗ, gửi lại bằng requestId đã bị từ chối được.
    t.clock.advance(4 * MIN - 1);
    await expectRefused(t, one.send({ requestId: 'c' }), /this person has already sent 5/);
    t.clock.advance(1);
    expect(await sendMany(one.send, 'c', 2)).toEqual(queued(2));
    await t.delivered();
    await expectRefused(t, one.send({ requestId: 'd' }), /this person has already sent 5/);
  });

  test('cả công ty 10 tin mỗi 5 phút: tin thứ 11 bị từ chối kể cả người chưa gửi tin nào', async () => {
    const t = await setup();
    expect(await sendMany((await t.agent(AN)).send, 'r', 5)).toEqual(queued(5));
    expect(await sendMany((await t.agent(BINH)).send, 'r', 5)).toEqual(queued(5));
    expect(await t.delivered()).toHaveLength(10);
    const admin = await t.agent(ADMIN);
    await expectRefused(t, admin.send(), /whole company has already sent 10 agent messages/);
    t.clock.advance(5 * MIN);
    expect(status(await admin.send())).toBe('queued');
  });

  test('lượt bị từ chối và lượt gọi lại không tính; đang hết hạn mức thì gọi lại vẫn trả trạng thái', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    for (let i = 0; i < 6; i++) await send({ person: 'ai-do', requestId: `x${i}` });
    expect(await sendMany(send, 'r', 4)).toEqual(queued(4));
    await t.delivered();
    for (let i = 0; i < 3; i++) expect(status(await send({ requestId: 'r0' }))).toBe('sent');
    expect(status(await send({ requestId: 'r4' }))).toBe('queued');
    await t.delivered();
    await expectRefused(t, send({ requestId: 'r5' }), /this person has already sent 5/);
    expect(status(await send({ requestId: 'r0' }))).toBe('sent');
  });

  test('hạn mức còn nguyên sau khi service khởi động lại', async () => {
    const t = await setup();
    const first = await t.agent(AN);
    expect(await sendMany(first.send, 'r', 5)).toEqual(queued(5));
    await t.delivered();
    await t.s.stop();
    const again = await t.start(t.s.pg.db);
    const { client } = await connectMcp(again.app, first.secret);
    const r = (await client.callTool({ name: 'send_teams_message', arguments: { ...MESSAGE, requestId: 'r5' } })) as ToolResult;
    expect(r).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('already sent 5') as string }] });
  });

  test('gọi cùng lúc không vượt hạn mức nào', async () => {
    const t = await setup();
    const agents = [await t.agent(AN), await t.agent(BINH), await t.agent(ADMIN)];
    const results = await Promise.all(agents.flatMap((a) => Array.from({ length: 7 }, (_, i) => a.send({ requestId: `r${i}` }))));
    expect(results.filter((r) => !r.isError)).toHaveLength(10);
    const rows = await t.stored();
    expect(rows).toHaveLength(10);
    for (const id of ['TNM001', 'TNM002', 'TNM020']) expect(rows.filter((r) => r.sender_id === id).length).toBeLessThanOrEqual(5);
    expect(await t.delivered()).toHaveLength(10);
  });

  test('thông báo của HR Portal và link đăng nhập đi trước Tin agent dù vào sau, không bị giới hạn và không tính vào hạn mức', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    const enqueue = (key: string) =>
      t.s.pg.repos.notifications.enqueue({ key, recipient: BINH, target: 'user', workDate: D, kind: 'CHECK_IN', card: {} });
    for (let i = 0; i < 12; i++) await enqueue(`TRUOC-${i}`);
    await t.delivered();
    // Flow báo 429: mọi thứ dồn lại trong hàng đợi, Tin agent vào trước.
    t.flow.reply.status = 429;
    expect(await sendMany(send, 'r', 5)).toEqual(queued(5));
    await t.s.service.dispatcher.drain();
    t.clock.advance(1000);
    for (let i = 0; i < 4; i++) await enqueue(`SAU-${i}`);
    await postForm(t.s.app, '/auth/request', { email: BINH, returnTo: '/' });
    await t.s.service.dispatcher.drain();
    t.flow.reply.status = 200;
    t.flow.calls.length = 0;
    t.clock.advance(MIN);
    const kinds = (await t.delivered()).map((c) => c.kind);
    // Dispatcher gửi mỗi lượt 5 tin song song, nên chỉ thứ tự giữa các lượt là chắc chắn.
    expect(kinds.slice(0, 5).sort()).toEqual(['CHECK_IN', 'CHECK_IN', 'CHECK_IN', 'CHECK_IN', 'LOGIN_LINK']);
    expect(kinds.slice(5)).toEqual(Array(5).fill('AGENT_MESSAGE'));
  });

  test('mô tả tool nói cả hai hạn mức', async () => {
    const t = await setup();
    const { client } = await t.agent(AN);
    const tool = (await client.listTools()).tools.find((x) => x.name === 'send_teams_message')!;
    expect(tool.description).toContain('5 messages per person and 10 for the whole company in any 5 minutes');
  });
});

describe('truy vết', () => {
  test('lưu người gửi và token; mỗi tin được nhận một dòng log, không có nội dung, token hay hash; gọi lại không ghi thêm', async () => {
    const t = await setup();
    const { send, token, secret } = await t.agent(AN);
    await send({ link: 'https://github.com/a' });
    await send({ link: 'https://github.com/a' });
    await t.s.service.dispatcher.drain();
    const [row] = await t.stored();
    expect(row).toMatchObject({ sender_id: 'TNM001', token_id: token.id, status: 'SENT' });
    expect(t.s.logs).toEqual([
      { message: 'Nhận Tin agent qua MCP', meta: { senderId: 'TNM001', target: 'user', key: row!.key, tokenId: token.id } },
    ]);
    const text = JSON.stringify(t.s.logs);
    for (const hidden of [MESSAGE.title, MESSAGE.content, 'github.com', secret, hashPersonalAccessToken(secret)]) expect(text).not.toContain(hidden);
  });

  test('tin lỗi hoặc chờ từ 15 phút hiện ở báo cáo ngày Admin và khối health của Overview là "Agent message", không kèm nội dung; không có thì không thêm gì', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    const failures = async () => {
      const doc = await loadReport(t.s.service.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: D });
      const overview = (await (await t.api('GET', '/api/overview', ADMIN)).json()) as OverviewDto;
      expect(JSON.stringify([doc, overview])).not.toContain(MESSAGE.content);
      return { report: listOf(doc, 'Failed Notifications'), health: overview.health!.notificationFailures };
    };
    await send();
    await t.s.service.dispatcher.drain();
    const none = await failures();
    expect(none.health).toEqual([]);
    expect(none.report.join()).not.toContain('Agent message');

    t.flow.reply.status = 202;
    await send({ requestId: 'loi' });
    await t.s.service.dispatcher.drain();
    t.flow.reply.status = 500;
    t.clock.advance(1000);
    await send({ requestId: 'cho', person: 'AnNV' });
    await t.s.service.dispatcher.drain();
    expect((await failures()).health).toHaveLength(1);
    t.clock.advance(15 * MIN);
    const { report, health } = await failures();
    expect(report).toEqual([expect.stringMatching(`^${BINH}: Agent message`), expect.stringMatching(`^${AN}: Agent message`)]);
    expect(health.map((h) => [h.recipient, h.type])).toEqual([[BINH, 'Agent message'], [AN, 'Agent message']]);
  });

  test('lượt gọi tính vào hạn mức 30 lượt ghi mỗi phút của token', async () => {
    const t = await setup();
    const { send } = await t.agent(AN);
    for (let i = 0; i < 30; i++) expect((await send({ person: 'ai-do' })).content[0]!.text).toMatch(/No single active person/);
    await expectRefused(t, send(), /Too many write calls/);
  });

  test('development chưa cấu hình flow: vẫn nhận, chỉ ghi log và coi như đã gửi', async () => {
    const t = await setup({ flow: null });
    const { send } = await t.agent(AN);
    expect(status(await send())).toBe('queued');
    await vi.waitFor(async () => expect(status(await send())).toBe('sent'));
    expect(t.flow.calls).toEqual([]);
    expect(JSON.stringify(t.s.logs)).not.toContain(MESSAGE.content);
  });
});
