// Chỉ test dùng.
import type { Hono } from 'hono';
import { serializeSigned } from 'hono/utils/cookie';
import type { LoginService } from '../shared/ports/login.js';
import type { SiteDeps } from './deps.js';
import { SESSION_COOKIE, sessionValue } from './session.js';

/** Origin của `SITE_BASE_URL` trong `testConfig` (harness) và `makeTestDeps`. */
export const TEST_ORIGIN = 'https://hr.example.com';

/** `LoginService` không làm gì: không gửi link, mọi token đều không hợp lệ. */
export const stubLogin: LoginService = {
  requestLink: () => Promise.resolve(),
  consume: () => Promise.resolve(null),
  issueLink: () => Promise.resolve(null),
};

/** Giá trị cho header `Cookie` của một phiên mới lập tại `now`; hết hạn theo `deps.clock`. */
export async function sessionCookie(deps: SiteDeps, upn: string, now: Date = deps.clock.now()): Promise<string> {
  const clock = { now: () => now };
  const header = await serializeSigned(SESSION_COOKIE, sessionValue(upn, clock), deps.config.site.sessionSecret);
  return header.split(';')[0]!;
}

/** POST form kèm `Origin` đúng; `cookie` bỏ trống là không có phiên. */
export function postForm(app: Pick<Hono, 'request'>, path: string, fields: Record<string, string>, cookie?: string) {
  const headers: Record<string, string> = { Origin: TEST_ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' };
  if (cookie) headers.Cookie = cookie;
  return app.request(path, { method: 'POST', headers, body: new URLSearchParams(fields).toString() });
}
