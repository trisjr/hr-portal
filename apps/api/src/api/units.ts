import type { UnitDto } from '@hr-portal/contract';
import type { Employee } from '../shared/model/employee.js';
import { findUnit, sameUnit, unitNeedsHead, type CatalogUnit } from '../shared/model/unit.js';
import type { SiteDeps } from '../site/deps.js';

const MAX_UNIT_NAME = 100;
const NAME_REQUIRED = 'Enter a Unit name.';
const NAME_TOO_LONG = `Unit name must be at most ${MAX_UNIT_NAME} characters.`;
const ACTIVE_REQUIRED = 'Active must be true or false.';
const ONE_CHANGE = 'Send either a new name or active, not both.';
const FOLDER_NOT_TEXT = 'ClickUp Folder id must be text.';
const CLICKUP_OFF = 'ClickUp archive is not set up on this server.';
const folderNotFound = (id: string) => `ClickUp Folder ${id} was not found.`;
const folderDenied = (id: string) => `The ClickUp token cannot access Folder ${id}.`;
const folderUnchecked = (id: string) => `Could not check ClickUp Folder ${id}. Try again later.`;
const duplicate = (name: string) => `Unit "${name}" already exists.`;
const hasActiveEmployees = (name: string) => `Unit "${name}" still has active employees. Move or deactivate them first.`;
const usedUnit = (name: string) => `Unit "${name}" has been used and cannot be deleted. Deactivate it instead.`;

/** `field`: lỗi thuộc ô Folder ClickUp; không có thì lỗi thuộc tên Unit. */
export type UnitWrite =
  | { kind: 'ok'; value: UnitDto }
  | { kind: 'invalid'; error: string; field?: 'clickUpFolderId' }
  | { kind: 'not-found' };

type UnitDeps = Pick<SiteDeps, 'units' | 'employees'>;
type FolderDeps = Pick<SiteDeps, 'clickUp' | 'logger'>;

type FolderInvalid = { kind: 'invalid'; error: string; field: 'clickUpFolderId' };
const folderInvalid = (error: string): FolderInvalid => ({ kind: 'invalid', error, field: 'clickUpFolderId' });

/** Head và số người suy ra từ nhân viên `Active` (qua cache), cùng luật lỗi `UNIT_HEAD_COUNT` của báo cáo Admin. */
function toDto(u: CatalogUnit, used: Set<string>, employees: Employee[]): UnitDto {
  const members = employees.filter((e) => e.active && sameUnit(e.unit, u));
  const heads = members
    .filter((e) => e.role === 'Head')
    .map((e) => e.fullName)
    .sort((a, b) => a.localeCompare(b));
  return {
    id: u.id,
    name: u.name,
    active: u.active,
    used: used.has(u.id),
    heads,
    activeMembers: members.length,
    needsHead: unitNeedsHead(u, members),
    clickUpFolderId: u.clickUpFolderId,
  };
}

/** DTO của một Unit vừa ghi, kèm `used` và nhân viên đọc lại. */
async function dtoOf(deps: UnitDeps, u: CatalogUnit): Promise<UnitDto> {
  const [used, employees] = await Promise.all([deps.units.usedIds(), deps.employees.list()]);
  return toDto(u, new Set(used), employees);
}

/** Tên đã cắt khoảng trắng, hoặc câu lỗi. */
function nameOf(value: unknown): { name: string } | { error: string } {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name === '') return { error: NAME_REQUIRED };
  if (name.length > MAX_UNIT_NAME) return { error: NAME_TOO_LONG };
  return { name };
}

/**
 * Folder ClickUp cần lưu theo body (ADR 0005): `keep` khi body không có `clickUpFolderId`, khi Folder không đổi so với
 * `current`, hoặc khi tính năng tắt mà Folder rỗng. Folder mới phải liệt kê được List trên ClickUp; rỗng hay `null` là xóa,
 * không gọi ClickUp.
 */
async function folderChange(
  deps: FolderDeps,
  body: Record<string, unknown>,
  current: string | null,
): Promise<{ kind: 'keep' } | { kind: 'set'; folderId: string | null } | FolderInvalid> {
  if (!('clickUpFolderId' in body)) return { kind: 'keep' };
  const raw = body.clickUpFolderId;
  if (raw !== null && typeof raw !== 'string') return folderInvalid(FOLDER_NOT_TEXT);
  const folderId = raw?.trim() || null;
  if (deps.clickUp === null) return folderId === null ? { kind: 'keep' } : folderInvalid(CLICKUP_OFF);
  if (folderId === current) return { kind: 'keep' };
  if (folderId === null) return { kind: 'set', folderId };
  const lists = await deps.clickUp.listLists(folderId);
  if (lists.ok) return { kind: 'set', folderId };
  if (lists.kind === 'notFound') return folderInvalid(folderNotFound(folderId));
  if (lists.kind === 'auth') return folderInvalid(folderDenied(folderId));
  deps.logger.error('Không kiểm tra được Folder ClickUp', { folderId, error: lists.error });
  return folderInvalid(folderUnchecked(folderId));
}

