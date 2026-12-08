// Q2, Q6, Q7, 4A: thử lại tối đa 5 lần, hạn mỗi slot, không chạy chồng, hàng đợi riêng cho `rescan`.
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import type { CardSender } from '../shared/ports/card-sender.js';
import { parseLocalDate } from '../shared/time.js';
import { createScheduler, DEFAULT_SCHEDULER_OPTIONS } from './scheduler.js';
import { runClock } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

const D = parseLocalDate('2026-12-08');

const slotErrors = (h: Harness, slotId: string) => h.logger.lines.filter((l) => l.startsWith('ERROR Slot lỗi') && l.includes(slotId));
/** Mỗi cảnh báo đi tới mọi Admin và owner; đếm theo bản của owner để mỗi cảnh báo chỉ tính một lần. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL ? [s.intent.message] : [],
  );
const checkIns = (h: Harness) => h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN').length;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

describe('scheduler', () => {
  test('lỗi hạ tầng: slot thử lại ở tick sau, tối đa 5 lần rồi dừng và báo Admin một lần', async () => {
    const h = createHarness({ now: vn(D, '12:00'), goLiveDate: D });
    h.repos.attendance.listInRange = () => Promise.reject(new Error('Graph 503'));
    await runClock(h, vn(D, '12:05'));

    expect(slotErrors(h, 'CHECK_OUT_AM:2026-12-08')).toHaveLength(5);
    const failed = alerts(h).filter((m) => m.includes('CHECK_OUT_AM:2026-12-08'));
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/tried 5 times.*Graph 503/);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_OUT')).toEqual([]);
  });

  test('lỗi hạ tầng hết trước lần thứ 5: slot chạy xong, không báo Admin', async () => {
    const h = createHarness({ now: vn(D, '12:00'), goLiveDate: D });
    const original = h.repos.attendance.listInRange.bind(h.repos.attendance);
    let failures = 2;
    h.repos.attendance.listInRange = (from, to) =>
      failures-- > 0 ? Promise.reject(new Error('Graph 503')) : original(from, to);
    await runClock(h, vn(D, '12:05'));

    expect(slotErrors(h, 'CHECK_OUT_AM:2026-12-08').length).toBeGreaterThan(0);
    expect(slotErrors(h, 'CHECK_OUT_AM:2026-12-08').length).toBeLessThan(5);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_OUT')).toHaveLength(8);
    expect(alerts(h)).toEqual([]);
  });

  test('slot quá hạn tính là lỗi và không chặn slot sau; hết treo thì gửi tiếp, người dính lượt treo nhận thẻ sau 2 phút', async () => {
    const prev = parseLocalDate('2026-12-07');
    const h = createHarness({ now: vn(D, '10:00'), goLiveDate: prev });
    const jobs = createScheduler(h.jobDeps, { ...DEFAULT_SCHEDULER_OPTIONS, slotTimeoutMs: 20 });
    h.faults.hang = true;
    await jobs.tick();

    expect(slotErrors(h, 'CHECK_IN_AM:2026-12-08')[0]).toContain('quá hạn 20 ms');
    // END_OF_DAY của Thứ 2 chạy sau slot bị treo: bản ghi của Thứ 2 đã được tạo.
    expect(await h.repos.attendance.get(recordIdOf(prev, 'TNM001'))).not.toBeNull();

    h.faults.hang = false;
    for (let i = 0; i < 5; i++) {
      h.clock.advance(30_000);
      await jobs.tick();
    }
    expect(checkIns(h)).toBe(8);
  });

  test('sync Bảng giờ có hạn riêng, dài hơn hạn slot thường: lượt chậm không bị tính quá hạn', async () => {
    const h = createHarness({ now: vn(D, '22:59'), goLiveDate: D });
    h.jobs = createScheduler(h.jobDeps, { ...DEFAULT_SCHEDULER_OPTIONS, slotTimeoutMs: 20 });
    h.timesheet.beforeWrite = () => new Promise((r) => setTimeout(r, 60));
    await runClock(h, vn(D, '23:01'));

    expect(slotErrors(h, 'TIMESHEET_SYNC:2026-12-08')).toEqual([]);
    expect(h.timesheet.calls).toHaveLength(1);
  });

  test('không chạy chồng: gọi tick khi tick trước chưa xong thì nhận lại đúng lượt đó, thẻ không trùng', async () => {
    const h = createHarness({ now: vn(D, '08:00'), goLiveDate: D });
    const first = h.jobs.tick();
    const second = h.jobs.tick();
    expect(second).toBe(first);
    await first;
    await h.jobs.tick();
    expect(checkIns(h)).toBe(8);
  });

  test('rescanLeaves không bị chặn bởi tick đang chạy slot chậm (quyết định 4A)', async () => {
    const h = createHarness({ now: vn(D, '08:00'), goLiveDate: D });
    const events: string[] = [];
    const gate = deferred();
    let blocked = false;
    const cards: CardSender = {
      async send(target, intent) {
        if (!blocked) {
          blocked = true;
          events.push('tick: đang gửi thẻ');
          await gate.promise;
        }
        return h.jobDeps.cards.send(target, intent);
      },
      update: (target, intent) => h.jobDeps.cards.update(target, intent),
    };
    const jobs = createScheduler({ ...h.jobDeps, cards });

    const tick = jobs.tick();
    await settle();
    await jobs.rescanLeaves();
    events.push('rescan: xong');
    expect(events).toEqual(['tick: đang gửi thẻ', 'rescan: xong']);

    gate.resolve();
    await tick;
    expect(checkIns(h)).toBe(8);
  });

  test('các lượt rescan đồng thời vẫn chạy tuần tự trên hàng đợi rescan (Q7)', async () => {
    const h = createHarness({ now: vn(D, '08:00'), goLiveDate: D });
    const events: string[] = [];
    const gate = deferred();
    let calls = 0;
    const jobs = createScheduler({
      ...h.jobDeps,
      refreshCache: async () => {
        if (calls++ === 0) {
          events.push('rescan1: bắt đầu');
          await gate.promise;
          events.push('rescan1: làm mới xong');
        }
        await h.cache.refresh();
      },
    });

    const first = jobs.rescanLeaves().then(() => events.push('rescan1: xong'));
    const second = jobs.rescanLeaves().then(() => events.push('rescan2: xong'));
    await settle();
    expect(events).toEqual(['rescan1: bắt đầu']);

    gate.resolve();
    await Promise.all([first, second]);
    expect(events).toEqual(['rescan1: bắt đầu', 'rescan1: làm mới xong', 'rescan1: xong', 'rescan2: xong']);
  });

  test('start chạy tick theo nhịp, stop dừng nhịp và chờ lượt đang chạy', async () => {
    const h = createHarness({ now: vn(D, '08:00'), goLiveDate: D });
    const jobs = createScheduler(h.jobDeps, { ...DEFAULT_SCHEDULER_OPTIONS, tickIntervalMs: 5 });
    jobs.start();
    for (let i = 0; i < 50 && checkIns(h) < 8; i++) await settle();
    await jobs.stop();
    expect(checkIns(h)).toBe(8);

    h.clock.set(vn(D, '12:00'));
    await new Promise((r) => setTimeout(r, 30));
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_OUT')).toEqual([]);
  });
});
