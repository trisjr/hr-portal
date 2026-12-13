import { expect, onTestFinished, test, vi } from 'vitest';
import { todayPage } from '../../api/today.js';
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

test('createHarness: ghi thẳng qua h.repos (như import:hr) không phát tín hiệu, Nhân viên, Nghỉ phép, Ngày lễ chỉ hiện ra sau cache.refresh()', async () => {
  const h = createHarness({ now: vn('2026-12-07', '08:05') });
  await h.cache.refresh();
  const signals = listen(h, 'TNM001');
  const leaveSignals = listen(h, 'TNM002');
  const day = parseLocalDate('2026-12-07');
  const seen = async () => ({
    holiday: (await todayPage(h.siteDeps, h.employee('TNM001'), h.clock.now())).dayOff,
    leave: (await h.siteDeps.leaves.listInRange(day, day)).some((l) => l.personnelId === 'TNM002'),
    newcomer: (await h.siteDeps.employees.list()).some((e) => e.personnelId === 'TNM900'),
  });

  h.repos.holidays.seed([{ date: day, name: 'Lễ thử' }]);
  h.repos.leaves.seed([{ personnelId: 'TNM002', date: day, type: 'P', half: 'FULL_DAY' }]);
  h.repos.employees.seed([{ ...h.employee('TNM001'), personnelId: 'TNM900', email: 'tnm900@tenomad.test' }]);

  expect([...signals, ...leaveSignals]).toEqual([]);
  expect(await seen()).toEqual({ holiday: null, leave: false, newcomer: false });
  await h.cache.refresh();
  expect(await seen()).toEqual({ holiday: { kind: 'holiday', name: 'Lễ thử' }, leave: true, newcomer: true });
});

test('createHarness: sau restart(), rescanLeaves của site, ghi Ngày lễ và sync Bảng giờ tay chạy trên Jobs mới', async () => {
  const h = createHarness({ now: vn('2026-12-07', '09:00') });
  const old = h.jobs;
  const fresh = h.restart();
  expect(fresh).not.toBe(old);
  const calls: string[] = [];
  vi.spyOn(old, 'rescanLeaves').mockImplementation(() => {
    calls.push('rescan cũ');
    return Promise.resolve();
  });
  vi.spyOn(fresh, 'rescanLeaves').mockImplementation(() => {
    calls.push('rescan mới');
    return Promise.resolve();
  });
  vi.spyOn(fresh, 'syncTimesheetNow').mockImplementation((requestedBy) => {
    calls.push(`sync ${requestedBy}`);
    return { kind: 'busy' };
  });

  await h.siteDeps.rescanLeaves();
  await h.siteDeps.referenceData.addHolidays([parseLocalDate('2026-12-24')], 'Giáng sinh');
  const started = h.siteDeps.syncTimesheetNow?.('TNM020');

  expect(h.jobs).toBe(fresh);
  expect(started).toEqual({ kind: 'busy' });
  expect(calls).toEqual(['rescan mới', 'rescan mới', 'sync TNM020']);
});

test('createHarness: gán thẳng h.jobs thì site gọi vào Jobs vừa gán', async () => {
  const h = createHarness({ now: vn('2026-12-07', '09:00') });
  const calls: string[] = [];
  h.jobs = {
    ...h.jobs,
    rescanLeaves: () => {
      calls.push('rescan');
      return Promise.resolve();
    },
  };

  await h.siteDeps.rescanLeaves();

  expect(calls).toEqual(['rescan']);
});

test('createHarness: employee() tra nhân viên fixture theo personnelId, mã không có thì ném lỗi', () => {
  const h = createHarness({ now: vn('2026-12-07', '09:00') });

  expect(h.employee('TNM001').personnelId).toBe('TNM001');
  expect(() => h.employee('TNM999')).toThrow('Không có TNM999 trong fixture');
});
