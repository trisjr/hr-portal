import { monthClosesAt, monthOf } from '../../jobs/schedule.js';
import { formatDate, formatTime } from '../../shared/format.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { hasAdminRights, type Employee } from '../../shared/model/employee.js';
import type { ActionData } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { restoreAbsentShift } from '../handlers/absence.js';
import type { BotDeps } from '../deps.js';
import { SLOT_LABELS } from '../labels.js';
import { clearPunch, shiftOf } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';
import { ADMIN_ONLY } from './proxy.js';

type RemovePunch = Extract<ActionData, { verb: 'removePunch' }>;

const refuse = (text: string): ActionResult => ({ kind: 'message', text });

/** Xóa mốc trên trang `/admin/cham-ho`: gỡ một mốc chấm hộ, slot trống lại và ngày được tính công lại. */
export async function submitRemovePunch(deps: BotDeps, actor: Employee, a: RemovePunch): Promise<ActionResult> {
  const now = deps.clock.now();
  if (!hasAdminRights(actor.role)) return refuse(ADMIN_ONLY);
  const reason = a.reason.trim();
  if (reason === '') return refuse('Reason is required.');
  const employee = (await deps.employees.list()).find((e) => e.personnelId === a.personnelId);
  if (!employee) return refuse('Select an employee.');

  const label = SLOT_LABELS[a.slot];
  const current = await deps.attendance.get(recordIdOf(a.workDate, employee.personnelId));
  const old = current?.[a.slot] ?? null;
  if (current === null || old === null) {
    return refuse(`${employee.fullName} has no ${label} on ${formatDate(a.workDate)}. Nothing to remove.`);
  }
  if (current.punchOrigins[a.slot]?.trigger !== 'proxy') {
    return refuse(`Only a proxy-punched punch can be removed. ${label} on ${formatDate(a.workDate)} was not recorded by proxy punch.`);
  }
  if (now >= monthClosesAt(monthOf(a.workDate))) return refuse('This month is closed. Punches can no longer be removed.');

  const { changes } = await writeDay(deps, {
    employee,
    workDate: a.workDate,
    now,
    actor: actor.personnelId,
    reason,
    apply: (record) => (record === null ? { record: current, changes: [] } : clearPunch(record, a.slot)),
  });
  if (changes.length > 0 && (a.slot === 'inMorning' || a.slot === 'inAfternoon')) {
    const shift = shiftOf(a.slot);
    await restoreAbsentShift(deps, { person: employee, workDate: a.workDate, shift, actor: actor.personnelId, reason, now });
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
