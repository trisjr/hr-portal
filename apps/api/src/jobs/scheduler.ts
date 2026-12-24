// `tick`, `bootstrap`, thử lại, hạn mỗi slot, hàng đợi riêng cho `rescan` (Q2, Q5–Q7, Q9, Q13, quyết định 4A).
import { loadCalendar, type WorkCalendar } from '../shared/calendar.js';
import { KeyedQueue } from '../shared/keyed-queue.js';
import { cardKey, targetLabel } from '../shared/ports/card-sender.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import { absentShiftItems } from './absent.js';
import { eraseExpiredDevices } from './device-retention.js';
import { punchCardItems } from './cards.js';
import { missingLogworkItems } from './missing-logwork.js';
import { closeMonth } from './month-close.js';
import { refreshLogwork, refreshRecords } from './refresh.js';
import { reportItems } from './reports.js';
import { Rescanner } from './rescan.js';
import { syncClickUpArchives } from './clickup-sync.js';
import { syncTimesheet, type TimesheetSyncTrigger } from './timesheet-sync.js';
import { candidateSlots, calendarWindow, isDue, isLastWorkingDayOfWeek, LOOKBACK_DAYS } from './schedule.js';
import { clip, loadCardLog, sendAdminAlert, sendOnce, shortHash, type SendItem } from './send.js';
import type { JobContext, JobDeps, Jobs, RunMode, Slot, SlotKind, TimesheetSyncStart } from './types.js';

export interface SchedulerOptions {
  /** Nhịp `tick` của `start()`; ≤ 30 giây là cơ sở của "đúng giờ" (Q2). */
  tickIntervalMs: number;
  /** Hạn mỗi lần chạy slot; quá hạn tính là lỗi và không chặn slot sau (Q6). */
  slotTimeoutMs: number;
  /** Hạn riêng của sync Bảng giờ: lượt đầu gửi nhiều lô, mỗi lô chờ flow tới `TIMESHEET_BATCH_TIMEOUT_MS`. */
  timesheetSlotTimeoutMs: number;
  /** Số lần chạy lỗi tối đa của một slot rồi dừng và báo Admin (Q6). */
  maxAttempts: number;
  /** Vòng quét nghỉ phép, ngày lễ (design mục 5). */
  roundIntervalMs: number;
}

export const DEFAULT_SCHEDULER_OPTIONS: SchedulerOptions = {
  tickIntervalMs: 30_000,
  slotTimeoutMs: 5 * 60_000,
  timesheetSlotTimeoutMs: 30 * 60_000,
  maxAttempts: 5,
  roundIntervalMs: 5 * 60_000,
};

const QUEUE_KEY = 'jobs';
const RESCAN_QUEUE_KEY = 'rescan';
const TIMESHEET_QUEUE_KEY = 'timesheet';

const SLOT_NAMES: Record<SlotKind, string> = {
  CHECK_IN_AM: 'morning check-in cards',
  ABSENT_AM: '08:30 absent shifts',
  ABSENT_PM: '14:00 absent shifts',
  CHECK_OUT_AM: 'morning check-out cards',
  CHECK_IN_PM: 'afternoon check-in cards',
  CHECK_OUT_PM: 'afternoon check-out cards',
  CHAIN_1800: '18:00 report',
  END_OF_DAY: '23:59 end-of-day job',
  ERASE_DEVICES: 'punch device erasure',
  TIMESHEET_SYNC: '23:00 timesheet sync',
  MONTH_CLOSE: 'month-end export',
};

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  // Việc quá hạn vẫn chạy tiếp ở nền (idempotent nhờ nhật ký thẻ); chặn lỗi muộn của nó thành unhandled.
  void work.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} quá hạn ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** `createJobs` với tham số chỉnh được cho test. */
