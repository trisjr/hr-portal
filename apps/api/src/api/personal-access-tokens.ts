import type { PersonalAccessTokenCreatedDto, PersonalAccessTokenDto } from '@hr-portal/contract';
import { createHash, randomBytes } from 'node:crypto';
import { logworkApplies, type Employee } from '../shared/model/employee.js';
import { PERSONAL_TOKEN_LIFETIMES, type PersonalAccessToken } from '../shared/model/personal-access-token.js';
import type { Clock } from '../shared/ports/clock.js';
import type { PersonalAccessTokenStore } from '../shared/ports/personal-access-tokens.js';

export const PERSONAL_ACCESS_TOKENS_FORBIDDEN = 'Only people who must log work can manage personal tokens.';
const BAD_NAME = 'Name must be 1 to 100 characters.';
const BAD_DAYS = `days must be one of ${PERSONAL_TOKEN_LIFETIMES.join(', ')}.`;
const MAX_NAME = 100;
const DAY_MS = 86_400_000;

/** SHA-256 của token: kho chỉ lưu giá trị này, như token đăng nhập. */
export const hashPersonalAccessToken = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Người được có token cá nhân và được `/mcp` nhận là người gọi: `Active` và phải logwork (ADR 0010). */
export const canUsePersonalAccessTokens = (e: Employee | null): e is Employee => e !== null && e.active && logworkApplies(e);

const toDto = (t: PersonalAccessToken): PersonalAccessTokenDto => ({
  id: t.id,
  name: t.name,
  createdAt: t.createdAt.toISOString(),
  expiresAt: t.expiresAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});

export async function listPersonalAccessTokens(store: PersonalAccessTokenStore, owner: Employee): Promise<PersonalAccessTokenDto[]> {
  return (await store.listOwn(owner.personnelId)).map(toDto);
}

/** Tạo token `{ name, days }` cho `owner`. Token 32 byte ngẫu nhiên chỉ trả ở đây; kho giữ hash. */
export async function createPersonalAccessToken(
  d: { store: PersonalAccessTokenStore; clock: Clock },
  owner: Employee,
  body: Record<string, unknown>,
): Promise<{ kind: 'ok'; value: PersonalAccessTokenCreatedDto } | { kind: 'invalid'; error: string }> {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name === '' || name.length > MAX_NAME) return { kind: 'invalid', error: BAD_NAME };
  const days = PERSONAL_TOKEN_LIFETIMES.find((n) => n === body.days);
  if (days === undefined) return { kind: 'invalid', error: BAD_DAYS };
  const secret = randomBytes(32).toString('base64url');
  const now = d.clock.now();
  const token = await d.store.create({
    personnelId: owner.personnelId,
    name,
    tokenHash: hashPersonalAccessToken(secret),
    createdAt: now,
    expiresAt: new Date(now.getTime() + days * DAY_MS),
  });
  return { kind: 'ok', value: { token: toDto(token), secret } };
}
