import {
  PERSONAL_ACCESS_TOKEN_LIFETIMES,
  type PersonalAccessTokenCreatedDto,
  type PersonalAccessTokenDto,
} from '@hr-portal/contract';
import { randomBytes } from 'node:crypto';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import { hashPersonalAccessToken, type PersonalAccessToken } from '../shared/model/personal-access-token.js';
import type { Clock } from '../shared/ports/clock.js';
import type { PersonalAccessTokenStore } from '../shared/ports/personal-access-tokens.js';
import type { Viewer } from '../site/viewer.js';
import { canManageEmployees } from './employees.js';

export const PERSONAL_ACCESS_TOKENS_FORBIDDEN = 'Only active employees can manage personal tokens.';
const BAD_NAME = 'Name must be 1 to 100 characters.';
const BAD_DAYS = `days must be one of ${PERSONAL_ACCESS_TOKEN_LIFETIMES.join(', ')}.`;
const BAD_CAN_SEND = 'canSendMessages must be true or false.';
const BAD_CAN_MANAGE_HOLIDAYS = 'canManageHolidays must be true or false.';
const HOLIDAYS_FORBIDDEN = 'Only owner, Admin and CEO can create a token that manages holidays.';
const BAD_CAN_MANAGE_PROJECTS = 'canManageProjects must be true or false.';
const PROJECTS_FORBIDDEN = 'Only Admin and CEO can create a token that manages logwork projects.';
const MAX_NAME = 100;
const DAY_MS = 86_400_000;

/** Người có hồ sơ nhân viên đang xem hoặc đang gọi bằng token của mình. */
export type TokenOwner = Viewer & { employee: Employee };

/**
 * Quyền token đang có hiệu lực: quyền bật lúc tạo mà `owner` còn giữ vai được phép (ADR 0020, 0021). `/mcp` và danh sách
 * token trên trang cùng dùng, nên trang không bao giờ hiện quyền mà agent đã mất.
 */
export const effectiveTokenRights = (t: PersonalAccessToken, owner: TokenOwner) => ({
  canSendMessages: t.canSendMessages,
  canManageHolidays: t.canManageHolidays && canManageEmployees(owner),
  canManageProjects: t.canManageProjects && hasAdminRights(owner.employee.role),
});

/** Bản gửi trang của token `t` lúc `now`. Hết hạn khi `expiresAt <= now`, khớp `findUsable`. */
const toDto = (t: PersonalAccessToken, owner: TokenOwner, now: Date): PersonalAccessTokenDto => ({
  id: t.id,
  name: t.name,
  createdAt: t.createdAt.toISOString(),
  expiresAt: t.expiresAt.toISOString(),
  expired: t.expiresAt <= now,
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
  ...effectiveTokenRights(t, owner),
});

export async function listPersonalAccessTokens(
  d: { store: PersonalAccessTokenStore; clock: Clock },
  owner: TokenOwner,
): Promise<PersonalAccessTokenDto[]> {
  const now = d.clock.now();
  return (await d.store.listOwn(owner.employee.personnelId)).map((t) => toDto(t, owner, now));
}

/**
 * Tạo token `{ name, days, canSendMessages?, canManageHolidays?, canManageProjects? }` cho `owner`; không gửi quyền nào thì
 * token không có quyền đó. Xin quyền quản lý Ngày lễ mà `owner` không quản lý được Ngày lễ thì từ chối (ADR 0020).
 * Quyền quản lý Dự án logwork chỉ cho Admin và CEO (ADR 0021). Token 32 byte ngẫu nhiên chỉ trả ở đây; kho giữ hash.
 */
export async function createPersonalAccessToken(
  d: { store: PersonalAccessTokenStore; clock: Clock },
  owner: TokenOwner,
  body: Record<string, unknown>,
): Promise<{ kind: 'ok'; value: PersonalAccessTokenCreatedDto } | { kind: 'invalid' | 'forbidden'; error: string }> {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name === '' || name.length > MAX_NAME) return { kind: 'invalid', error: BAD_NAME };
  const days = PERSONAL_ACCESS_TOKEN_LIFETIMES.find((n) => n === body.days);
  if (days === undefined) return { kind: 'invalid', error: BAD_DAYS };
  const canSendMessages = 'canSendMessages' in body ? body.canSendMessages : false;
  if (typeof canSendMessages !== 'boolean') return { kind: 'invalid', error: BAD_CAN_SEND };
  const canManageHolidays = 'canManageHolidays' in body ? body.canManageHolidays : false;
  if (typeof canManageHolidays !== 'boolean') return { kind: 'invalid', error: BAD_CAN_MANAGE_HOLIDAYS };
  if (canManageHolidays && !canManageEmployees(owner)) return { kind: 'forbidden', error: HOLIDAYS_FORBIDDEN };
  const canManageProjects = 'canManageProjects' in body ? body.canManageProjects : false;
  if (typeof canManageProjects !== 'boolean') return { kind: 'invalid', error: BAD_CAN_MANAGE_PROJECTS };
  if (canManageProjects && !hasAdminRights(owner.employee.role)) return { kind: 'forbidden', error: PROJECTS_FORBIDDEN };
  const secret = randomBytes(32).toString('base64url');
  const now = d.clock.now();
  const token = await d.store.create({
    personnelId: owner.employee.personnelId,
    name,
    tokenHash: hashPersonalAccessToken(secret),
    createdAt: now,
    expiresAt: new Date(now.getTime() + days * DAY_MS),
    canSendMessages,
    canManageHolidays,
    canManageProjects,
  });
  return { kind: 'ok', value: { token: toDto(token, owner, now), secret } };
}