export function createScheduler(deps: JobDeps, options: SchedulerOptions = DEFAULT_SCHEDULER_OPTIONS): Jobs {
  const queue = new KeyedQueue();
  /** Slot process này đã chạy xong hoặc đã bỏ sau `maxAttempts` lần lỗi. */
  const ran = new Set<string>();
  const attempts = new Map<string, number>();
  let lastRoundAt: Date | null = null;
  let pendingTick: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  /** Số lượt sync Bảng giờ (23:00 hoặc tay) đang chờ hay đang chạy. */
  let timesheetRuns = 0;

  const ctx: JobContext = { ...deps, rescanLeaves: () => jobs.rescanLeaves() };
  const rescanner = new Rescanner(ctx);
  const runRescan = (full: boolean) => queue.run(RESCAN_QUEUE_KEY, () => rescanner.rescan({ full }));
  const { goLiveDate } = deps.config;

  /**
   * Mọi lượt sync Bảng giờ đi qua một hàng đợi riêng nên không bao giờ chạy chồng. `now` đọc lúc lượt bắt đầu chạy, để
   * lượt 23:00 phải chờ lượt tay không bị tính hết hạn từ lúc xếp hàng.
   */
  function queueTimesheetSync(workDate: LocalDate, mode: RunMode, trigger: TimesheetSyncTrigger): Promise<void> {
    timesheetRuns++;
    return queue
      .run(TIMESHEET_QUEUE_KEY, async () => {
        await refreshCacheSafe();
        await syncTimesheet(ctx, { workDate, mode, now: deps.clock.now(), budgetMs: options.timesheetSlotTimeoutMs, trigger });
      })
      .finally(() => {
        timesheetRuns--;
      });
  }

  /** Cache lỗi thì vẫn chạy tiếp trên cache cũ: thẻ đúng giờ quan trọng hơn dữ liệu mới vài phút. */
  async function refreshCacheSafe(): Promise<void> {
    try {
      await deps.refreshCache();
    } catch (e) {
      deps.logger.error('Làm mới cache lỗi, dùng dữ liệu cũ', { error: String(e) });
    }
  }

  async function calendarAround(now: Date): Promise<WorkCalendar> {
    const w = calendarWindow(now);
    return loadCalendar(deps, w.from, w.to);
  }

  async function loadSchedule(now: Date): Promise<Slot[]> {
    const calendar = await calendarAround(now);
    const { config, checkOutReminderDelayMinutes, rules } = deps;
    return candidateSlots({ now, calendar, shifts: config.shifts, checkOutReminderDelayMinutes, goLiveDate, rules });
  }

  /** 18:00: báo cáo ngày, cộng báo cáo tuần ở ngày làm việc cuối tuần. */
  async function reportPlans(slot: Slot): Promise<('DAILY' | 'WEEKLY')[]> {
    const calendar = await loadCalendar(deps, slot.workDate, addDays(slot.workDate, 7));
    return isLastWorkingDayOfWeek(slot.workDate, calendar, deps.rules) ? ['DAILY', 'WEEKLY'] : ['DAILY'];
  }

  /** Thẻ của slot, tính được mà không dựng báo cáo; dùng cho cả gửi lẫn phát hiện lỡ khung. */
  async function plannedItems(slot: Slot): Promise<SendItem[]> {
    const d = slot.workDate;
    switch (slot.kind) {
      case 'CHECK_IN_AM':
        return punchCardItems(ctx, d, 'CHECK_IN', 'MORNING');
      case 'CHECK_OUT_AM':
        return punchCardItems(ctx, d, 'CHECK_OUT', 'MORNING');
      case 'CHECK_IN_PM':
        return punchCardItems(ctx, d, 'CHECK_IN', 'AFTERNOON');
      case 'CHECK_OUT_PM':
        return punchCardItems(ctx, d, 'CHECK_OUT', 'AFTERNOON');
      case 'CHAIN_1800':
        return reportItems(ctx, d, await reportPlans(slot));
      default:
        return [];
    }
  }

  /**
   * Chạy một slot. Trả `false` khi còn thẻ `SENDING` mới bị hoãn (Q5): slot chưa xong, `tick` sau chạy lại,
   * và sau 2 phút thẻ đó được gửi lại. Nhờ vậy một lượt gửi bị treo không làm mất thẻ.
   */
  async function runSlot(slot: Slot, mode: RunMode): Promise<boolean> {
    const now = deps.clock.now();
    const d = slot.workDate;
    const run = { label: slot.id, workDate: d, mode, now };
    let deferred = 0;
    const send = async (items: SendItem[]) => {
      deferred += (await sendOnce(ctx, run, items)).deferred.length;
    };
    const refreshDay = () => refreshRecords(ctx, { from: d, to: d }, now);
    switch (slot.kind) {
      case 'CHECK_IN_AM':
        await refreshCacheSafe();
        await send(await plannedItems(slot));
        break;
      case 'ABSENT_AM':
      case 'ABSENT_PM':
        // Tạo ca vắng là ghi dữ liệu, nên không nằm trong `plannedItems` (không phát hiện lỡ khung).
        await refreshCacheSafe();
        await send(await absentShiftItems(ctx, d, slot.kind === 'ABSENT_AM' ? 'MORNING' : 'AFTERNOON'));
        break;
      case 'CHECK_OUT_AM':
      case 'CHECK_IN_PM':
      case 'CHECK_OUT_PM':
        // Mốc vừa đóng: tạo, làm mới bản ghi trước khi gửi thẻ (p1-decisions J).
        await refreshCacheSafe();
        await refreshDay();
        await send(await plannedItems(slot));
        break;
      case 'CHAIN_1800':
        await runRescan(false);
        await refreshDay();
        await send(await plannedItems(slot));
        break;
      case 'END_OF_DAY':
        await refreshCacheSafe();
        await refreshDay();
        await refreshLogwork(ctx, d, now);
        // Tạo ngày thiếu logwork là ghi dữ liệu, nên không nằm trong `plannedItems` (như ca vắng).
        await send(await missingLogworkItems(ctx, d));
        await syncClickUpArchives(ctx, run);
        break;
      case 'ERASE_DEVICES':
        await eraseExpiredDevices(ctx, now);
        break;
      case 'TIMESHEET_SYNC':
        await queueTimesheetSync(d, mode, { kind: 'scheduled' });
        break;
      case 'MONTH_CLOSE':
        return closeMonth(ctx, slot, mode, () => runRescan(false));
    }
    return deferred === 0;
  }

  async function loadScheduleSafe(now: Date): Promise<Slot[]> {
    try {
      return await loadSchedule(now);
    } catch (e) {
      deps.logger.error('Không đọc được lịch slot', { error: String(e) });
      return [];
    }
  }

  async function runDueSlots(slots: Slot[], now: Date, mode: RunMode): Promise<void> {
    for (const slot of slots) {
      if (ran.has(slot.id) || !isDue(slot, now)) continue;
      try {
        const timeoutMs = slot.kind === 'TIMESHEET_SYNC' ? options.timesheetSlotTimeoutMs : options.slotTimeoutMs;
        if (await withTimeout(runSlot(slot, mode), timeoutMs, slot.id)) ran.add(slot.id);
        attempts.delete(slot.id);
      } catch (e) {
        const n = (attempts.get(slot.id) ?? 0) + 1;
        attempts.set(slot.id, n);
        deps.logger.error('Slot lỗi', { slot: slot.id, attempt: n, error: String(e) });
        if (n >= options.maxAttempts) {
          ran.add(slot.id);
          await sendAdminAlert(
            ctx,
            { workDate: slot.workDate, mode, now: deps.clock.now() },
            `SLOT-FAILED-${slot.id}`,
            `Bot tried ${n} times and could not run ${SLOT_NAMES[slot.kind]} (${slot.id}). Last error: ${clip(String(e), 1000)}`,
          );
        }
      }
    }
  }

  /** Ngày làm việc gần nhất trước `date`, trong `LOOKBACK_DAYS` ngày. */
  function previousWorkingDay(date: LocalDate, calendar: WorkCalendar): LocalDate | null {
    for (let back = 1; back <= LOOKBACK_DAYS; back++) {
      const d = addDays(date, -back);
      if (deps.rules.isWorkingDay(d, calendar)) return d;
    }
    return null;
  }

  /**
   * Q9: slot thẻ, báo cáo của hôm nay và của ngày làm việc liền trước (bot chết từ chiều tới sáng hôm sau) đã quá
   * `until` mà nhật ký thiếu thẻ của người phải nhận thì báo Admin một lần, không gửi bù. Thẻ `FAILED` không tính:
   * đã được báo lúc gửi lỗi (Q8).
   */
  async function alertMissedWindows(now: Date): Promise<void> {
    const today = localDateOf(now);
    const previous = previousWorkingDay(today, await calendarAround(now));
    const days = new Set<LocalDate>(previous === null ? [today] : [today, previous]);
    const past = (await loadSchedule(now)).filter((s) => days.has(s.workDate) && s.until.getTime() <= now.getTime());
    const planned = (await Promise.all(past.map(async (slot) => (await plannedItems(slot)).map((item) => ({ slot, item }))))).flat();
    if (planned.length === 0) return;
    const log = await loadCardLog(ctx, planned.map((p) => p.item.intent.workDate));
    const missed = planned.filter(({ item }) => {
      const status = log.get(cardKey(item.target, item.intent))?.status;
      return status === undefined || status === 'SENDING';
    });
    if (missed.length === 0) return;
    const bySlot = new Map<Slot, string[]>();
    for (const { slot, item } of missed) bySlot.set(slot, [...(bySlot.get(slot) ?? []), targetLabel(item.target)]);
    const lines = [...bySlot].map(([slot, who]) => `- ${SLOT_NAMES[slot.kind]} (${slot.id}): ${who.join(', ')}`);
    await sendAdminAlert(
      ctx,
      { workDate: today, mode: 'bootstrap', now },
      `MISSED-${shortHash(missed.map(({ item }) => cardKey(item.target, item.intent)))}`,
      ['Bot was not running during these windows and missed them (cannot resend):', ...lines].join('\n'),
    );
  }

  /** Vòng 5 phút: làm mới cache, quét nghỉ phép, ngày lễ, tính lại. */
  async function maybeRound(): Promise<void> {
    const now = deps.clock.now();
    if (lastRoundAt !== null && now.getTime() - lastRoundAt.getTime() < options.roundIntervalMs) return;
    lastRoundAt = now;
    try {
      await runRescan(false);
    } catch (e) {
      deps.logger.error('Vòng quét nghỉ phép lỗi, giữ snapshot cũ', { error: String(e) });
    }
  }

  const jobs: Jobs = {
    tick() {
      if (pendingTick) return pendingTick;
      pendingTick = queue
        .run(QUEUE_KEY, async () => {
          const now = deps.clock.now();
          const slots = await loadScheduleSafe(now);
          await runDueSlots(slots, now, 'tick');
          await maybeRound();
        })
        .finally(() => {
          pendingTick = null;
        });
      return pendingTick;
    },
    bootstrap() {
      return queue.run(QUEUE_KEY, async () => {
        await refreshCacheSafe();
        try {
          await alertMissedWindows(deps.clock.now());
        } catch (e) {
          deps.logger.error('Không kiểm được khung đã lỡ', { error: String(e) });
        }
        // Gửi bù thẻ trước, tính lại sau: thẻ không phụ thuộc bản ghi (Q13).
        const now = deps.clock.now();
        await runDueSlots(await loadScheduleSafe(now), now, 'bootstrap');
        lastRoundAt = deps.clock.now();
        try {
          await runRescan(true);
        } catch (e) {
          lastRoundAt = null;
          deps.logger.error('Tính lại khoảng ngày còn mở lỗi', { error: String(e) });
        }
      });
    },
    rescanLeaves: () => runRescan(false),
    syncTimesheetNow(requestedBy: string): TimesheetSyncStart {
      if (deps.timesheet === null) return { kind: 'off' };
      if (timesheetRuns > 0) return { kind: 'busy' };
      const done = queueTimesheetSync(localDateOf(deps.clock.now()), 'tick', { kind: 'manual', requestedBy }).catch((e: unknown) => {
        deps.logger.error('Sync Bảng giờ tay lỗi', { error: String(e) });
      });
      return { kind: 'started', done };
    },
    start() {
      if (timer !== null) return;
      timer = setInterval(() => {
        jobs.tick().catch((e: unknown) => deps.logger.error('tick lỗi', { error: String(e) }));
      }, options.tickIntervalMs);
    },
    async stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      await Promise.all([
        queue.run(QUEUE_KEY, () => Promise.resolve()),
        queue.run(RESCAN_QUEUE_KEY, () => Promise.resolve()),
        queue.run(TIMESHEET_QUEUE_KEY, () => Promise.resolve()),
      ]);
    },
  };
  return jobs;
}
