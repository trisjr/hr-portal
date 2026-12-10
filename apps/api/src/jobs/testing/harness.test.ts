import { expect, test } from 'vitest';
import { cardKey } from '../../shared/ports/card-sender.js';
import { parseLocalDate } from '../../shared/time.js';
import { vn } from '../../bot/testing/fixtures.js';
import { createHarness } from './harness.js';

test('createHarness: gửi qua cards ghi cả recorder lẫn nhật ký CARD, khớp nhau', async () => {
  const h = createHarness({ now: vn('2026-12-07', '08:00') });
  const target = { kind: 'person', personnelId: 'TNM001' } as const;
  const intent = { kind: 'CHECK_IN', workDate: parseLocalDate('2026-12-07'), shift: 'MORNING' } as const;

  await h.cards.send(target, intent);

  expect(h.recorder.sent.map((s) => s.target)).toEqual([target]);
  const logged = await h.repos.botState.getCard(cardKey(target, intent));
  expect(logged?.status).toBe('Đã gửi');
});

test('createHarness: botDeps dùng cùng repo với jobDeps', () => {
  const h = createHarness({ now: vn('2026-12-07', '07:55') });
  expect(h.botDeps.attendance).toBe(h.jobDeps.attendance);
});
