import { expect, test } from 'vitest';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { parseLocalDate } from '../../shared/time.js';
import { openTestDatabase } from '../testing/pglite.js';
import { PgAgentMessageStore } from './agent-message-store.js';
import { PgNotificationRepo } from './notification-repo.js';

const d = parseLocalDate;
const T0 = new Date('2026-12-07T01:00:00Z');
const card = { type: 'AdaptiveCard', body: [{ type: 'TextBlock', text: 'x' }] };

async function setup() {
  const clock = new FakeClock(T0);
  const db = await openTestDatabase();
  const repo = new PgNotificationRepo(db, clock);
  const row = async (key: string) =>
    (
      await db.query<{ status: string; attempts: number; error: string | null; card: unknown }>(
        'SELECT status, attempts, error, card FROM notifications WHERE key = $1',
        [key],
      )
    ).rows[0]!;
  return { clock, db, repo, row };
}

const checkIn = (key: string, recipient = 'a@x.com') => ({
  key,
  recipient,
  kind: 'CHECK_IN' as const,
  target: 'user' as const,
  workDate: d('2026-12-07'),
  card,
});
const toGroup = (key: string) => ({ ...checkIn(key, '19:abc@thread.v2'), kind: 'APPROVAL' as const, target: 'group' as const });
const card2 = { type: 'AdaptiveCard', body: [{ type: 'TextBlock', text: 'Accepted by Ngọc at 09:12' }] };

test('listPending xếp LOGIN_LINK trước thông báo thường dù vào sau', async () => {
  const { clock, repo } = await setup();
  await repo.enqueue(checkIn('N1'));
  clock.advance(1_000);
  await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
  const got = await repo.listPending(5, clock.now());
  expect(got.map((n) => n.key)).toEqual(['L1', 'N1']);
  expect(got[0]).toEqual({
    key: 'L1', recipient: 'a@x.com', kind: 'LOGIN_LINK', target: 'user', card, attempts: 0, createdAt: clock.now(), messageId: null, revision: 0,
  });
  expect(await repo.listPending(1, clock.now())).toHaveLength(1);
});

test('listPending: LOGIN_LINK, thông báo của HR Portal, rồi Tin agent; trong mỗi nhóm cũ trước (#329)', async () => {
  const { clock, repo, db } = await setup();
  const messages = new PgAgentMessageStore(db, clock);
  const agentMessage = async (requestId: string) => {
    const input = { project: null, person: 'a', title: requestId, content: 'x', link: null };
    await messages.add({ senderId: 'TNM001', tokenId: '1', requestId, input, recipient: 'a@x.com', target: 'user', card: { requestId } });
  };
  const steps = [
    () => agentMessage('A1'),
    () => repo.enqueue(checkIn('N1')),
    () => agentMessage('A2'),
    () => repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card }),
    () => repo.enqueue(checkIn('N2')),
    () => repo.enqueueLoginLink({ key: 'L2', recipient: 'b@x.com', card }),
  ];
  for (const step of steps) {
    await step();
    clock.advance(1_000);
  }
  const got = await repo.listPending(10, clock.now());
  expect(got.map((n) => (n.kind === 'AGENT_MESSAGE' ? (n.card as { requestId: string }).requestId : n.key))).toEqual(['L1', 'L2', 'N1', 'N2', 'A1', 'A2']);
});

test('markAttemptFailed hẹn lại thì chờ tới mốc, null thì thành Lỗi', async () => {
  const { clock, repo, row } = await setup();
  await repo.enqueue(checkIn('N1'));
  const now = clock.now();
  const retryAt = new Date(now.getTime() + 120_000);
  await repo.markAttemptFailed('N1', 0, 'x', retryAt);
  expect(await row('N1')).toMatchObject({ status: 'QUEUED', attempts: 1, error: 'x' });
  expect(await repo.listPending(5, now)).toEqual([]);
  expect((await repo.listPending(5, retryAt)).map((n) => n.key)).toEqual(['N1']);

  await repo.markAttemptFailed('N1', 0, 'y', null);
  expect(await row('N1')).toMatchObject({ status: 'FAILED', attempts: 2, error: 'y' });
  expect(await repo.listPending(5, new Date('2030-01-01T00:00:00Z'))).toEqual([]);
});

test('LOGIN_LINK sau markSent không còn card; thông báo thường giữ card', async () => {
  const { repo, row } = await setup();
  await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
  await repo.enqueue(checkIn('N1'));
  await repo.markSent('L1', 0, null);
  await repo.markSent('N1', 0, null);
  expect(await row('L1')).toMatchObject({ status: 'SENT', card: null });
  expect((await row('N1')).card).not.toBeNull();
});

