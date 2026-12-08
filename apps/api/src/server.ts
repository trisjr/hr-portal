import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { createApi } from './api/app.js';
import { createMcpApp, type McpApp } from './mcp/app.js';
import type { LoginService } from './shared/ports/login.js';
import type { SiteDeps } from './site/deps.js';
import { createExportsApp, createLoginApp } from './site/login-app.js';
import { createWeb } from './site/web.js';

/** Thư mục build của web: `WEB_DIST_DIR` nếu đặt (tương đối thì tính từ thư mục chạy), mặc định `apps/web/dist`. */
export function webDistDir(env: Record<string, string | undefined>): string {
  const configured = env.WEB_DIST_DIR;
  if (configured !== undefined && configured !== '') return path.resolve(configured);
  return fileURLToPath(new URL('../../web/dist', import.meta.url));
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

/** Header an toàn cho mọi response (lý do từng chỉ thị: docs/deploy.md mục 6). Đặt ở app để không phụ thuộc proxy đứng trước. */
const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': CSP,
};

/**
 * Một origin cho mọi phần: `/api/*` (JSON), `/dang-nhap` và `/auth/*` (đăng nhập), `/exports/*` (tải file xuất công)
 * và phần còn lại là SPA đã build. Thứ tự quan trọng: các router riêng được khớp trước nên fallback SPA không nuốt chúng.
 * `mcp`: app `/mcp` dựng sẵn, để nơi gọi đóng được khi dừng; không truyền thì tự dựng.
 */
export function createServer(
  deps: SiteDeps,
  login: LoginService,
  opts: { distDir: string; mcp?: McpApp },
): Hono {
  const app = new Hono();
  // Đặt trước handler (không sửa `c.res` sau `next()`): @hono/node-server làm mất header thêm sau với request HEAD.
  // Handler đặt lại cùng header thì giá trị của handler thắng, như `Referrer-Policy: same-origin` của /auth/verify.
  app.use('*', async (c, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.header(name, value);
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Dữ liệu cá nhân: không để trình duyệt hay proxy giữ lại.
    if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
    await next();
  });
  app.route('/', createApi(deps));
  app.route('/', createLoginApp(deps, login));
  app.route('/', createExportsApp(deps));
  app.route('/', (opts.mcp ?? createMcpApp(deps)).app);
  app.route('/', createWeb(deps, opts));
  return app;
}
