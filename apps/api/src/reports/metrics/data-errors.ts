import { datasetCalendar } from '../dataset-loader.js';
import type { AttendanceRecord } from '../../shared/model/attendance.js';
import type { NotificationKind } from '../../shared/model/notification.js';
import { sameUnit, unitNeedsHead } from '../../shared/model/unit.js';
import type { AttendanceRules } from '../../shared/ports/attendance-rules.js';
import type { ReportDataset } from '../../shared/ports/reports.js';
import type { LocalDate } from '../../shared/time.js';
import { LABELS } from '../labels.js';

export type DataErrorKind =
  | 'PUNCH_ORDER'
  | 'UNIT_HEAD_COUNT'
  | 'UNIT_MISSING'
  | 'INACTIVE_NO_END_DATE'
  | 'LEAVE_OVERLAP';

export interface DataError {
  kind: DataErrorKind;
  text: string;
}

const L = LABELS.dataErrors;

function punchPairs(
  r: AttendanceRecord,
  workingDay: boolean,
): { part: string; inAt: Date | null; outAt: Date | null }[] {
  if (workingDay) {
    return [
      { part: L.parts.morning, inAt: r.inMorning, outAt: r.outMorning },
      { part: L.parts.afternoon, inAt: r.inAfternoon, outAt: r.outAfternoon },
    ];
  }
  // Ngày không phải ngày làm việc: một khoảng từ In sáng tới Out chiều.
  return [{ part: L.parts.weekend, inAt: r.inMorning, outAt: r.outAfternoon }];
}

/** Lỗi dữ liệu của báo cáo Admin ngày `date` (design 11). */
export function dataErrors(dataset: ReportDataset, date: LocalDate, rules: AttendanceRules): DataError[] {
  const errors: DataError[] = [];
  const workingDay = rules.isWorkingDay(date, datasetCalendar(dataset));

  for (const r of dataset.records) {
    if (r.workDate !== date) continue;
    for (const { part, inAt, outAt } of punchPairs(r, workingDay)) {
      if (outAt === null) continue;
      if (inAt === null) {
        errors.push({ kind: 'PUNCH_ORDER', text: L.outWithoutIn(r.fullName, part) });
      } else if (outAt.getTime() < inAt.getTime()) {
        errors.push({ kind: 'PUNCH_ORDER', text: L.outBeforeIn(r.fullName, part) });
      }
    }
  }

  const active = dataset.employees.filter((e) => e.active);
  // Chỉ Unit còn người `Active`; gộp theo id, xếp theo tên.
  const units = [...new Map(active.flatMap((e) => (e.unit === null ? [] : [[e.unit.id, e.unit] as const]))).values()].sort(
    (a, b) => a.name.localeCompare(b.name),
  );
  for (const unit of units) {
    // Unit chỉ có Admin, CEO thì không cần Head.
    if (!unitNeedsHead(unit, active)) continue;
    const heads = active.filter((e) => sameUnit(e.unit, unit) && e.role === 'Head').length;
    if (heads !== 1) errors.push({ kind: 'UNIT_HEAD_COUNT', text: L.unitHeadCount(unit.name, heads) });
  }

  for (const e of active) {
    if (e.role === 'Head' && e.unit === null) {
      errors.push({ kind: 'UNIT_MISSING', text: L.unitMissing(e.fullName) });
    }
  }

  for (const e of dataset.employees) {
    if (!e.active && e.endDate === null) {
      errors.push({ kind: 'INACTIVE_NO_END_DATE', text: L.inactiveNoEndDate(e.fullName) });
    }
  }

  const names = new Map(dataset.employees.map((e) => [e.personnelId, e.fullName]));
  const coverage = new Map<string, number>();
  for (const leave of dataset.leaves) {
    if (leave.date !== date) continue;
    const shifts = leave.half === 'FULL_DAY' ? ['MORNING', 'AFTERNOON'] : [leave.half];
    for (const s of shifts) {
      const key = `${leave.personnelId}|${s}`;
      coverage.set(key, (coverage.get(key) ?? 0) + 1);
    }
  }
  for (const [key, count] of coverage) {
    if (count < 2) continue;
    const [personnelId, shift] = key.split('|') as [string, string];
    errors.push({
      kind: 'LEAVE_OVERLAP',
      text: L.leaveOverlap(names.get(personnelId) ?? personnelId, shift),
    });
  }

  return errors;
}

export interface NotificationFailure {
  recipient: string;
  kind: NotificationKind;
  /** `null` khi thông báo vẫn `QUEUED` quá 15 phút, flow chưa ghi lỗi. */
  error: string | null;
}

/** Thông báo còn `QUEUED` từ chừng này trở đi thì coi như chưa gửi được (design Power Automate mục 7). */
const PENDING_STALE_MS = 15 * 60_000;

/** Thông báo của ngày `date` gửi lỗi, hoặc `QUEUED` từ 15 phút trở lên tính tới `now`. */
export function notificationFailures(dataset: ReportDataset, date: LocalDate, now: Date): NotificationFailure[] {
  return dataset.notifications
    .filter(
      (n) =>
        n.workDate === date &&
        (n.status === 'FAILED' || (n.status === 'QUEUED' && now.getTime() - n.createdAt.getTime() >= PENDING_STALE_MS)),
    )
    .map((n) => ({ recipient: n.recipient, kind: n.kind, error: n.error }));
}
