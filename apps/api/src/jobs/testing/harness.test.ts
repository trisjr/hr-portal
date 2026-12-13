import { expect, onTestFinished, test } from 'vitest';
import { handlePunch } from '../../bot/handlers/punch.js';
import { cardKey } from '../../shared/ports/card-sender.js';
import { ATTENDANCE_TOPIC, todayTopic, type Signal } from '../../shared/ports/events.js';
import { parseLocalDate } from '../../shared/time.js';
import { vn } from '../../bot/testing/fixtures.js';
import { createHarness, type Harness } from './harness.js';

/** Nghe `today` của `personnelId` và `attendance` trên hub của site; gỡ đăng ký khi hết test. */
function listen(h: Harness, personnelId: string): Signal[] {
  const signals: Signal[] = [];
  const detach = h.siteDeps.events.connect(personnelId, [todayTopic(personnelId), ATTENDANCE_TOPIC], {
    send: (signal) => signals.push(signal),
    close: () => undefined,
  });
  onTestFinished(detach);
  return signals;
}

test('createHarness: gửi qua cards ghi cả recorder lẫn nhật ký CARD, khớp nhau', async () => {
  const h = createHarness({ now: vn('2026-12-07', '08:00') });
  const target = { kind: 'person', personnelId: 'TNM001' } as const;
  const intent = { kind: 'CHECK_IN', workDate: parseLocalDate('2026-12-07'), shift: 'MORNING' } as const;

  await h.cards.send(target, intent);

  expect(h.recorder.sent.map((s) => s.target)).toEqual([target]);
  const logged = await h.repos.botState.getCard(cardKey(target, intent));
  expect(logged?.status).toBe('SENT');
});

test('createHarness: botDeps dùng cùng repo với jobDeps', () => {
  const h = createHarness({ now: vn('2026-12-07', '07:55') });
  expect(h.botDeps.attendance).toBe(h.jobDeps.attendance);
});

test('createHarness: Check-in qua handler trên h.siteDeps thì h.siteDeps.events phát tín hiệu như production', async () => {
  const h = createHarness({ now: vn('2026-12-07', '08:05') });
  const signals = listen(h, 'TNM001');
  const actor = h.people.find((p) => p.personnelId === 'TNM001')!;

  await handlePunch(h.siteDeps, actor, {
    verb: 'punch',
    personnelId: 'TNM001',
    workDate: parseLocalDate('2026-12-07'),
    card: 'CHECK_IN',
    shift: 'MORNING',
    choice: 'confirm',
  });

  expect(signals).toContain('today');
  expect(signals).toContain('attendance');
});
