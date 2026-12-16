import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import { loadCalendar, type WorkCalendar } from '../shared/calendar.js';
import type { CardTarget } from '../shared/ports/card-sender.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import { adminTargets } from '../jobs/recipients.js';
import type { BotDeps } from './deps.js';
import { PUNCH_COLUMN, type PunchChange } from './punches.js';

export interface DayContext {
  /** Chỉ của người đó, ngày đó. */
  leaves: Leave[];
  /** Lịch của [`workDate`, `workDate + 31`] (G5). */
  calendar: WorkCalendar;
  /** Chỉ của người đó, ngày đó. */
  requests: HrRequest[];
}

export async function loadDayContext(deps: BotDeps, personnelId: string, workDate: LocalDate): Promise<DayContext> {
  const [leaves, calendar, requests] = await Promise.all([
    deps.leaves.listInRange(workDate, workDate),
    loadCalendar(deps, workDate, addDays(workDate, 31)),
    deps.requests.listInRange(workDate, workDate),
  ]);
  return {
    leaves: leaves.filter((l) => l.personnelId === personnelId),
    calendar,
    requests: requests.filter((r) => r.personnelId === personnelId),
  };
}

/** Ngữ cảnh đọc lần sau trùng lần trước thì không cần tính lại; thứ tự phần tử không quan trọng. */
function sameContext(a: DayContext, b: DayContext): boolean {
  const key = (c: DayContext) =>
    JSON.stringify([[c.leaves, c.requests].map((xs) => xs.map((x) => JSON.stringify(x)).sort()), c.calendar]);
  return key(a) === key(b);
}

/** Số lượt `mutate` tính lại tối đa khi nghỉ phép, ngày lễ, đơn đổi trong lúc ghi. */
export const MAX_RECOMPUTE_PASSES = 3;

export interface DayWrite {
  employee: Employee;
  workDate: LocalDate;
  now: Date;
  /** PersonnelID người thao tác, ghi vào log. */
  actor: string;
  reason: string | null;
  /** Thuần: không đọc clock, không I/O, không sửa `current`. */
  apply(current: AttendanceRecord | null, ctx: DayContext): { record: AttendanceRecord; changes: PunchChange[] };
}

/** Cách duy nhất để handler ghi `HR_Attendance_Records`: ghi mốc, tính lại công, rồi ghi log điều chỉnh. */
export async function writeDay(
  deps: BotDeps,
  w: DayWrite,
): Promise<{ record: AttendanceRecord; changes: PunchChange[] }> {
  const ctx = await loadDayContext(deps, w.employee.personnelId, w.workDate);
  const recordId = recordIdOf(w.workDate, w.employee.personnelId);
  const compute = (record: AttendanceRecord, c: DayContext): AttendanceRecord => ({
    ...record,
    ...deps.rules.computeDay({
      now: w.now,
      workDate: w.workDate,
      goLiveDate: deps.config.goLiveDate,
      employee: w.employee,
      record,
      leaves: c.leaves,
      calendar: c.calendar,
      requests: c.requests,
      shifts: deps.config.shifts,
    }),
  });
  // `mutate` có thể gọi `fn` nhiều lần; chỉ lần cuối là bản được ghi (B1).
  let last: PunchChange[] = [];
  let record = await deps.attendance.mutate(recordId, (current) => {
    const r = w.apply(current, ctx);
    last = r.changes;
    return compute(r.record, ctx);
  });
  record = await recomputeIfStale(deps, w, recordId, record, ctx, compute);

  const entries = toLogEntries(last, {
    at: w.now,
    actor: w.actor,
    subject: w.employee.personnelId,
    recordId,
    reason: w.reason,
  });
  if (entries.length > 0) {
    try {
      await deps.logs.append(entries);
    } catch (e) {
      // G3: lượt ghi vẫn thành công, chỉ báo Admin.
      deps.logger.error('Không ghi được HR_Adjustment_Logs', { recordId, error: String(e) });
      await alertAdmin(
        deps,
        `ADJ-LOG-${recordId}-${w.now.getTime()}`,
        `Failed to write ${entries.length} adjustment log entries for ${recordId}: ${String(e)}`,
        w.now,
      );
    }
  }
  return { record, changes: last };
}

/**
 * `ctx` đọc trước khi vào hàng đợi của `mutate`: một đơn đổi trạng thái trong lúc chờ (vd Admin duyệt
 * `LATE_GRACE`) làm cột tính toán lệch dữ liệu mới nhất (design mục 2, mục 5). Đọc lại; khác thì `mutate` lượt
 * chỉ tính lại công, không ghi mốc, không ra log. Lỗi ở đây không làm hỏng lượt ghi mốc đã xong: chỉ ghi log
 * service, job làm mới tính lại sau.
 */
async function recomputeIfStale(
  deps: BotDeps,
  w: DayWrite,
  recordId: string,
  written: AttendanceRecord,
  ctx: DayContext,
  compute: (record: AttendanceRecord, c: DayContext) => AttendanceRecord,
): Promise<AttendanceRecord> {
  let record = written;
  let used = ctx;
  try {
    for (let pass = 1; ; pass++) {
      const fresh = await loadDayContext(deps, w.employee.personnelId, w.workDate);
      if (sameContext(fresh, used)) return record;
      if (pass > MAX_RECOMPUTE_PASSES) {
        deps.logger.error('Ngữ cảnh ngày vẫn đổi sau số lượt tính lại tối đa', { recordId, passes: MAX_RECOMPUTE_PASSES });
        return record;
      }
      used = fresh;
      const prev = record;
      record = await deps.attendance.mutate(recordId, (current) => compute(current ?? prev, fresh));
    }
  } catch (e) {
    deps.logger.error('Không tính lại được bản ghi theo ngữ cảnh mới', { recordId, error: String(e) });
    return record;
  }
}

export function toLogEntries(
  changes: PunchChange[],
  c: { at: Date; actor: string; subject: string; recordId: string; reason: string | null },
): Omit<AdjustmentLog, 'id'>[] {
  return changes.flatMap((ch) => {
    if (ch.source === null) return [];
    return [
      {
        at: c.at,
        actor: c.actor,
        subject: c.subject,
        source: ch.source,
        recordId: c.recordId,
        field: PUNCH_COLUMN[ch.slot],
        oldValue: ch.oldValue?.toISOString() ?? null,
        newValue: ch.newValue?.toISOString() ?? null,
        reason: c.reason,
      },
    ];
  });
}

/** Gửi tới từng Admin và CEO `Active` và owner. Best-effort: lỗi gửi thì chỉ ghi log của service, không chặn người còn lại. */
export async function alertAdmin(deps: BotDeps, alertId: string, message: string, now: Date): Promise<void> {
  const intent = { kind: 'ADMIN_ALERT', workDate: localDateOf(now), alertId, message } as const;
  let targets: CardTarget[];
  try {
    targets = adminTargets(await deps.employees.list(), deps.config.ownerEmail);
  } catch (e) {
    deps.logger.error('Không gửi được ADMIN_ALERT', { alertId, error: String(e) });
    return;
  }
  for (const target of targets) {
    try {
      await deps.cards.send(target, intent);
    } catch (e) {
      deps.logger.error('Không gửi được ADMIN_ALERT', { alertId, error: String(e) });
    }
  }
}
