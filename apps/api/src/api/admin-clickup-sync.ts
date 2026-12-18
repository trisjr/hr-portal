import type { AdminClickUpSyncDto } from '@hr-portal/contract';
import { syncWeek } from '../clickup/archive-sync.js';
import { isoWeekLabel, parseIsoWeek } from '../shared/model/clickup-archive.js';
import { findUnit } from '../shared/model/unit.js';
import type { ClickUpSiteDeps } from './clickup-sync.js';
import { clickUpTaskDto } from './serialize.js';

export const CLICKUP_NOBODY_ON = 'Nobody in this Unit has Sync ClickUp on, so nothing was synced.';
const BAD_WEEK = 'Week must be in YYYY-Www format, e.g. 2026-W50.';
const NO_UNIT = 'Unit not found.';
const NO_EMPLOYEE = 'Employee not found.';

/**
 * Admin sync tuần `week` cho cả Unit `unitId`, hoặc chỉ người `personnelId` của Unit đó (ADR 0005). Chỉ sync người đã
 * bật Sync ClickUp, lần lượt từng người. Chọn người chưa bật, hoặc Unit không ai bật, thì từ chối và không gọi ClickUp.
 */
export async function adminClickUpSync(
  deps: ClickUpSiteDeps,
  body: Record<string, unknown>,
): Promise<{ kind: 'ok'; value: AdminClickUpSyncDto } | { kind: 'invalid'; error: string }> {
  const { unitId, personnelId } = body;
  const unit = typeof unitId === 'string' ? await findUnit(deps.units, unitId) : undefined;
  if (unit === undefined) return { kind: 'invalid', error: NO_UNIT };
  const week = typeof body.week === 'string' ? parseIsoWeek(body.week) : null;
  if (week === null) return { kind: 'invalid', error: BAD_WEEK };

  const employees = await deps.employees.list();
  let people = employees.filter((e) => e.unit?.id === unit.id && e.clickUpSyncEnabled);
  if (personnelId !== undefined) {
    const person = employees.find((e) => e.personnelId === personnelId);
    if (person === undefined) return { kind: 'invalid', error: NO_EMPLOYEE };
    if (person.unit?.id !== unit.id) return { kind: 'invalid', error: `${person.fullName} is not in ${unit.name}.` };
    if (!person.clickUpSyncEnabled) return { kind: 'invalid', error: `${person.fullName} has not turned Sync ClickUp on.` };
    people = [person];
  }
  if (people.length === 0) return { kind: 'invalid', error: CLICKUP_NOBODY_ON };

  const results: AdminClickUpSyncDto['people'] = [];
  for (const person of people) {
    const r = await syncWeek(deps, person, week, 'manual');
    // Đã lọc người bật Sync ClickUp nên không có `off`.
    if (r.outcome === 'off') continue;
    results.push({ personnelId: person.personnelId, fullName: person.fullName, outcome: r.outcome, error: r.error, tasks: r.tasks.map(clickUpTaskDto) });
  }
  return { kind: 'ok', value: { week: isoWeekLabel(week), unit: unit.name, people: results } };
}
