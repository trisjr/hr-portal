import { monthClosesAt, monthOf } from '../../jobs/schedule.js';
import { loadCalendar } from '../../shared/calendar.js';
import { hasAdminRights, type Employee } from '../../shared/model/employee.js';
import { formatDate } from '../../shared/format.js';
import { addDays, instantAt, localDateOf, type LocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { writeDay } from '../day-write.js';
import { voidAbsentShift } from '../handlers/absence.js';
import { notice, type BotDeps } from '../deps.js';
import { PROXY_ADMIN_ONLY, SLOT_LABELS } from '../labels.js';
import { applyPunch, inShiftOf, shiftOf } from '../punches.js';
import { viewResult, type ActionResult } from '../view.js';

type Proxy = Extract<ActionData, { verb: 'proxy' }>;

const inScope = (e: Employee, date: LocalDate) =>
  e.active && e.attendanceRequired && e.startDate <= date && (e.endDate === null || e.endDate >= date);

/** Ghi một mốc chấm hộ; mốc In thì ca vắng của ca đó thôi là ca vắng. */
async function proxyWrite(deps: BotDeps, actor: Employee, a: Proxy, employee: Employee, now: Date, overwrite: boolean) {
  const at = instantAt(a.workDate, a.time);
  const written = await writeDay(deps, {
    employee,
    workDate: a.workDate,
    now,
    actor: actor.personnelId,
    reason: a.reason.trim(),
    apply: (current) =>
      applyPunch({
        current,
        employee,
        workDate: a.workDate,
        slot: a.slot,
        at,
        trigger: 'proxy',
        device: null,
        overwrite,
      }),
  });
  const shift = inShiftOf(a.slot);
  if (written.changes.length > 0 && shift !== null) {
    await voidAbsentShift(deps, { person: employee, workDate: a.workDate, shift, inAt: at, actor: actor.personnelId, now });
  }
  return written;
}

/** Chấm hộ, trang `/admin/cham-ho` (design mục 9, C13). */
export async function submitProxy(deps: BotDeps, actor: Employee, a: Proxy): Promise<ActionResult> {
  const now = deps.clock.now();
  if (!hasAdminRights(actor.role)) return notice(PROXY_ADMIN_ONLY);
  if (a.reason.trim() === '') return notice('Reason is required.');
  if (a.workDate > localDateOf(now)) return notice('Cannot record a proxy punch for a future date.');
  if (now >= monthClosesAt(monthOf(a.workDate))) return notice('This month is closed. Proxy punches can no longer be recorded.');
  const what = `${SLOT_LABELS[a.slot]} at ${a.time} on ${formatDate(a.workDate)}`;

  const employees = await deps.employees.list();
  if (a.mode === 'one') {
    const employee = employees.find((e) => e.personnelId === a.personnelId);
    if (!employee) return notice('Select an employee.');
    const { changes } = await proxyWrite(deps, actor, a, employee, now, true);
    return viewResult({
      kind: 'notice',
      title: 'Proxy punch',
      lines: [
        changes.length > 0
          ? `Recorded ${what} for ${employee.fullName} (${employee.personnelId}).`
          : `${employee.fullName} already has ${what}; no changes made.`,
      ],
    });
  }

  const calendar = await loadCalendar(deps, a.workDate, addDays(a.workDate, 31));
  if (!deps.rules.isWorkingDay(a.workDate, calendar)) {
    return notice('Company-wide mode does not apply to holidays or weekends.');
  }
  const shift = shiftOf(a.slot);
  const leaves = await deps.leaves.listInRange(a.workDate, a.workDate);
  const onLeave = new Set(
    leaves.filter((l) => l.half === 'FULL_DAY' || l.half === shift).map((l) => l.personnelId),
  );
  const targets = employees.filter((e) => inScope(e, a.workDate));
  const toWrite = targets.filter((e) => !onLeave.has(e.personnelId));
  // Mỗi người ghi độc lập: một người lỗi không làm hỏng lượt ghi của người khác.
  const results = await Promise.allSettled(toWrite.map((e) => proxyWrite(deps, actor, a, e, now, false)));
  let written = 0;
  let unchanged = 0;
  const failed: Employee[] = [];
  results.forEach((r, i) => {
    const employee = toWrite[i]!;
    if (r.status === 'rejected') {
      deps.logger.error('Chấm công hộ lỗi', { personnelId: employee.personnelId, workDate: a.workDate, error: String(r.reason) });
      failed.push(employee);
    } else if (r.value.changes.length > 0) written++;
    else unchanged++;
  });
  const lines = [
    `${what}.`,
    `Recorded: ${written} people.`,
    `Skipped (already punched): ${unchanged} people.`,
    `Skipped (on leave): ${targets.length - toWrite.length} people.`,
  ];
  if (failed.length > 0) {
    const names = failed.map((e) => `${e.fullName} (${e.personnelId})`).join(', ');
    lines.push(`Failed to record: ${failed.length} people: ${names}. Run this command again to retry for them.`);
  }
  return viewResult({ kind: 'notice', title: 'Company-wide proxy punch', lines });
}
