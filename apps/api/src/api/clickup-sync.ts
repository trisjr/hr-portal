import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import { syncWeek } from '../clickup/archive-sync.js';
import { isoWeekLabel } from '../shared/model/clickup-archive.js';
import type { Employee } from '../shared/model/employee.js';
import type { ClickUpPort } from '../shared/ports/clickup.js';
import { isoWeekOf, localDateOf, type IsoWeek } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

export const CLICKUP_NO_UNIT = 'You are not in a Unit, so your logwork cannot be synced to ClickUp.';
export const CLICKUP_NO_FOLDER = 'Your Unit has no ClickUp Folder yet. Ask an Admin to set one.';
const BAD_ENABLED = 'enabled must be true or false.';

/** `SiteDeps` khi tính năng bản lưu ClickUp bật (có `CLICKUP_ARCHIVE_TOKEN`). */
export type ClickUpSiteDeps = SiteDeps & { clickUp: ClickUpPort };

/** Tuần ISO hiện tại theo giờ VN. */
export const currentIsoWeek = (deps: Pick<SiteDeps, 'clock'>): IsoWeek => isoWeekOf(localDateOf(deps.clock.now()));

/** Vì sao `employee` không bật được Sync ClickUp; `null` khi bật được. */
async function blockedReason(deps: ClickUpSiteDeps, employee: Employee): Promise<string | null> {
  if (employee.unit === null) return CLICKUP_NO_UNIT;
  const unit = (await deps.units.list()).find((u) => u.id === employee.unit!.id);
  return unit?.clickUpFolderId == null ? CLICKUP_NO_FOLDER : null;
}

/** Sync ClickUp của `employee` cho tuần `week`: cờ bật, lý do không bật được, lần sync gần nhất, link các task. */
export async function clickUpWeek(deps: ClickUpSiteDeps, employee: Employee, week: IsoWeek): Promise<ClickUpSyncWeekDto> {
  const [blocked, status, archives] = await Promise.all([
    blockedReason(deps, employee),
    deps.clickUpArchives.getStatus(employee.personnelId, week),
    deps.clickUpArchives.listWeek(employee.personnelId, week),
  ]);
  return {
    week: isoWeekLabel(week),
    enabled: employee.clickUpSyncEnabled,
    blockedReason: blocked,
    lastSync: status && { at: status.at.toISOString(), outcome: status.outcome, error: status.error },
    tasks: archives
      .map((a) => ({ category: a.category, url: a.url }))
      .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0)),
  };
}

/**
 * Người xem bật, tắt Sync ClickUp cho mình. Bật thì lưu cờ rồi sync luôn tuần hiện tại; sync lỗi vẫn giữ cờ bật (lỗi nằm
 * trong `lastSync`). Tắt thì chỉ lưu cờ, không đụng task đã có. Không có Unit hay Folder thì không cho bật.
 */
export async function setClickUpSync(
  deps: ClickUpSiteDeps,
  employee: Employee,
  body: Record<string, unknown>,
): Promise<{ kind: 'ok'; value: ClickUpSyncWeekDto } | { kind: 'invalid'; error: string }> {
  const { enabled } = body;
  if (typeof enabled !== 'boolean') return { kind: 'invalid', error: BAD_ENABLED };
  if (enabled) {
    const blocked = await blockedReason(deps, employee);
    if (blocked !== null) return { kind: 'invalid', error: blocked };
  }
  await deps.hrWriter.upsertEmployee({ ...employee, clickUpSyncEnabled: enabled });
  await deps.refreshCache();
  const fresh = (await deps.employees.list()).find((e) => e.personnelId === employee.personnelId)!;
  const week = currentIsoWeek(deps);
  if (enabled) await syncWeek(deps, fresh, week, 'enable');
  return { kind: 'ok', value: await clickUpWeek(deps, fresh, week) };
}
