import type { LogworkProjectDto } from '@hr-portal/contract';
import type { LogworkProject } from '../shared/model/logwork.js';
import { groupChatIdOf } from '../shared/model/project-chat.js';
import type { LogworkProjectConflict, LogworkProjectPatch } from '../shared/ports/repos.js';
import type { SiteDeps } from '../site/deps.js';

export const MAX_PROJECT_NAME = 100;
export const MAX_PROJECT_CODE = 20;
export const MAX_PROJECT_DESCRIPTION = 500;
const NAME_REQUIRED = 'Enter a project name.';
const NAME_TOO_LONG = `Project name must be at most ${MAX_PROJECT_NAME} characters.`;
const BAD_ACTIVE = 'Active must be true or false.';
const BAD_CHAT =
  'Enter the link or ID of a Teams group chat. The ID looks like 19:...@thread.v2. Channels and 1-1 chats are not supported.';
const ADMIN_CHAT = 'This is the Admin group chat. Choose another group chat.';
const NOTHING_TO_CHANGE = 'Nothing to change.';
const BAD_ORDER = 'The project list has changed. Reload the page and try again.';
const BAD_IDS = 'ids must be a list of project IDs.';
const duplicate = (name: string) => `Project "${name}" already exists.`;
const duplicateCode = (code: string) => `Code "${code}" is already used by another project.`;

export type ProjectWrite<T> = { kind: 'ok'; value: T } | { kind: 'invalid'; error: string } | { kind: 'not-found' };

const toDto = (p: LogworkProject): LogworkProjectDto => ({
  id: p.id,
  name: p.name,
  active: p.active,
  code: p.code,
  description: p.description,
  chatId: p.chatId,
});

/** Tên đã cắt khoảng trắng, hoặc câu lỗi. */
function nameOf(value: unknown): { name: string } | { error: string } {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name === '') return { error: NAME_REQUIRED };
  if (name.length > MAX_PROJECT_NAME) return { error: NAME_TOO_LONG };
  return { name };
}

/** Luật của một trường chữ không bắt buộc: độ dài tối đa và câu lỗi. */
interface OptionalTextRule {
  max: number;
  notText: string;
  tooLong: string;
}

/** Mã ClickUp: không ép format. */
const PROJECT_CODE: OptionalTextRule = {
  max: MAX_PROJECT_CODE,
  notText: 'Code must be text.',
  tooLong: `Code must be at most ${MAX_PROJECT_CODE} characters.`,
};

/** Mô tả: chữ thuần. */
const DESCRIPTION: OptionalTextRule = {
  max: MAX_PROJECT_DESCRIPTION,
  notText: 'Description must be text.',
  tooLong: `Description must be at most ${MAX_PROJECT_DESCRIPTION} characters.`,
};

/** Chữ đã cắt khoảng trắng hai đầu (chuỗi rỗng hay `null` thành `null`), hoặc câu lỗi theo `rule`. */
function optionalTextOf(value: unknown, rule: OptionalTextRule): { value: string | null } | { error: string } {
  if (value === null) return { value: null };
  if (typeof value !== 'string') return { error: rule.notText };
  const text = value.trim();
  if (text.length > rule.max) return { error: rule.tooLong };
  return { value: text === '' ? null : text };
}

/** Nhóm dự án: ID hoặc URL group chat Teams, trả ID; rỗng hay `null` thành `null`. Không nhận Nhóm Admin (ADR 0018). */
function chatIdOf(value: unknown, adminChatId: string | null): { value: string | null } | { error: string } {
  if (value === null || (typeof value === 'string' && value.trim() === '')) return { value: null };
  const id = typeof value === 'string' ? groupChatIdOf(value) : null;
  if (id === null) return { error: BAD_CHAT };
  return id === adminChatId ? { error: ADMIN_CHAT } : { value: id };
}

function conflictError(conflict: LogworkProjectConflict, fields: LogworkProjectPatch): string {
  return conflict === 'duplicate-code' ? duplicateCode(fields.code!) : duplicate(fields.name!);
}

export async function projectList(deps: Pick<SiteDeps, 'logworkProjects'>): Promise<LogworkProjectDto[]> {
  return (await deps.logworkProjects.list()).map(toDto);
}

/** Thêm vào cuối danh sách, đang dùng. */
export async function addProject(
  deps: Pick<SiteDeps, 'logworkProjects' | 'adminChatId'>,
  body: Record<string, unknown>,
): Promise<ProjectWrite<LogworkProjectDto>> {
  const parsed = nameOf(body.name);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const code = 'code' in body ? optionalTextOf(body.code, PROJECT_CODE) : { value: null };
  if ('error' in code) return { kind: 'invalid', error: code.error };
  const description = 'description' in body ? optionalTextOf(body.description, DESCRIPTION) : { value: null };
  if ('error' in description) return { kind: 'invalid', error: description.error };
  const chatId = 'chatId' in body ? chatIdOf(body.chatId, deps.adminChatId) : { value: null };
  if ('error' in chatId) return { kind: 'invalid', error: chatId.error };
  const created = await deps.logworkProjects.add(parsed.name, {
    code: code.value,
    description: description.value,
    chatId: chatId.value,
  });
  return typeof created === 'string'
    ? { kind: 'invalid', error: conflictError(created, { name: parsed.name, code: code.value }) }
    : { kind: 'ok', value: toDto(created) };
}

/**
 * Đổi tên (`name`), đặt hoặc xóa mã ClickUp (`code`), mô tả (`description`) và Nhóm dự án (`chatId`) (chuỗi rỗng là
 * xóa) và/hoặc ngừng dùng, dùng lại (`active`); trường không gửi thì giữ nguyên. Các dòng logwork đã có giữ tên cũ.
 */
export async function updateProject(
  deps: Pick<SiteDeps, 'logworkProjects' | 'adminChatId'>,
  id: string,
  body: Record<string, unknown>,
): Promise<ProjectWrite<LogworkProjectDto>> {
  const patch: LogworkProjectPatch = {};
  if ('name' in body) {
    const parsed = nameOf(body.name);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.name = parsed.name;
  }
  if ('active' in body) {
    if (typeof body.active !== 'boolean') return { kind: 'invalid', error: BAD_ACTIVE };
    patch.active = body.active;
  }
  if ('code' in body) {
    const parsed = optionalTextOf(body.code, PROJECT_CODE);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.code = parsed.value;
  }
  if ('description' in body) {
    const parsed = optionalTextOf(body.description, DESCRIPTION);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.description = parsed.value;
  }
  if ('chatId' in body) {
    const parsed = chatIdOf(body.chatId, deps.adminChatId);
    if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
    patch.chatId = parsed.value;
  }
  if (Object.keys(patch).length === 0) return { kind: 'invalid', error: NOTHING_TO_CHANGE };
  const result = await deps.logworkProjects.update(id, patch);
  if (result === 'not-found') return { kind: 'not-found' };
  if (typeof result === 'string') return { kind: 'invalid', error: conflictError(result, patch) };
  return { kind: 'ok', value: toDto(result) };
}

/** Đặt thứ tự hiển thị: `ids` phải là đúng mọi dự án, kể cả ngừng dùng. Trả danh sách mới. */
export async function reorderProjects(
  deps: Pick<SiteDeps, 'logworkProjects'>,
  body: Record<string, unknown>,
): Promise<ProjectWrite<LogworkProjectDto[]>> {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
    return { kind: 'invalid', error: BAD_IDS };
  }
  if (!(await deps.logworkProjects.reorder(ids))) return { kind: 'invalid', error: BAD_ORDER };
  return { kind: 'ok', value: await projectList(deps) };
}
