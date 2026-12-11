import type { LogworkCategoryDto } from '@hr-portal/contract';
import type { LogworkCategory } from '../shared/model/logwork.js';
import type { LogworkCategoryConflict, LogworkCategoryPatch } from '../shared/ports/repos.js';
import type { SiteDeps } from '../site/deps.js';

export const MAX_CATEGORY_NAME = 100;
export const MAX_CLICKUP_CODE = 20;
export const MAX_CATEGORY_DESCRIPTION = 500;
const NAME_REQUIRED = 'Enter a category name.';
const NAME_TOO_LONG = `Category name must be at most ${MAX_CATEGORY_NAME} characters.`;
const BAD_ACTIVE = 'Active must be true or false.';
const NOTHING_TO_CHANGE = 'Nothing to change.';
const BAD_ORDER = 'The category list has changed. Reload the page and try again.';
const BAD_IDS = 'ids must be a list of category IDs.';
const CODE_TOO_LONG = `ClickUp code must be at most ${MAX_CLICKUP_CODE} characters.`;
const BAD_CODE = 'ClickUp code must be text.';
const DESCRIPTION_TOO_LONG = `Description must be at most ${MAX_CATEGORY_DESCRIPTION} characters.`;
const BAD_DESCRIPTION = 'Description must be text.';
const duplicate = (name: string) => `Category "${name}" already exists.`;
const duplicateCode = (code: string) => `ClickUp code "${code}" is already used by another category.`;

export type CategoryWrite<T> = { kind: 'ok'; value: T } | { kind: 'invalid'; error: string } | { kind: 'not-found' };

const toDto = (c: LogworkCategory): LogworkCategoryDto => ({
  id: c.id,
  name: c.name,
  active: c.active,
  clickUpCode: c.clickUpCode,
  description: c.description,
});

/** Tên đã cắt khoảng trắng, hoặc câu lỗi. */
function nameOf(value: unknown): { name: string } | { error: string } {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name === '') return { error: NAME_REQUIRED };
  if (name.length > MAX_CATEGORY_NAME) return { error: NAME_TOO_LONG };
  return { name };
}

/** Mã đã cắt khoảng trắng (chuỗi rỗng hay `null` thành `null`), hoặc câu lỗi. Không ép format. */
function clickUpCodeOf(value: unknown): { clickUpCode: string | null } | { error: string } {
  if (value === null) return { clickUpCode: null };
  if (typeof value !== 'string') return { error: BAD_CODE };
  const code = value.trim();
  if (code.length > MAX_CLICKUP_CODE) return { error: CODE_TOO_LONG };
  return { clickUpCode: code === '' ? null : code };
}

/** Mô tả đã cắt khoảng trắng hai đầu (chuỗi rỗng hay `null` thành `null`), hoặc câu lỗi. Chữ thuần. */
function descriptionOf(value: unknown): { description: string | null } | { error: string } {
  if (value === null) return { description: null };
  if (typeof value !== 'string') return { error: BAD_DESCRIPTION };
  const description = value.trim();
  if (description.length > MAX_CATEGORY_DESCRIPTION) return { error: DESCRIPTION_TOO_LONG };
  return { description: description === '' ? null : description };
}

function conflictError(conflict: LogworkCategoryConflict, fields: LogworkCategoryPatch): string {
  return conflict === 'duplicate-code' ? duplicateCode(fields.clickUpCode!) : duplicate(fields.name!);
}

export async function categoryList(deps: Pick<SiteDeps, 'logworkCategories'>): Promise<LogworkCategoryDto[]> {
  return (await deps.logworkCategories.list()).map(toDto);
}

/** Thêm vào cuối danh sách, đang dùng. */
export async function addCategory(
  deps: Pick<SiteDeps, 'logworkCategories'>,
  body: Record<string, unknown>,
): Promise<CategoryWrite<LogworkCategoryDto>> {
  const parsed = nameOf(body.name);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const code = 'clickUpCode' in body ? clickUpCodeOf(body.clickUpCode) : { clickUpCode: null };
  if ('error' in code) return { kind: 'invalid', error: code.error };
  const description = 'description' in body ? descriptionOf(body.description) : { description: null };
  if ('error' in description) return { kind: 'invalid', error: description.error };
  const created = await deps.logworkCategories.add(parsed.name, { ...code, ...description });
  return typeof created === 'string'
    ? { kind: 'invalid', error: conflictError(created, { name: parsed.name, ...code }) }
    : { kind: 'ok', value: toDto(created) };
}

/**
 * Đổi tên (`name`), đặt hoặc xóa mã ClickUp (`clickUpCode`) và mô tả (`description`) (chuỗi rỗng là xóa) và/hoặc ngừng
 * dùng, dùng lại (`active`); trường không gửi thì giữ nguyên. Các dòng logwork đã có giữ tên cũ.
 */
export async function updateCategory(
  deps: Pick<SiteDeps, 'logworkCategories'>,
  id: string,
  body: Record<string, unknown>,
): Promise<CategoryWrite<LogworkCategoryDto>> {
  const patch: LogworkCategoryPatch = {};
  if ('name' in body) {
    const parsed = nameOf(body.name);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.name = parsed.name;
  }
  if ('active' in body) {
    if (typeof body.active !== 'boolean') return { kind: 'invalid', error: BAD_ACTIVE };
    patch.active = body.active;
  }
  if ('clickUpCode' in body) {
    const parsed = clickUpCodeOf(body.clickUpCode);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.clickUpCode = parsed.clickUpCode;
  }
  if ('description' in body) {
    const parsed = descriptionOf(body.description);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.description = parsed.description;
  }
  if (Object.keys(patch).length === 0) return { kind: 'invalid', error: NOTHING_TO_CHANGE };
  const result = await deps.logworkCategories.update(id, patch);
  if (result === 'not-found') return { kind: 'not-found' };
  if (typeof result === 'string') return { kind: 'invalid', error: conflictError(result, patch) };
  return { kind: 'ok', value: toDto(result) };
}

/** Đặt thứ tự hiển thị: `ids` phải là đúng mọi hạng mục, kể cả ngừng dùng. Trả danh sách mới. */
export async function reorderCategories(
  deps: Pick<SiteDeps, 'logworkCategories'>,
  body: Record<string, unknown>,
): Promise<CategoryWrite<LogworkCategoryDto[]>> {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
    return { kind: 'invalid', error: BAD_IDS };
  }
  if (!(await deps.logworkCategories.reorder(ids))) return { kind: 'invalid', error: BAD_ORDER };
  return { kind: 'ok', value: await categoryList(deps) };
}
