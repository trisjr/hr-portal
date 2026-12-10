import { describe, expect, test } from 'vitest';
import type { Database } from '../data/postgres/db.js';
import { PgNotificationRepo } from '../data/postgres/notification-repo.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import type { BotLogger } from '../bot/deps.js';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { parseLocalDate } from '../shared/time.js';
import { createDispatcher, MAX_ATTEMPTS, retryDelayMs } from './dispatcher.js';
import type { FlowClient, FlowResult } from './flow-client.js';

const T0 = new Date('2026-12-07T01:00:00Z');
const MIN = 60_000;
const card = { type: 'AdaptiveCard' };

type Handler = (key: string) => FlowResult | Promise<FlowResult>;

/**
 * Flow giả: ghi lại key theo thứ tự gọi (`calls`) và từng lời gọi đầy đủ (`requests`), đếm số lời gọi song song tối đa.
 * Post thành công trả `messageId = 'MSG-<key>'` cho thẻ group.
 */
function fakeFlow(handler: Handler = () => ({ ok: true })) {
  const calls: string[] = [];
  const requests: { action: 'post' | 'update'; key: string; recipient: string; target?: string; messageId?: string; card: unknown }[] = [];
  let active = 0;
  let maxActive = 0;
  const run = async (key: string) => {
    calls.push(key);
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      await Promise.resolve();
      return await handler(key);
    } finally {
      active--;
    }
  };
  const flow: FlowClient = {
    async post(n) {
      requests.push({ action: 'post', key: n.key, recipient: n.recipient, target: n.target, card: n.card });
      const r = await run(n.key);
      return r.ok ? { ok: true, messageId: n.target === 'group' ? `MSG-${n.key}` : null } : r;
    },
    async update(n) {
      requests.push({ action: 'update', key: n.key, recipient: n.recipient, messageId: n.messageId, card: n.card });
      return run(n.key);
    },
  };
  return { flow, calls, requests, maxActive: () => maxActive };
}

const fail: FlowResult = { ok: false, retryable: true, throttled: false, retryAfterMs: null, error: '502 lỗi' };
const tooMany = (ms: number | null): FlowResult => ({ ok: false, retryable: true, throttled: true, retryAfterMs: ms, error: '429' });

async function setup(flows: FlowClient[], existing?: Database, clock = new FakeClock(T0)) {
  const db = existing ?? (await openTestDatabase());
  const repo = new PgNotificationRepo(db, clock);
  const errors: unknown[] = [];
  const logger: BotLogger = { info: () => {}, error: (msg, meta) => errors.push({ msg, meta }) };
  const dispatcher = createDispatcher({ outbox: repo, flows, clock, logger });
  const row = async (key: string) =>
    (
      await db.query<{ status: string; attempts: number; error: string | null }>(
        'SELECT status, attempts, error FROM notifications WHERE key = $1',
        [key],
      )
    ).rows[0]!;
  const add = async (n: number, prefix = 'N') => {
    for (let i = 1; i <= n; i++) {
      await repo.enqueue({ key: prefix + i, recipient: 'a@x.com', kind: 'CHECK_IN', target: 'user', workDate: parseLocalDate('2026-12-07'), card });
      clock.advance(1);
    }
  };
  return { db, clock, repo, dispatcher, row, add, errors };
}

describe('retryDelayMs', () => {
  test('2, 4, 8, 16 phút', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([2, 4, 8, 16].map((m) => m * MIN));
  });
});

