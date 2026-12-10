import { describe, expect, test } from 'vitest';
import type { CardLogEntry } from '../shared/model/bot-state.js';
import { cardKey, type CardIntent, type CardTarget } from '../shared/ports/card-sender.js';
import type { BotStateRepo } from '../shared/ports/repos.js';
import { LoggingCardSender } from './logging-card-sender.js';
import { D, makeTestDeps, vn } from './testing/fixtures.js';

const TARGET: CardTarget = { kind: 'person', personnelId: 'TNM001' };
const INTENT: CardIntent = { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' };
const KEY = cardKey(TARGET, INTENT);

/** Ghi lại mọi `putCard`; `failOn` chọn lần thứ mấy bị lỗi (đếm từ 1). */
function trackingState(inner: BotStateRepo, failOn: number[] = []) {
  const puts: Omit<CardLogEntry, 'updatedAt'>[] = [];
  const repo: BotStateRepo = {
    ...inner,
    getCard: (k) => inner.getCard(k),
    listCards: (d) => inner.listCards(d),
    putCard: (e) => {
      puts.push(structuredClone(e));
      if (failOn.includes(puts.length)) return Promise.reject(new Error('SharePoint 503'));
      return inner.putCard(e);
    },
  };
  return { repo, puts };
}

describe('LoggingCardSender', () => {
  test('Đang gửi rồi Đã gửi, không còn conversation hay activity', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const { repo, puts } = trackingState(t.repos.botState);
    const sender = new LoggingCardSender(t.cards, repo);
    await sender.send(TARGET, INTENT);
    expect(puts.map((p) => p.status)).toEqual(['Đang gửi', 'Đã gửi']);
    expect(await t.repos.botState.getCard(KEY)).toMatchObject({
      key: KEY,
      workDate: D,
      cardKind: 'CHECK_IN',
      status: 'Đã gửi',
      target: TARGET,
      intent: INTENT,
      conversationId: null,
      activityId: null,
      error: null,
    });
    expect(t.cards.sent).toHaveLength(1);
  });

  test('gửi lỗi ghi Lỗi kèm error rồi ném lại', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    t.cards.failFor(TARGET, new Error('chưa có email'));
    const sender = new LoggingCardSender(t.cards, t.repos.botState);
    await expect(sender.send(TARGET, INTENT)).rejects.toThrow('chưa có email');
    expect(await t.repos.botState.getCard(KEY)).toMatchObject({ status: 'Lỗi', error: 'Error: chưa có email' });
  });

  test('ghi Đang gửi lỗi thì không gửi', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const { repo } = trackingState(t.repos.botState, [1]);
    const sender = new LoggingCardSender(t.cards, repo);
    await expect(sender.send(TARGET, INTENT)).rejects.toThrow('SharePoint 503');
    expect(t.cards.sent).toEqual([]);
  });

  test('ghi Đã gửi lỗi thì vẫn coi là gửi xong, nhật ký còn Đang gửi', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const { repo } = trackingState(t.repos.botState, [2]);
    const sender = new LoggingCardSender(t.cards, repo);
    await expect(sender.send(TARGET, INTENT)).resolves.toBeUndefined();
    expect((await t.repos.botState.getCard(KEY))?.status).toBe('Đang gửi');
  });

  test('gửi 2 lần cùng key thì gửi cả 2, không chống trùng', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const sender = new LoggingCardSender(t.cards, t.repos.botState);
    await sender.send(TARGET, INTENT);
    await sender.send(TARGET, INTENT);
    expect(t.cards.sent).toHaveLength(2);
  });

  test('nhật ký giữ nguyên intent đầy đủ, gồm cả người nhận là email', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const owner: CardTarget = { kind: 'email', email: 'Owner@Tenomad.com' };
    const intent: CardIntent = { kind: 'ADMIN_ALERT', workDate: D, alertId: 'A1', message: 'x'.repeat(5_000) };
    await new LoggingCardSender(t.cards, t.repos.botState).send(owner, intent);
    expect(await t.repos.botState.getCard(cardKey(owner, intent))).toMatchObject({ target: owner, intent });
  });
});