/** Lưu Folder ClickUp đã kiểm tra cho Unit vừa ghi; `keep` thì giữ nguyên. */
async function applyFolder(
  deps: UnitDeps,
  unit: CatalogUnit,
  change: { kind: 'keep' } | { kind: 'set'; folderId: string | null },
): Promise<CatalogUnit | 'not-found'> {
  return change.kind === 'keep' ? unit : deps.units.setClickUpFolder(unit.id, change.folderId);
}

/** Danh mục Unit (ADR 0004) theo tên, kể cả Unit ngừng dùng. */
export async function unitList(deps: UnitDeps): Promise<UnitDto[]> {
  const [units, used, employees] = await Promise.all([deps.units.list(), deps.units.usedIds(), deps.employees.list()]);
  const usedSet = new Set(used);
  return units.map((u) => toDto(u, usedSet, employees));
}

/**
 * Thêm Unit đang dùng. Tên cắt khoảng trắng, không trống, không trùng Unit đã có (không phân biệt hoa thường).
 * Có `clickUpFolderId` thì kiểm tra Folder trước khi thêm.
 */
export async function addUnit(deps: UnitDeps & FolderDeps, body: Record<string, unknown>): Promise<UnitWrite> {
  const parsed = nameOf(body.name);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const folder = await folderChange(deps, body, null);
  if (folder.kind === 'invalid') return folder;
  const created = await deps.units.add(parsed.name);
  if (created === null) return { kind: 'invalid', error: duplicate(parsed.name) };
  const saved = await applyFolder(deps, created, folder);
  return saved === 'not-found' ? { kind: 'not-found' } : { kind: 'ok', value: await dtoOf(deps, saved) };
}

/**
 * Đổi tên Unit, cùng luật tên như khi thêm; tên trùng Unit khác thì từ chối (không gộp). Ghi chú `UnitHistory` giữ nguyên.
 * Có `clickUpFolderId` thì đặt hoặc xóa Folder ClickUp; Folder sai thì không đổi gì, kể cả tên.
 */
export async function renameUnit(
  deps: UnitDeps & FolderDeps & Pick<SiteDeps, 'refreshCache'>,
  id: string,
  body: Record<string, unknown>,
): Promise<UnitWrite> {
  const parsed = nameOf(body.name);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const current = await findUnit(deps.units, id);
  if (current === undefined) return { kind: 'not-found' };
  const folder = await folderChange(deps, body, current.clickUpFolderId);
  if (folder.kind === 'invalid') return folder;
  const result = await deps.units.rename(id, parsed.name);
  if (result === 'not-found') return { kind: 'not-found' };
  if (result === 'duplicate') return { kind: 'invalid', error: duplicate(parsed.name) };
  const saved = await applyFolder(deps, result, folder);
  if (saved === 'not-found') return { kind: 'not-found' };
  // Cache nhân viên giữ tên Unit cũ; nạp lại để danh sách, báo cáo, bảng công thấy tên mới ngay.
  await deps.refreshCache();
  return { kind: 'ok', value: await dtoOf(deps, saved) };
}

/**
 * Ngừng dùng (`active: false`) hoặc dùng lại (`active: true`). Ngừng dùng bị từ chối khi Unit còn nhân viên Active.
 * Body chỉ đổi một thứ: có cả `name` thì từ chối, không lặng lẽ bỏ tên.
 */
export async function setUnitActive(deps: UnitDeps, id: string, body: Record<string, unknown>): Promise<UnitWrite> {
  if ('name' in body || 'clickUpFolderId' in body) return { kind: 'invalid', error: ONE_CHANGE };
  const { active } = body;
  if (typeof active !== 'boolean') return { kind: 'invalid', error: ACTIVE_REQUIRED };
  const result = await deps.units.setActive(id, active);
  if (result === 'not-found') return { kind: 'not-found' };
  if (result === 'in-use') return { kind: 'invalid', error: hasActiveEmployees(await nameOfUnit(deps, id)) };
  return { kind: 'ok', value: await dtoOf(deps, result) };
}

/** Xóa Unit chưa từng dùng; Unit đã có nhân viên hoặc bản ghi chấm công thì từ chối (ADR 0004). */
export async function removeUnit(deps: Pick<SiteDeps, 'units'>, id: string): Promise<UnitWrite | { kind: 'removed' }> {
  const result = await deps.units.remove(id);
  if (result === 'not-found') return { kind: 'not-found' };
  if (result === 'in-use') return { kind: 'invalid', error: usedUnit(await nameOfUnit(deps, id)) };
  return { kind: 'removed' };
}

/** Tên Unit `id` cho câu báo lỗi; Unit vừa bị xóa ở lượt khác thì trả chính id. */
async function nameOfUnit(deps: Pick<SiteDeps, 'units'>, id: string): Promise<string> {
  return (await deps.units.list()).find((u) => u.id === id)?.name ?? id;
}
