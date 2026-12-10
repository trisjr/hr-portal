// Sync Bảng giờ sang SharePoint List lúc 23:00 (ADR 0008, issue #149, #150).
import { createHash } from 'node:crypto';
import { punchNoteOf, recordIdOf, type AttendanceRecord, type PunchSlot, type ShiftName } from '../shared/model/attendance.js';
import { isEligible, type Employee } from '../shared/model/employee.js';
import { loadCalendar } from '../shared/calendar.js';
import { requestIdOf, type HrRequest } from '../shared/model/request.js';
import { TIMESHEET_BATCH_TIMEOUT_MS, type TimesheetRow } from '../shared/ports/timesheet.js';
import { addDays, localTimeOf, type LocalDate } from '../shared/time.js';
import { firstDayOf, previousMonthOf } from './schedule.js';
import { clip, sendAdminAlert, type SendRun } from './send.js';
import type { JobContext } from './types.js';

/** Lượt sync theo lịch 23:00, hoặc Admin bấm sync tay. */
export type TimesheetSyncTrigger = { kind: 'scheduled' } | { kind: 'manual'; requestedBy: string };

/** Số dòng tối đa mỗi lần gọi flow. */
export const TIMESHEET_BATCH_SIZE = 100;

const timeOf = (t: Date | null) => (t === null ? null : localTimeOf(t));

/** Thứ tự mốc trong cột Notes. `graceReasonShift`: ca có lý do đơn ân hạn đặt ở mốc này (mốc In của ca), `null` nếu không có. */
const NOTE_SLOTS: { slot: PunchSlot; label: string; graceReasonShift: ShiftName | null }[] = [
  { slot: 'inMorning', label: 'In sáng', graceReasonShift: 'MORNING' },
  { slot: 'outMorning', label: 'Out sáng', graceReasonShift: null },
  { slot: 'inAfternoon', label: 'In chiều', graceReasonShift: 'AFTERNOON' },
  { slot: 'outAfternoon', label: 'Out chiều', graceReasonShift: null },
];

/** Gộp mỗi đoạn khoảng trắng có xuống dòng thành một dấu cách, để mỗi mục của cột Notes vẫn nằm trên một dòng. */
const oneLine = (text: string) => text.replace(/\s*[\r\n]\s*/g, ' ');

/** Cột Notes: Ghi chú mốc và lý do đơn ân hạn theo thứ tự mốc, mỗi mục một dòng; mốc không có giờ thì bỏ phần giờ. */
function notesOf(
  r: AttendanceRecord | undefined,
  date: LocalDate,
  personnelId: string,
  graces: Map<string, HrRequest>,
): string | null {
  const lines: string[] = [];
  for (const { slot, label, graceReasonShift } of NOTE_SLOTS) {
    const time = timeOf(r?.[slot] ?? null);
    const prefix = time === null ? label : `${label} ${time}`;
    const note = punchNoteOf(r, slot);
    if (note !== null) lines.push(`${prefix}: ${oneLine(note)}`);
    const grace =
      graceReasonShift === null ? undefined : graces.get(requestIdOf('LATE_GRACE', date, personnelId, graceReasonShift));
    if (grace !== undefined) lines.push(`${prefix}: ${oneLine(grace.reason)}`);
  }
  return lines.length === 0 ? null : lines.join('\n');
}

function rowOf(
  ctx: JobContext,
  e: Employee,
  date: LocalDate,
  r: AttendanceRecord | undefined,
  graces: Map<string, HrRequest>,
): TimesheetRow {
  return {
    key: recordIdOf(date, e.personnelId),
    date,
    employeeId: e.personnelId,
    employeeName: e.fullName,
    morningIn: timeOf(r?.inMorning ?? null),
    morningOut: timeOf(r?.outMorning ?? null),
    afternoonIn: timeOf(r?.inAfternoon ?? null),
    afternoonOut: timeOf(r?.outAfternoon ?? null),
    workedHours: ctx.rules.workedHours(date, r ?? null, ctx.config.shifts),
    notes: notesOf(r, date, e.personnelId, graces),
  };
}

/**
 * Dòng Bảng giờ từ max(đầu tháng trước, GoLiveDate) tới `workDate`: mỗi ngày không phải cuối tuần theo lịch (Thứ 2–6 và
 * Ngày làm thay, kể cả ngày lễ) một dòng cho mỗi
 * người được tính như bảng công và còn trong hạn. Ngày không có bản ghi chấm công vẫn có dòng, giờ trống.
 */
