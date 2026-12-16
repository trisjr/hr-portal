import { monthClosesAt, monthOf } from '../../jobs/schedule.js';
import { formatDate, formatTime } from '../../shared/format.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { hasAdminRights, type Employee } from '../../shared/model/employee.js';
import type { ActionData } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { reopenAbsentShift } from '../handlers/absence.js';
import { notice, type BotDeps } from '../deps.js';
import { ADMIN_ONLY, SLOT_LABELS } from '../labels.js';
import { inShiftOf, removePunch } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';

type RemovePunch = Extract<ActionData, { verb: 'removePunch' }>;

/** Xóa mốc trên trang `/admin/cham-ho`: gỡ một mốc chấm hộ, slot trống lại và ngày được tính công lại. */
export async function submitRemovePunch(deps: BotDeps, actor: Employee, a: RemovePunch): Promise<ActionResult> {
  const now = deps.clock.now();
  if (!hasAdminRights(actor.role)) return notice(ADMIN_ONLY);
  const reason = a.reason.trim();
  if (reason === '') return notice('Reason is required.');
  const employee = (await deps.employees.list()).find((e) => e.personnelId === a.personnelId);
  if (!employee) return notice('Select an employee.');

  const label = SLOT_LABELS[a.slot];
  const current = await deps.attendance.get(recordIdOf(a.workDate, employee.personnelId));
  const old = current?.[a.slot] ?? null;
  if (current === null || old === null) {
    return notice(`${employee.fullName} has no ${label} on ${formatDate(a.workDate)}. Nothing to remove.`);
  }
  if (current.punchOrigins[a.slot]?.trigger !== 'proxy') {
    return notice(`Only a proxy-punched punch can be removed. ${label} on ${formatDate(a.workDate)} was not recorded by proxy punch.`);
  }
  if (now >= monthClosesAt(monthOf(a.workDate))) return notice('This month is closed. Punches can no longer be removed.');

  const { changes } = await writeDay(deps, {
    employee,
    workDate: a.workDate,
    now,
    actor: actor.personnelId,
    reason,
    apply: (record) => (record === null ? { record: current, changes: [] } : removePunch(record, a.slot)),
  });
  const shift = inShiftOf(a.slot);
  if (changes.length > 0 && shift !== null) {
    await reopenAbsentShift(deps, { person: employee, workDate: a.workDate, shift, actor: actor.personnelId, reason, now });
  }
  const removed = changes[0]?.oldValue ?? old;
  return viewResult({
    kind: 'notice',
    title: 'Remove punch',
    lines: [
      changes.length > 0
        ? `Removed ${label} (${formatTime(removed)}) on ${formatDate(a.workDate)} for ${employee.fullName} (${employee.personnelId}).`
        : `${label} on ${formatDate(a.workDate)} for ${employee.fullName} changed meanwhile; no changes made.`,
    ],
  });
}