describe('createDispatcher', () => {
  test('(a) 12 thông báo được gửi hết, tối đa 5 lời gọi song song', async () => {
    const f = fakeFlow();
    const { dispatcher, add, row } = await setup([f.flow]);
    await add(12);
    expect(await dispatcher.drain()).toEqual({ sent: 12, failed: 0, deferred: false });
    expect(f.calls).toHaveLength(12);
    expect(f.maxActive()).toBe(5);
    expect((await row('N12')).status).toBe('SENT');
  });

  test('(b) LOGIN_LINK vào sau cùng được gọi đầu tiên', async () => {
    const f = fakeFlow();
    const { dispatcher, add, repo } = await setup([f.flow]);
    await add(7);
    await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
    await dispatcher.drain();
    expect(f.calls[0]).toBe('L1');
  });

  test('(c) flow lỗi mãi: mỗi mốc 2, 4, 8, 16 phút thử một lần, sau lần thứ năm là Lỗi', async () => {
    const f = fakeFlow(() => fail);
    const { dispatcher, add, row, clock } = await setup([f.flow]);
    await add(1);
    expect(await dispatcher.drain()).toEqual({ sent: 0, failed: 1, deferred: false });
    expect(f.calls).toHaveLength(1);
    expect(await row('N1')).toMatchObject({ status: 'QUEUED', attempts: 1 });
    await dispatcher.drain();
    expect(f.calls).toHaveLength(1);
    for (const [i, m] of [2, 4, 8, 16].entries()) {
      clock.advance(m * MIN - 1);
      await dispatcher.drain();
      expect(f.calls).toHaveLength(i + 1);
      clock.advance(1);
      await dispatcher.drain();
      expect(f.calls).toHaveLength(i + 2);
    }
    expect(await row('N1')).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS, error: '502 lỗi' });
    clock.advance(60 * MIN);
    await dispatcher.drain();
    expect(f.calls).toHaveLength(5);
  });

  test('(c2) lỗi 3 lần rồi ok: Đã gửi ở mốc thứ tư', async () => {
    let n = 0;
    const f = fakeFlow(() => (++n <= 3 ? fail : { ok: true }));
    const { dispatcher, add, row, clock } = await setup([f.flow]);
    await add(1);
    await dispatcher.drain();
    for (const m of [2, 4, 8]) {
      clock.advance(m * MIN);
      await dispatcher.drain();
    }
    expect(await row('N1')).toMatchObject({ status: 'SENT', attempts: 3 });
    expect(f.calls).toHaveLength(4);
  });

  test('(d) LOGIN_LINK quá 10 phút không gọi flow và thành Lỗi Hết hạn', async () => {
    const f = fakeFlow();
    const { dispatcher, repo, row, clock } = await setup([f.flow]);
    await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
    await repo.enqueueLoginLink({ key: 'L2', recipient: 'b@x.com', card });
    clock.advance(10 * MIN);
    await repo.enqueueLoginLink({ key: 'L3', recipient: 'c@x.com', card });
    clock.advance(1);
    await dispatcher.drain();
    expect(f.calls).toEqual(['L3']);
    expect(await row('L1')).toMatchObject({ status: 'FAILED', error: 'Hết hạn' });
    expect((await row('L3')).status).toBe('SENT');
  });

  test('(d2) LOGIN_LINK đúng 10 phút vẫn được gửi', async () => {
    const f = fakeFlow();
    const { dispatcher, repo, row, clock } = await setup([f.flow]);
    await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
    clock.advance(10 * MIN);
    await dispatcher.drain();
    expect((await row('L1')).status).toBe('SENT');
  });

  test('(e) một bản flow trả 429: dừng tới Retry-After, dòng còn lại giữ nguyên', async () => {
    let n = 0;
    const f = fakeFlow(() => (++n === 3 ? tooMany(30_000) : { ok: true }));
    const { dispatcher, add, row, clock } = await setup([f.flow]);
    await add(8);
    const r = await dispatcher.drain();
    expect(r.deferred).toBe(true);
    expect(r.sent).toBe(4);
    expect(f.calls).toHaveLength(5);
    expect(await row('N3')).toMatchObject({ status: 'QUEUED', attempts: 0 });
    for (const k of ['N6', 'N7', 'N8']) expect(await row(k)).toMatchObject({ status: 'QUEUED', attempts: 0 });

    clock.advance(29_999);
    dispatcher.kick();
    expect(await dispatcher.drain()).toEqual({ sent: 0, failed: 0, deferred: true });
    expect(f.calls).toHaveLength(5);

    clock.advance(1);
    expect(await dispatcher.drain()).toEqual({ sent: 4, failed: 0, deferred: false });
    expect(await row('N3')).toMatchObject({ status: 'SENT', attempts: 0 });
  });

  test('(e) 429 không có Retry-After thì dừng 60 giây', async () => {
    let n = 0;
    const f = fakeFlow(() => (++n === 1 ? tooMany(null) : { ok: true }));
    const { dispatcher, add, clock } = await setup([f.flow]);
    await add(1);
    expect((await dispatcher.drain()).deferred).toBe(true);
    clock.advance(59_999);
    await dispatcher.drain();
    expect(f.calls).toHaveLength(1);
    clock.advance(1);
    expect((await dispatcher.drain()).sent).toBe(1);
  });

  test('429 với Retry-After 0 vẫn nghỉ ít nhất 1 giây', async () => {
    let n = 0;
    const f = fakeFlow(() => (++n === 1 ? tooMany(0) : { ok: true }));
    const { dispatcher, add, clock } = await setup([f.flow]);
    await add(1);
    expect((await dispatcher.drain()).deferred).toBe(true);
    expect(f.calls).toHaveLength(1);
    clock.advance(1_000);
    expect((await dispatcher.drain()).sent).toBe(1);
  });

  test('(e3) hai bản flow chia vòng tròn: mỗi bản 5 lời gọi', async () => {
    const a = fakeFlow();
    const b = fakeFlow();
    const { dispatcher, add } = await setup([a.flow, b.flow]);
    await add(10);
    expect(await dispatcher.drain()).toEqual({ sent: 10, failed: 0, deferred: false });
    expect(a.calls).toHaveLength(5);
    expect(b.calls).toHaveLength(5);
  });

  test('(e3) A trả 429: dòng đó gửi qua B trong cùng lượt, A nghỉ 30 giây', async () => {
    let first = true;
    const a = fakeFlow(() => {
      if (first) {
        first = false;
        return tooMany(30_000);
      }
      return { ok: true };
    });
    const b = fakeFlow();
    const { dispatcher, add, row, clock } = await setup([a.flow, b.flow]);
    await add(10);
    expect(await dispatcher.drain()).toEqual({ sent: 10, failed: 0, deferred: false });
    expect(await row('N1')).toMatchObject({ status: 'SENT', attempts: 0 });
    expect(b.calls).toContain('N1');
    const aCalls = a.calls.length;

    await add(4, 'M');
    clock.advance(29_000);
    await dispatcher.drain();
    expect(a.calls).toHaveLength(aCalls);

    await add(4, 'P');
    clock.advance(1_000);
    await dispatcher.drain();
    expect(a.calls.length).toBeGreaterThan(aCalls);
  });

  test('(e3) cả A và B trả 429 thì deferred', async () => {
    const a = fakeFlow(() => tooMany(30_000));
    const b = fakeFlow(() => tooMany(30_000));
    const { dispatcher, add, row } = await setup([a.flow, b.flow]);
    await add(3);
    const r = await dispatcher.drain();
    expect(r).toMatchObject({ sent: 0, failed: 0, deferred: true });
    for (const k of ['N1', 'N2', 'N3']) expect(await row(k)).toMatchObject({ status: 'QUEUED', attempts: 0 });
  });

  test('(e2) 202: Lỗi ngay với attempts 1, không gọi lại', async () => {
    const f = fakeFlow(() => ({ ok: false, retryable: false, throttled: false, retryAfterMs: null, error: 'Flow trả 202' }));
    const { dispatcher, add, row, clock } = await setup([f.flow]);
    await add(1);
    await dispatcher.drain();
    expect(await row('N1')).toMatchObject({ status: 'FAILED', attempts: 1 });
    clock.advance(60 * MIN);
    await dispatcher.drain();
    expect(f.calls).toHaveLength(1);
  });

  test('(f) hai drain chồng nhau chỉ gọi flow một lần cho mỗi dòng', async () => {
    const f = fakeFlow();
    const { dispatcher, add } = await setup([f.flow]);
    await add(7);
    await Promise.all([dispatcher.drain(), dispatcher.drain()]);
    expect(f.calls.sort()).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7'].sort());
  });

  test('(f2) kick giữa lúc đang chạy: lượt đó resolve sau khi link mới đã gửi', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = fakeFlow(async (key) => {
      if (key === 'N1') await gate;
      return { ok: true };
    });
    const { dispatcher, add, repo, row } = await setup([f.flow]);
    await add(1);
    const running = dispatcher.drain();
    await new Promise((r) => setTimeout(r, 0));
    expect(f.calls).toEqual(['N1']);
    await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
    dispatcher.kick();
    release();
    await running;
    expect((await row('L1')).status).toBe('SENT');
  });

  test('(g) dispatcher mới trên cùng DB gửi dòng Chờ gửi còn sót', async () => {
    const first = await setup([fakeFlow(() => fail).flow]);
    await first.add(2);
    await first.dispatcher.stop();
    const f = fakeFlow();
    const second = await setup([f.flow], first.db, first.clock);
    expect((await second.dispatcher.drain()).sent).toBe(2);
    expect(f.calls).toEqual(['N1', 'N2']);
  });

  test('thẻ Nhóm Admin: post lần đầu vào group, sau replaceCard thì update đúng tin đó với thẻ mới', async () => {
    const f = fakeFlow();
    const { dispatcher, repo, row } = await setup([f.flow]);
    const workDate = parseLocalDate('2026-12-07');
    await repo.enqueue({ key: 'G1', recipient: '19:abc@thread.v2', kind: 'APPROVAL', target: 'group', workDate, card });
    expect(await dispatcher.drain()).toMatchObject({ sent: 1 });
    const updated = { type: 'AdaptiveCard', body: ['Accepted by Ngọc at 09:12'] };
    await repo.replaceCard('G1', updated);
    expect(await dispatcher.drain()).toMatchObject({ sent: 1 });
    expect(f.requests).toEqual([
      { action: 'post', key: 'G1', recipient: '19:abc@thread.v2', target: 'group', card },
      { action: 'update', key: 'G1', recipient: '19:abc@thread.v2', messageId: 'MSG-G1', card: updated },
    ]);
    expect(await row('G1')).toMatchObject({ status: 'SENT' });
  });

  test('post vào group mà flow không trả messageId: vẫn Đã gửi nhưng ghi lỗi', async () => {
    const flow: FlowClient = { post: () => Promise.resolve({ ok: true, messageId: null }), update: () => Promise.resolve({ ok: true }) };
    const { dispatcher, repo, row, errors } = await setup([flow]);
    await repo.enqueue({ key: 'G1', recipient: 'chat', kind: 'APPROVAL', target: 'group', workDate: parseLocalDate('2026-12-07'), card });
    await repo.enqueue({ key: 'U1', recipient: 'a@x.com', kind: 'CHECK_IN', target: 'user', workDate: parseLocalDate('2026-12-07'), card });
    await dispatcher.drain();
    expect(await row('G1')).toMatchObject({ status: 'SENT' });
    expect(errors).toEqual([expect.objectContaining({ meta: { key: 'G1' } })]);
  });

  test('update bị 429: dòng giữ Chờ gửi, không tính lần thử, gửi lại sau Retry-After', async () => {
    let n = 0;
    const f = fakeFlow(() => (++n === 2 ? tooMany(10_000) : { ok: true }));
    const { dispatcher, repo, row, clock } = await setup([f.flow]);
    await repo.enqueue({ key: 'G1', recipient: 'chat', kind: 'APPROVAL', target: 'group', workDate: parseLocalDate('2026-12-07'), card });
    await dispatcher.drain();
    await repo.replaceCard('G1', card);
    expect((await dispatcher.drain()).deferred).toBe(true);
    expect(await row('G1')).toMatchObject({ status: 'QUEUED', attempts: 0 });
    clock.advance(10_000);
    await dispatcher.drain();
    expect(f.requests.map((r) => r.action)).toEqual(['post', 'update', 'update']);
    expect(await row('G1')).toMatchObject({ status: 'SENT' });
  });

  test('kick log lỗi khi drain ném', async () => {
    const db = await openTestDatabase();
    const s = await setup([fakeFlow().flow], db);
    await s.add(1);
    await db.close();
    s.dispatcher.kick();
    await new Promise((r) => setTimeout(r, 10));
    expect(s.errors).toHaveLength(1);
  });
});