async function timesheetRows(ctx: JobContext, workDate: LocalDate): Promise<TimesheetRow[]> {
  const start = firstDayOf(previousMonthOf(workDate));
  const from = start < ctx.config.goLiveDate ? ctx.config.goLiveDate : start;
  const [people, records, requests, calendar] = await Promise.all([
    ctx.employees.list(),
    ctx.attendance.listInRange(from, workDate),
    ctx.requests.listInRange(from, workDate),
    loadCalendar(ctx, from, workDate),
  ]);
  const byId = new Map(records.map((r) => [r.recordId, r]));
  const graces = new Map(requests.filter((q) => q.type === 'LATE_GRACE').map((q) => [q.requestId, q]));
  const sorted = [...people].sort((a, b) => a.personnelId.localeCompare(b.personnelId));
  const rows: TimesheetRow[] = [];
  for (let date = from; date <= workDate; date = addDays(date, 1)) {
    if (ctx.rules.isWeekend(date, calendar)) continue;
    for (const e of sorted) {
      if (isEligible(e, date)) rows.push(rowOf(ctx, e, date, byId.get(recordIdOf(date, e.personnelId)), graces));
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
 *
 * Lượt tay (`trigger.kind === 'manual'`) báo kết quả vào Nhóm Admin cả khi thành công.
 */
export async function syncTimesheet(
  ctx: JobContext,
  run: Pick<SendRun, 'workDate' | 'mode' | 'now'> & { budgetMs: number; trigger: TimesheetSyncTrigger },
): Promise<void> {
  const { timesheet } = ctx;
  if (timesheet === null) {
    ctx.logger.info('Sync Bảng giờ đang tắt (chưa đặt TIMESHEET_FLOW_URL)', { workDate: run.workDate });
    return;
  }
  const windowRows = await timesheetRows(ctx, run.workDate);
  const storedHashes = await ctx.timesheetHashes.get(windowRows.map((r) => r.key));
  const changed = windowRows
    .map((row) => ({ row, hash: hashOf(row) }))
    .filter((entry) => storedHashes.get(entry.row.key) !== entry.hash);
  const stopAt = run.now.getTime() + run.budgetMs - TIMESHEET_BATCH_TIMEOUT_MS;
  let failed = 0;
  let unsent = 0;
  let firstError: string | null = null;
  for (let i = 0; i < changed.length; i += TIMESHEET_BATCH_SIZE) {
    if (ctx.clock.now().getTime() > stopAt) {
      unsent = changed.length - i;
      break;
    }
    const batchEntries = changed.slice(i, i + TIMESHEET_BATCH_SIZE);
    const batchRows = batchEntries.map((entry) => entry.row);
    const result = await timesheet.writeRows(batchRows).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    if (result.ok) {
      await ctx.timesheetHashes.save(batchEntries.map(({ row, hash }) => ({ key: row.key, hash })));
      continue;
    }
    failed += batchRows.length;
    firstError ??= result.error;
    ctx.logger.error('Gửi lô Bảng giờ lỗi', { workDate: run.workDate, rows: batchRows.length, error: clip(result.error, 500) });
  }
  ctx.logger.info('Đã sync Bảng giờ', {
    workDate: run.workDate,
    rows: windowRows.length,
    changed: changed.length,
    failed,
    unsent,
  });
  const manual = run.trigger.kind === 'manual';
  // Lượt tay có khóa cảnh báo riêng: không chặn cảnh báo lỗi của lượt 23:00 cùng ngày, và mỗi lần bấm đều có kết quả.
  const alertId = manual ? `TIMESHEET-SYNC-MANUAL-${run.now.getTime()}` : `TIMESHEET-SYNC-${run.workDate}`;
  const label =
    run.trigger.kind === 'manual'
      ? `The manual timesheet sync started by ${run.trigger.requestedBy}`
      : `The 23:00 timesheet sync for ${run.workDate}`;
  if (failed + unsent === 0) {
    if (manual) {
      await sendAdminAlert(
        ctx,
        run,
        alertId,
        `${label} pushed ${changed.length} changed rows to SharePoint (${windowRows.length} rows checked).`,
      );
    }
    return;
  }
  const reasons = [
    ...(firstError === null ? [] : [`First error: ${clip(firstError, 500)}`]),
    ...(unsent === 0 ? [] : [`Stopped at the ${run.budgetMs / 60_000}-minute time limit; the rest is sent at the next run.`]),
  ];
  await sendAdminAlert(
    ctx,
    run,
    alertId,
    `${label} could not push ${failed + unsent} of ${changed.length} rows to SharePoint. ${reasons.join(' ')}`,
  );
}
