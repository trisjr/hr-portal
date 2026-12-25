// Sync ClickUp tự động trong job cuối ngày (ADR 0005): tuần ISO của ngày slot, cho mọi người đã bật Sync ClickUp; rồi
// đóng bản lưu của tuần làm việc liền trước (ADR 0017).
import { closeWeek, syncWeek } from '../clickup/archive-sync.js';
import { loadCalendar } from '../shared/calendar.js';
import { isoWeekLabel } from '../shared/model/clickup-archive.js';
import type { Employee } from '../shared/model/employee.js';
import { findUnit } from '../shared/model/unit.js';
import { addDays, isoWeekOf, mondayOfIsoWeek, type IsoWeek } from '../shared/time.js';
import { LOOKBACK_DAYS, previousWorkingDay } from './schedule.js';
import { clip, sendAdminAlert, type SendRun } from './send.js';
import type { JobContext } from './types.js';

/**
 * Sync tuần chứa `run.workDate` (ngày của slot, không phải `now`: slot chạy bù hôm sau vẫn sync tuần của ngày slot) cho
 * từng người đã bật Sync ClickUp, lần lượt. Tuần trước đó không bao giờ được sync tự động, chỉ được đóng bản lưu; bản
 * lưu đóng lỗi thì job các ngày sau trong tuần đóng tiếp. Không bao giờ ném lỗi: lỗi làm cả slot chạy lại và báo
 * SLOT-FAILED. Lỗi sync của một người chỉ nằm trong trạng thái sync của người đó và log, lỗi đóng chỉ nằm trong log;
 * riêng khi ClickUp từ chối token thì dừng cả lượt và báo Admin một lần.
 */
export async function syncClickUpArchives(ctx: JobContext, run: Pick<SendRun, 'workDate' | 'mode' | 'now'>): Promise<void> {
  const { clickUp } = ctx;
  if (clickUp === null) return;
  const week = isoWeekOf(run.workDate);
  let people: Employee[];
  try {
    people = (await ctx.employees.list()).filter((e) => e.clickUpSyncEnabled);
  } catch (e) {
    ctx.logger.error('Sync ClickUp cuối ngày: không đọc được danh sách nhân viên', { error: String(e) });
    return;
  }
  for (const person of people) {
    let result;
    try {
      result = await syncWeek({ ...ctx, clickUp }, person, week, 'auto');
    } catch (e) {
      ctx.logger.error('Sync ClickUp lỗi', { personnelId: person.personnelId, week: isoWeekLabel(week), trigger: 'auto', error: String(e) });
      continue;
    }
    if (result.failure === 'auth') return alertTokenRejected(ctx, run, person, isoWeekLabel(week), result.error ?? '');
  }
  let ended: IsoWeek | null;
  try {
    ended = await previousWorkingWeek(ctx, week);
  } catch (e) {
    ctx.logger.error('Đóng bản lưu ClickUp: không đọc được lịch', { error: String(e) });
    return;
  }
  if (ended === null) return;
  for (const person of people) {
    let result;
    try {
      result = await closeWeek({ ...ctx, clickUp }, person, ended);
    } catch (e) {
      ctx.logger.error('Đóng bản lưu ClickUp lỗi', { personnelId: person.personnelId, week: isoWeekLabel(ended), error: String(e) });
      continue;
    }
    if (result.failure === 'auth') return alertTokenRejected(ctx, run, person, isoWeekLabel(ended), result.error ?? '');
  }
}

/** Tuần gần nhất trước `week` có ngày làm việc: sau kỳ nghỉ dài (Tết) là tuần làm việc cuối trước kỳ nghỉ. */
async function previousWorkingWeek(ctx: JobContext, week: IsoWeek): Promise<IsoWeek | null> {
  const monday = mondayOfIsoWeek(week);
  const calendar = await loadCalendar(ctx, addDays(monday, -LOOKBACK_DAYS), addDays(monday, -1));
  const last = previousWorkingDay(monday, calendar, ctx.rules);
  return last === null ? null : isoWeekOf(last);
}

/** Báo Admin token hỏng; gửi lỗi thì chỉ ghi log. */
async function alertTokenRejected(
  ctx: JobContext,
  run: Pick<SendRun, 'workDate' | 'mode' | 'now'>,
  person: Employee,
  week: string,
  error: string,
): Promise<void> {
  try {
    const unit = person.unit === null ? undefined : await findUnit(ctx.units, person.unit.id);
    ctx.logger.error('Sync ClickUp cuối ngày dừng: ClickUp từ chối token', { personnelId: person.personnelId, week });
    await sendAdminAlert(
      ctx,
      run,
      `CLICKUP-AUTH-${run.workDate}`,
      [
        `ClickUp rejected the archive token (401), so the nightly Sync ClickUp for ${week} stopped. Check CLICKUP_ARCHIVE_TOKEN.`,
        `First failure: ${person.fullName} (${person.personnelId}), Unit ${unit?.name ?? '-'}, Folder ${unit?.clickUpFolderId ?? '-'}: ${clip(error, 500)}`,
        'If only this Folder lost access for the token, fix the Folder sharing instead.',
      ].join('\n'),
    );
  } catch (e) {
    ctx.logger.error('Không gửi được cảnh báo token ClickUp', { error: String(e) });
  }
}
