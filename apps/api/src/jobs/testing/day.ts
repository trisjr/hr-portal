// Chỉ test dùng: tua đồng hồ của harness theo nhịp `tick`, bấm thẻ qua handler thật, đọc thẻ đã gửi.
import { handlePunch } from '../../bot/handlers/punch.js';
import { vn } from '../../bot/testing/fixtures.js';
import type { ActionResult } from '../../bot/view.js';
import type { ShiftName } from '../../shared/model/attendance.js';
import { targetLabel, type CardIntent } from '../../shared/ports/card-sender.js';
import { localDateOf } from '../../shared/time.js';
import type { Harness } from './harness.js';

export const TICK_MS = 30_000;

export interface ClockEvent {
  at: Date;
  run: () => Promise<unknown>;
}

/**
 * Tua `h.clock` tới `until` theo nhịp `stepMs`, gọi `h.jobs.tick()` ở mỗi nhịp. Sự kiện chạy đúng giờ của nó,
 * trước `tick` cùng giờ hoặc sau nó.
 */
export async function runClock(h: Harness, until: Date, events: ClockEvent[] = [], stepMs = TICK_MS): Promise<void> {
  const pending = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  while (h.clock.now().getTime() < until.getTime()) {
    const next = new Date(h.clock.now().getTime() + stepMs);
    while (pending.length > 0 && pending[0]!.at.getTime() <= next.getTime()) {
      const event = pending.shift()!;
      if (event.at > h.clock.now()) h.clock.set(event.at);
      await event.run();
    }
    h.clock.set(next);
    await h.jobs.tick();
  }
}

/** Nhân viên tự bấm một nút trên thẻ chấm công của hôm nay, qua handler thật. */
export async function punch(
  h: Harness,
  personnelId: string,
  card: 'CHECK_IN' | 'CHECK_OUT',
  shift: ShiftName,
): Promise<ActionResult> {
  const actor = (await h.botDeps.employees.list()).find((e) => e.personnelId === personnelId);
  if (!actor) throw new Error(`Không có ${personnelId}`);
  const workDate = localDateOf(h.clock.now());
  return handlePunch(h.botDeps, actor, { verb: 'punch', personnelId, workDate, card, shift, choice: 'confirm' });
}

/** Loại thẻ kèm phần phân biệt, ví dụ `CHECK_IN MORNING`, `REPORT WEEKLY Head`. */
export function cardLabel(i: CardIntent): string {
  switch (i.kind) {
    case 'CHECK_IN':
    case 'CHECK_OUT':
      return `${i.kind} ${i.shift}`;
    case 'REPORT':
      return `REPORT ${i.period} ${i.audience.role}`;
    case 'ABSENT_SHIFT':
      return `ABSENT_SHIFT ${i.shift} ${i.personnelId}`;
    case 'ABSENT_DIGEST':
      return `ABSENT_DIGEST ${i.shift} ${i.names.length}`;
    default:
      return i.kind;
  }
}

/** Thời điểm theo giờ VN, nhận cả giây: `vnAt('2026-12-08', '07:59:50')`. */
export function vnAt(date: string, time: string): Date {
  return new Date(vn(date, time.slice(0, 5)).getTime() + Number(time.slice(6) || 0) * 1000);
}

/** Giờ VN `HH:MM:SS` của một thời điểm (VN không đổi giờ mùa hè). */
export const vnClock = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(11, 19);

/** Thẻ đã gửi dạng `[giờ VN HH:MM:SS, người nhận, loại]`, xếp theo giờ rồi người nhận, rồi loại. */
export function sentCards(h: Harness): [string, string, string][] {
  return h.recorder.sent
    .map((s): [string, string, string] => [vnClock(s.at), targetLabel(s.target), cardLabel(s.intent)])
    .sort((a, b) => a.join('|').localeCompare(b.join('|')));
}
