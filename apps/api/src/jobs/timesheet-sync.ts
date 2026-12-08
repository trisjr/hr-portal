// Sync Bảng giờ sang SharePoint List lúc 23:00 (ADR 0008, issue #149, #150).
import { createHash } from 'node:crypto';
import { isEligible } from '../reports/facts.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { TIMESHEET_BATCH_TIMEOUT_MS, type TimesheetRow } from '../shared/ports/timesheet.js';
import { addDays, dayOfWeek, localTimeOf, type LocalDate } from '../shared/time.js';
import { firstDayOf, previousMonthOf } from './schedule.js';
import { clip, sendAdminAlert, type SendRun } from './send.js';
import type { JobContext } from './types.js';

/** Số dòng tối đa mỗi lần gọi flow. */
export const TIMESHEET_BATCH_SIZE = 100;

const HOUR_MS = 3_600_000;

const timeOf = (t: Date | null) => (t === null ? null : localTimeOf(t));

/** Giờ của một ca theo mốc thật, không cắt theo khung ca; thiếu In hoặc Out thì 0. */
const shiftMs = (inAt: Date | null, outAt: Date | null) =>
  inAt === null || outAt === null ? 0 : outAt.getTime() - inAt.getTime();

/** Giờ làm: tổng hai ca, giờ thập phân làm tròn 2 chữ số. */
function workedHoursOf(r: AttendanceRecord | undefined): number {
  if (r === undefined) return 0;
  const ms = shiftMs(r.inMorning, r.outMorning) + shiftMs(r.inAfternoon, r.outAfternoon);
  return Math.round(ms / (HOUR_MS / 100)) / 100;
}

function rowOf(e: Employee, date: LocalDate, r: AttendanceRecord | undefined): TimesheetRow {
  return {
    key: recordIdOf(date, e.personnelId),
    date,
    employeeId: e.personnelId,
    employeeName: e.fullName,
    morningIn: timeOf(r?.inMorning ?? null),
    morningOut: timeOf(r?.outMorning ?? null),
    afternoonIn: timeOf(r?.inAfternoon ?? null),
    afternoonOut: timeOf(r?.outAfternoon ?? null),
    workedHours: workedHoursOf(r),
  };
}

/**
 * Dòng Bảng giờ từ max(đầu tháng trước, GoLiveDate) tới `workDate`: mỗi ngày Thứ 2–6 (kể cả ngày lễ) một dòng cho mỗi
 * người được tính như bảng công và còn trong hạn. Ngày không có bản ghi chấm công vẫn có dòng, giờ trống.
 */
async function timesheetRows(ctx: JobContext, workDate: LocalDate): Promise<TimesheetRow[]> {
  const start = firstDayOf(previousMonthOf(workDate));
  const from = start < ctx.config.goLiveDate ? ctx.config.goLiveDate : start;
  const [people, records] = await Promise.all([ctx.employees.list(), ctx.attendance.listInRange(from, workDate)]);
  const byId = new Map(records.map((r) => [r.recordId, r]));
  const sorted = [...people].sort((a, b) => a.personnelId.localeCompare(b.personnelId));
  const rows: TimesheetRow[] = [];
  for (let date = from; date <= workDate; date = addDays(date, 1)) {
    if (dayOfWeek(date) >= 6) continue;
    for (const e of sorted) {
      if (isEligible(e, date)) rows.push(rowOf(e, date, byId.get(recordIdOf(date, e.personnelId))));
    }
  }
  return rows;
}

/** Dấu băm nội dung một dòng; `rowOf` dựng các trường theo thứ tự cố định nên JSON ổn định. */
const hashOf = (row: TimesheetRow) => createHash('sha256').update(JSON.stringify(row)).digest('hex');

/**
 * Gửi các dòng Bảng giờ của cửa sổ theo ngày slot mà nội dung khác lần flow nhận thành công gần nhất, từng lô tối đa 100
 * dòng. Dấu băm chỉ lưu cho lô thành công, nên dòng của lô lỗi tự gửi lại ở lượt sau. Lô lỗi không chặn lô sau; hết lượt
 * mà có lô lỗi thì báo Nhóm Admin một lần cho ngày slot. Không ném lỗi vì flow lỗi. Không có cổng thì chỉ ghi log.
 *
 * `budgetMs` là hạn của lượt, tính từ `run.now`: thời gian còn lại ít hơn hạn một lô thì không gửi lô mới, để lượt
 * này không chạy chồng với lượt chạy lại sau khi quá hạn. Dòng chưa gửi tính là chưa đẩy và gửi ở lượt sau.
 */
export async function syncTimesheet(
  ctx: JobContext,
  run: Pick<SendRun, 'workDate' | 'mode' | 'now'> & { budgetMs: number },
): Promise<void> {
  const { timesheet } = ctx;
  if (timesheet === null) {
    ctx.logger.info('Sync Bảng giờ đang tắt (chưa đặt TIMESHEET_FLOW_URL)', { workDate: run.workDate });
    return;
  }
  const all = await timesheetRows(ctx, run.workDate);
  const sent = await ctx.timesheetHashes.get(all.map((r) => r.key));
  const rows = all.map((row) => ({ row, hash: hashOf(row) })).filter((r) => sent.get(r.row.key) !== r.hash);
  const stopAt = run.now.getTime() + run.budgetMs - TIMESHEET_BATCH_TIMEOUT_MS;
  let failed = 0;
  let unsent = 0;
  let firstError: string | null = null;
  for (let i = 0; i < rows.length; i += TIMESHEET_BATCH_SIZE) {
    if (ctx.clock.now().getTime() > stopAt) {
      unsent = rows.length - i;
      break;
    }
    const chunk = rows.slice(i, i + TIMESHEET_BATCH_SIZE);
    const batch = chunk.map((r) => r.row);
    const result = await timesheet.writeRows(batch).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    if (result.ok) {
      await ctx.timesheetHashes.save(chunk.map((r) => ({ key: r.row.key, hash: r.hash })));
      continue;
    }
    failed += batch.length;
    firstError ??= result.error;
    ctx.logger.error('Gửi lô Bảng giờ lỗi', { workDate: run.workDate, rows: batch.length, error: clip(result.error, 500) });
  }
  ctx.logger.info('Đã sync Bảng giờ', { workDate: run.workDate, rows: all.length, changed: rows.length, failed, unsent });
  if (failed + unsent === 0) return;
  const reasons = [
    ...(firstError === null ? [] : [`First error: ${clip(firstError, 500)}`]),
    ...(unsent === 0 ? [] : [`Stopped at the ${run.budgetMs / 60_000}-minute time limit; the rest is sent at the next run.`]),
  ];
  await sendAdminAlert(
    ctx,
    run,
    `TIMESHEET-SYNC-${run.workDate}`,
    `The 23:00 timesheet sync for ${run.workDate} could not push ${failed + unsent} of ${rows.length} rows to SharePoint. ${reasons.join(' ')}`,
  );
}
