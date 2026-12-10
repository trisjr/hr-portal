import { expect, test } from 'vitest';
import type { CardTarget } from '../ports/card-sender.js';
import { parseLocalDate } from '../time.js';
import { FakeClock } from './fake-clock.js';
import { RecordingCardSender } from './recording-card-sender.js';

const workDate = parseLocalDate('2026-12-07');
const a: CardTarget = { kind: 'person', personnelId: 'TNM001' };
const b: CardTarget = { kind: 'person', personnelId: 'TNM002' };
const intent = { kind: 'CHECK_IN', workDate, shift: 'MORNING' } as const;

test('send ghi đúng người nhận, intent, thời điểm', async () => {
  const clock = new FakeClock(new Date('2026-12-07T01:00:00Z'));
  const sender = new RecordingCardSender(clock);
  await sender.send(a, intent);
  clock.advance(1_000);
  await sender.send(b, intent);

  expect(sender.sent.map((s) => [s.target, s.intent, s.at.toISOString()])).toEqual([
    [a, intent, '2026-12-07T01:00:00.000Z'],
    [b, intent, '2026-12-07T01:00:01.000Z'],
  ]);
});

test('failFor làm lỗi riêng người đó, không ghi vào sent', async () => {
  const sender = new RecordingCardSender(new FakeClock(new Date('2026-12-07T01:00:00Z')));
  sender.failFor(a);
  await expect(sender.send(a, intent)).rejects.toThrow();
  await expect(sender.send(b, intent)).resolves.toBeUndefined();
  expect(sender.sent.map((s) => s.target)).toEqual([b]);
});

test('failFor theo email không phân biệt hoa thường', async () => {
  const sender = new RecordingCardSender(new FakeClock(new Date('2026-12-07T01:00:00Z')));
  sender.failFor({ kind: 'email', email: 'Owner@Tenomad.com' });
  await expect(sender.send({ kind: 'email', email: 'owner@tenomad.com' }, intent)).rejects.toThrow();
});
