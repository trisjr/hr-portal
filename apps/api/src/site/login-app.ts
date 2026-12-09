import { Hono } from 'hono';
import { hasAdminRights } from '../shared/model/employee.js';
import type { LoginService } from '../shared/ports/login.js';
import { clientIp } from './client-ip.js';
import type { SiteDeps } from './deps.js';
import { invalidLinkPage, loginPage, requestedPage, verifyPage } from './login-pages.js';
import { pathOf, safeReturnTo } from './return-to.js';
import { endSession, readSessionAndRenew, startSession } from './session.js';
import { resolveViewer } from './viewer.js';

const BAD_REQUEST = 'Invalid request.';
const NOT_FOUND = 'Not found.';
const FORBIDDEN = 'Only Admin and CEO can download the timesheet export.';
const EXPORT_NAME = /^[A-Za-z0-9._-]+\.xlsx$/;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const field = (body: Record<string, unknown>, name: string) => {
  const value = body[name];
  return typeof value === 'string' ? value : '';
};

/** Đăng nhập magic link (spec mục 7): `/dang-nhap`, `/auth/request`, `/auth/verify`, `/auth/logout`. */
export function createLoginApp(deps: SiteDeps, login: LoginService): Hono {
  const { site } = deps.config;
  const origin = new URL(site.baseUrl).origin;
  const app = new Hono();

  app.get('/dang-nhap', (c) => c.html(loginPage(safeReturnTo(c.req.query('returnTo')))));

  app.post('/auth/request', async (c) => {
    if (c.req.header('Origin') !== origin) return c.text(BAD_REQUEST, 403);
    const body = await c.req.parseBody();
    const returnTo = field(body, 'returnTo');
    await login.requestLink({ email: field(body, 'email'), ip: clientIp(c, site.trustPrivateProxy), returnTo: returnTo === '' ? undefined : returnTo });
    return c.html(requestedPage());
  });

  // Chỉ dựng trang có nút, không dùng token: trình xem trước link của Teams mở GET này.
  app.get('/auth/verify', (c) => {
    c.header('Cache-Control', 'no-store');
    // Không dùng `no-referrer`: khi đó trình duyệt gửi `Origin: null` lúc POST form và bị 403.
    c.header('Referrer-Policy', 'same-origin');
    return c.html(verifyPage(c.req.query('token') ?? '', safeReturnTo(c.req.query('returnTo'))));
  });

  app.post('/auth/verify', async (c) => {
    if (c.req.header('Origin') !== origin) return c.text(BAD_REQUEST, 403);
    const body = await c.req.parseBody();
    const email = await login.consume(field(body, 'token'));
    if (email === null) {
      c.header('Cache-Control', 'no-store');
      return c.html(invalidLinkPage(), 400);
    }
    await startSession(c, site, deps.clock, email);
    return c.redirect(safeReturnTo(field(body, 'returnTo')), 302);
  });

  app.post('/auth/logout', (c) => {
    if (c.req.header('Origin') !== origin) return c.text(BAD_REQUEST, 403);
    endSession(c);
    return c.redirect('/dang-nhap', 302);
  });

  return app;
}

/** `GET /exports/:name`: tải file xuất công, chỉ Admin, CEO hoặc owner. */
export function createExportsApp(deps: SiteDeps): Hono {
  const { site } = deps.config;
  const app = new Hono();

  app.get('/exports/:name', async (c) => {
    const upn = await readSessionAndRenew(c, site, deps.clock);
    if (upn === null) return c.redirect(`/dang-nhap?returnTo=${encodeURIComponent(pathOf(c.req.url))}`, 302);
    const viewer = await resolveViewer(deps, upn);
    if (!viewer.isOwner && (viewer.employee === null || !hasAdminRights(viewer.employee.role))) return c.text(FORBIDDEN, 403);
    const name = c.req.param('name');
    if (!EXPORT_NAME.test(name)) return c.text(NOT_FOUND, 404);
    const content = await deps.exportReader.read(name);
    if (content === null) return c.text(NOT_FOUND, 404);
    c.header('Content-Type', XLSX);
    c.header('Content-Disposition', `attachment; filename="${name}"`);
    c.header('Cache-Control', 'no-store');
    return c.body(new Uint8Array(content));
  });

  return app;
}