test('LOGIN_LINK thành Lỗi sau lần thử cuối thì không còn card', async () => {
  const { repo, row } = await setup();
  await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
  await repo.markAttemptFailed('L1', 0, 'hết lượt', null);
  expect(await row('L1')).toMatchObject({ status: 'FAILED', card: null });
});

test('listInRange không trả LOGIN_LINK', async () => {
  const { repo } = await setup();
  await repo.enqueue(checkIn('N1'));
  await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
  const got = await repo.listInRange(d('2026-12-07'), d('2026-12-07'));
  expect(got.map((n) => n.key)).toEqual(['N1']);
});

test('enqueue lại cùng key sau markAttemptFailed không đặt lại attempts', async () => {
  const { clock, repo, row } = await setup();
  await repo.enqueue(checkIn('N1'));
  await repo.markAttemptFailed('N1', 0, 'x', new Date(clock.now().getTime() + 60_000));
  await repo.enqueue(checkIn('N1'));
  expect(await row('N1')).toMatchObject({ status: 'QUEUED', attempts: 1, error: 'x' });
  expect(await repo.listPending(5, clock.now())).toEqual([]);
});

test('cancelPendingLoginLinks chỉ hủy LOGIN_LINK Chờ gửi của đúng email', async () => {
  const { repo, row } = await setup();
  await repo.enqueueLoginLink({ key: 'L1', recipient: 'a@x.com', card });
  await repo.enqueueLoginLink({ key: 'L2', recipient: 'b@x.com', card });
  await repo.enqueue(checkIn('N1', 'a@x.com'));
  await repo.cancelPendingLoginLinks('A@x.com', 'r');
  expect(await row('L1')).toEqual({ status: 'FAILED', attempts: 0, error: 'r', card: null });
  expect(await row('L2')).toMatchObject({ status: 'QUEUED', error: null });
  expect((await row('L2')).card).not.toBeNull();
  expect(await row('N1')).toMatchObject({ status: 'QUEUED', error: null });
});

test('thẻ Nhóm Admin: listPending trả target group; markSent lưu messageId', async () => {
  const { clock, repo, db } = await setup();
  await repo.enqueue(toGroup('G1'));
  const [pending] = await repo.listPending(5, clock.now());
  expect(pending).toMatchObject({ key: 'G1', recipient: '19:abc@thread.v2', target: 'group', messageId: null, revision: 0 });
  await repo.markSent('G1', 0, 'M1');
  const { rows } = await db.query<{ status: string; message_id: string }>('SELECT status, message_id FROM notifications WHERE key = $1', ['G1']);
  expect(rows[0]).toEqual({ status: 'SENT', message_id: 'M1' });
});

test('replaceCard trên thẻ đã gửi: về Chờ gửi với thẻ mới, giữ messageId, attempts về 0', async () => {
  const { clock, repo, row } = await setup();
  await repo.enqueue(toGroup('G1'));
  await repo.markAttemptFailed('G1', 0, 'x', clock.now());
  await repo.markSent('G1', 0, 'M1');
  clock.advance(60_000);
  expect(await repo.replaceCard('G1', card2)).toBe(true);
  expect(await row('G1')).toEqual({ status: 'QUEUED', attempts: 0, error: null, card: card2 });
  expect(await repo.listPending(5, clock.now())).toEqual([
    expect.objectContaining({ key: 'G1', card: card2, messageId: 'M1', revision: 1, attempts: 0 }),
  ]);
  await repo.markSent('G1', 1, null);
  expect(await row('G1')).toMatchObject({ status: 'SENT' });
  expect(await repo.listPending(5, clock.now())).toEqual([]);
});

test('replaceCard khi lượt gửi cũ đang chạy: kết quả lượt cũ không làm mất thẻ mới', async () => {
  const { clock, repo, row } = await setup();
  await repo.enqueue(toGroup('G1'));
  await repo.enqueue(toGroup('G2'));
  await repo.replaceCard('G1', card2);
  await repo.replaceCard('G2', card2);
  await repo.markSent('G1', 0, 'M1');
  await repo.markAttemptFailed('G2', 0, 'lỗi', null);
  expect(await row('G1')).toMatchObject({ status: 'QUEUED', card: card2 });
  expect(await row('G2')).toEqual({ status: 'QUEUED', attempts: 0, error: null, card: card2 });
  const pending = await repo.listPending(5, clock.now());
  expect(pending.map((n) => [n.key, n.messageId, n.revision])).toEqual([['G1', 'M1', 1], ['G2', null, 1]]);
});

test('replaceCard key chưa có thì trả false, không tạo dòng', async () => {
  const { clock, repo } = await setup();
  expect(await repo.replaceCard('G9', card2)).toBe(false);
  expect(await repo.listPending(5, clock.now())).toEqual([]);
});
