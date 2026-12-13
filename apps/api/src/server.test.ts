import { mkdtempSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeTestDeps, OWNER_EMAIL, vn } from './bot/testing/fixtures.js';
import { createPgRepos } from './data/postgres/index.js';
import { openTestDatabase } from './data/testing/pglite.js';
import { createReferenceData } from './jobs/reference-data.js';
import { createEventHub } from './realtime/hub.js';
import { createReportBuilder, createReportDatasetLoader } from './reports/index.js';
import { createServer, webDistDir } from './server.js';
import { InMemoryEmployeeWriter } from './shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from './shared/fakes/in-memory-export-store.js';
import type { SiteDeps } from './site/deps.js';
import { createLoginService } from './site/login-service.js';
import { postForm, sessionCookie, TEST_ORIGIN } from './site/testing.js';

const NOW = vn('2026-12-07', '09:00');
const UPN = 'tnm001@tenomad.test';
const INDEX = '<!doctype html><html><body><div id="root">spa-shell</div><script type="module" src="/assets/app-abc123.js"></script></body></html>';
const JS = 'console.log("bundle");';
const CSS = 'body{margin:0}';
const FONT = Buffer.from([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01]);
const SECRET = 'TOP-SECRET-OUTSIDE-DIST';
const SANG_PATH = '/bao-cao/ngay/2026-12-07?ca=Sáng';

let root: string;
let dist: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hr-web-'));
  dist = path.join(root, 'dist');
  await mkdir(path.join(dist, 'assets'), { recursive: true });
  await writeFile(path.join(dist, 'index.html'), INDEX);
  await writeFile(path.join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await writeFile(path.join(dist, 'assets', 'app-abc123.js'), JS);
  await writeFile(path.join(dist, 'assets', 'app-def456.css'), CSS);
  await writeFile(path.join(dist, 'assets', 'font-xyz789.woff2'), FONT);
  await writeFile(path.join(dist, '.env'), SECRET);
  await writeFile(path.join(dist, 'assets', '.x'), SECRET);
  await mkdir(path.join(dist, '.well-known'), { recursive: true });
  await writeFile(path.join(dist, '.well-known', 'security.txt'), SECRET);
  await writeFile(path.join(root, 'secret.txt'), SECRET);
  await symlink(path.join(root, 'secret.txt'), path.join(dist, 'assets', 'link.txt'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

async function setup(distDir = dist) {
  const t = makeTestDeps(NOW);
  const { deps, repos } = t;
  const siteDeps: SiteDeps = {
    ...deps,
    reports: createReportBuilder({ rules: deps.rules, shifts: deps.config.shifts }),
    loader: createReportDatasetLoader(repos),
    exportReader: new InMemoryExportStore(),
    hrWriter: new InMemoryEmployeeWriter(repos.employees),
    units: repos.units,
    referenceData: createReferenceData({ ...deps, holidayWriter: repos.holidays, swapWorkdayWriter: repos.swapWorkdays, refreshCache: () => Promise.resolve() }),
    employeeRepo: repos.employees,
    refreshCache: () => Promise.resolve(),
    clickUp: null,
    clickUpArchives: repos.clickUpArchives,
    logworkDrafts: repos.logworkDrafts,
    events: createEventHub(),
  };
  const pg = await createPgRepos({
    db: await openTestDatabase(),
    exportsDir: mkdtempSync(path.join(tmpdir(), 'hr-server-exports-')),
    baseUrl: deps.config.site.baseUrl,
    clock: deps.clock,
  });
  const login = createLoginService({
    store: pg.loginStore,
    outbox: pg.outbox,
    employees: repos.employees,
    clock: deps.clock,
    baseUrl: deps.config.site.baseUrl,
    ownerEmail: deps.config.ownerEmail,
  });
  const app = createServer(siteDeps, login, { distDir });
  /** Token trong link đang chờ gửi cho `upn`. */
  const tokenOf = async (upn: string) => {
    const row = (await pg.outbox.listPending(100, deps.clock.now())).find((r) => r.recipient === upn)!;
    return /token=([A-Za-z0-9_-]+)/.exec(JSON.stringify(row.card))![1]!;
  };
  const cookie = (upn = UPN) => sessionCookie(siteDeps, upn);
  const get = async (target: string, withSession = true) =>
    app.request(target, withSession ? { headers: { Cookie: await cookie() } } : {});
  return { t, deps: siteDeps, app, cookie, get, tokenOf };
}

const loginUrl = (returnTo: string) => `/dang-nhap?returnTo=${encodeURIComponent(returnTo)}`;

describe('route SPA', () => {
  test('không phiên: 302 sang /dang-nhap, returnTo mã hóa đường dẫn', async () => {
    const { get } = await setup();
    const res = await get(SANG_PATH, false);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(loginUrl('/bao-cao/ngay/2026-12-07?ca=S%C3%A1ng'));
    expect(await res.text()).not.toContain('spa-shell');
  });

  test('không phiên: returnTo giữ cả query; trang gốc về /', async () => {
    const { get } = await setup();
    expect((await get('/duyet?x=1&y=%C3%A1', false)).headers.get('Location')).toBe(loginUrl('/duyet?x=1&y=%C3%A1'));
    expect((await get('/', false)).headers.get('Location')).toBe(loginUrl('/'));
  });

  test('không phiên: //evil.com bị safeReturnTo đổi thành /', async () => {
    const { app } = await setup();
    for (const url of ['https://hr.example.com//evil.com', 'https://hr.example.com//evil.com/x?y=1', 'https://hr.example.com/\\evil.com']) {
      const res = await app.request(new Request(url));
      expect(res.status, url).toBe(302);
      const location = res.headers.get('Location')!;
      expect(location.startsWith('/dang-nhap?returnTo='), location).toBe(true);
      expect(decodeURIComponent(location.slice('/dang-nhap?returnTo='.length)), url).not.toMatch(/^\/[\\/]/);
    }
    const res = await app.request(new Request('https://hr.example.com//evil.com'));
    expect(res.headers.get('Location')).toBe(loginUrl('/'));
  });

  test('có phiên: trả nội dung index.html, no-cache, nosniff', async () => {
    const { get } = await setup();
    for (const target of [SANG_PATH, '/', '/duyet', '/duyet/REQ-1?x=1', '/bao-cao/ngay/2026-12-07', '/khong-co-trang-nay']) {
      const res = await get(target);
      expect(res.status, target).toBe(200);
      expect(res.headers.get('Content-Type'), target).toContain('text/html');
      expect(res.headers.get('Cache-Control'), target).toContain('no-cache');
      expect(res.headers.get('X-Content-Type-Options'), target).toBe('nosniff');
      expect(await res.text(), target).toBe(INDEX);
    }
  });

  test('/index.html đi qua cùng cổng đăng nhập, không lộ khi chưa có phiên', async () => {
    const { get } = await setup();
    expect((await get('/index.html', false)).status).toBe(302);
    expect(await (await get('/index.html')).text()).toBe(INDEX);
  });

  test('phiên hết hạn hoặc cookie sai: về /dang-nhap', async () => {
    const { app, deps } = await setup();
    const old = new Date(NOW.getTime() - 7 * 24 * 3600 * 1000 - 1000);
    const res = await app.request('/duyet', { headers: { Cookie: await sessionCookie(deps, UPN, old) } });
    expect(res.status).toBe(302);
    expect((await app.request('/duyet', { headers: { Cookie: 'hr_session=bay' } })).status).toBe(302);
  });

  test.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s tới đường dẫn SPA: 405, không trả index.html', async (method) => {
    const { app, cookie } = await setup();
    for (const target of ['/', SANG_PATH, '/duyet']) {
      const res = await app.request(target, { method, headers: { Cookie: await cookie(), Origin: TEST_ORIGIN } });
      expect(res.status, `${method} ${target}`).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET, HEAD');
      expect(await res.text()).not.toContain('spa-shell');
    }
  });

  test('HEAD tới đường dẫn SPA có phiên: cùng status và header như GET, không body', async () => {
    const { app, cookie } = await setup();
    for (const target of ['/', SANG_PATH, '/duyet', '/khong-co-trang-nay']) {
      const headers = { Cookie: await cookie() };
      const get = await app.request(target, { headers });
      const head = await app.request(target, { method: 'HEAD', headers });
      expect(head.status, target).toBe(200);
      expect(head.status, target).toBe(get.status);
      expect(head.headers.get('Content-Type'), target).toBe(get.headers.get('Content-Type'));
      expect(head.headers.get('Cache-Control'), target).toBe(get.headers.get('Cache-Control'));
      expect(head.headers.get('X-Content-Type-Options'), target).toBe('nosniff');
      expect(await head.text(), target).toBe('');
    }
  });

  test('HEAD tới đường dẫn SPA không phiên: 302 sang /dang-nhap như GET, không body', async () => {
    const { app } = await setup();
    const res = await app.request('/duyet?x=1', { method: 'HEAD' });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(loginUrl('/duyet?x=1'));
    expect(await res.text()).toBe('');
  });
});

describe('/api và /auth không rơi vào fallback SPA', () => {
  test('GET /api/unknown có phiên: 404 JSON {error}', async () => {
    const { get } = await setup();
    for (const target of ['/api/unknown', '/api/me/x', '/api/reports', '/api']) {
      const res = await get(target);
      expect(res.status, target).toBe(404);
      expect(res.headers.get('Content-Type'), target).toContain('application/json');
      expect(await res.json(), target).toEqual({ error: expect.any(String) as string });
    }
  });

  test('GET /api/unknown không phiên: 401 JSON, không phải index.html', async () => {
    const { get } = await setup();
    const res = await get('/api/unknown', false);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: expect.any(String) as string });
  });

  test('POST /api/unknown có phiên: 404 JSON', async () => {
    const { app, cookie } = await setup();
    const res = await app.request('/api/unknown', { method: 'POST', headers: { Cookie: await cookie(), Origin: TEST_ORIGIN } });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: expect.any(String) as string });
  });

  test('/api/me vẫn là API, không phải trang', async () => {
    const { get } = await setup();
    const res = await get('/api/me');
    expect(res.status).toBe(200);
    expect((await res.json()) as { upn: string }).toMatchObject({ upn: UPN });
  });

  test('/dang-nhap và /auth/verify vẫn chạy; /auth/... lạ không bị fallback nuốt', async () => {
    const { get } = await setup();
    for (const withSession of [true, false]) {
      const login = await get('/dang-nhap?returnTo=%2Fduyet', withSession);
      expect(login.status).toBe(200);
      expect(await login.text()).not.toContain('spa-shell');
      const verify = await get('/auth/verify?token=x', withSession);
      expect(verify.status).toBe(200);
      expect(await verify.text()).not.toContain('spa-shell');
      for (const target of ['/auth/unknown', '/auth/verify/extra', '/auth/request', '/auth']) {
        const res = await get(target, withSession);
        expect(res.status, target).toBe(404);
        expect(await res.text(), target).not.toContain('spa-shell');
      }
    }
  });

  test('luồng đăng nhập trọn vẹn: xin link, verify, rồi /api/me và trang SPA vào được', async () => {
    const { app, tokenOf } = await setup();
    expect((await postForm(app, '/auth/request', { email: UPN, returnTo: '/duyet' })).status).toBe(200);
    const cb = await postForm(app, '/auth/verify', { token: await tokenOf(UPN), returnTo: '/duyet' });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('Location')).toBe('/duyet');
    const session = cb.headers.getSetCookie().find((c) => c.startsWith('hr_session='))!.split(';')[0]!;
    expect((await app.request('/api/me', { headers: { Cookie: session } })).status).toBe(200);
    expect(await (await app.request('/duyet', { headers: { Cookie: session } })).text()).toBe(INDEX);
  });

  test('logout: POST /auth/logout vẫn chạy, GET /auth/logout không phải trang', async () => {
    const { app, cookie } = await setup();
    const out = await app.request('/auth/logout', { method: 'POST', headers: { Cookie: await cookie(), Origin: TEST_ORIGIN } });
    expect(out.status).toBe(302);
    expect(out.headers.get('Location')).toBe('/dang-nhap');
    expect((await app.request('/auth/logout', { headers: { Cookie: await cookie() } })).status).toBe(404);
  });
});

describe('file tĩnh trong dist', () => {
  test('assets băm tên: đúng content-type, cache dài, nosniff, đúng nội dung, không cần phiên', async () => {
    const { get } = await setup();
    const cases: [string, string, Uint8Array | string][] = [
      ['/assets/app-abc123.js', 'javascript', JS],
      ['/assets/app-def456.css', 'text/css', CSS],
      ['/assets/font-xyz789.woff2', 'font/woff2', FONT],
    ];
    for (const [target, type, body] of cases) {
      const res = await get(target, false);
      expect(res.status, target).toBe(200);
      expect(res.headers.get('Content-Type'), target).toContain(type);
      expect(res.headers.get('Cache-Control'), target).toBe('public, max-age=31536000, immutable');
      expect(res.headers.get('X-Content-Type-Options'), target).toBe('nosniff');
      expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(body)), target).toBe(true);
    }
  });

  test('file ngoài assets: phục vụ nhưng không cache dài', async () => {
    const { get } = await setup();
    const res = await get('/favicon.svg', false);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('image/svg+xml');
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  test('asset không có: 404, không rơi vào index.html', async () => {
    const { get } = await setup();
    for (const target of ['/assets/missing.js', '/assets/', '/assets', '/assets/sub/none.css']) {
      for (const withSession of [true, false]) {
        const res = await get(target, withSession);
        expect(res.status, target).toBe(404);
        expect(await res.text(), target).not.toContain('spa-shell');
      }
    }
  });

  test('không đọc ra ngoài dist: .., %2e%2e, %2f, \\, %5c, symlink đều không lộ file', async () => {
    const { get } = await setup();
    const blocked = [
      '/assets/..%2f..%2fsecret.txt',
      '/assets/%2e%2e%2f%2e%2e%2fsecret.txt',
      '/%2e%2e%2fsecret.txt',
      '/..%2fsecret.txt',
      '/assets/..%5c..%5csecret.txt',
      '/assets/%252e%252e%252fsecret.txt',
      '/assets/link.txt',
      '/assets/%00.js',
      '/assets/%',
    ];
    for (const target of blocked) {
      for (const withSession of [true, false]) {
        const res = await get(target, withSession);
        expect(await res.text(), `${target} session=${withSession}`).not.toContain(SECRET);
        expect(res.status, `${target} session=${withSession}`).not.toBe(200);
      }
    }
    for (const target of ['/assets/..%2f..%2fsecret.txt', '/assets/..%5c..%5csecret.txt', '/assets/link.txt', '/..%2fsecret.txt']) {
      expect((await get(target)).status, target).toBe(404);
    }
    // URL chuẩn hóa `..`, `%2e%2e` và `\` thành dấu `/` trước khi tới server (thành /secret.txt, một route SPA): vẫn không lộ file.
    for (const target of ['/assets/../../secret.txt', '/../secret.txt', '/assets/%2E%2E/%2E%2E/secret.txt', '/assets/..\\..\\secret.txt']) {
      expect(await (await get(target)).text(), target).not.toContain(SECRET);
    }
  });

  test('dotfile trong dist (.env, .x, .well-known/...) là 404 dù có hay không có phiên, tên hợp lệ vẫn phục vụ', async () => {
    const { get } = await setup();
    for (const target of ['/.env', '/assets/.x', '/.well-known/security.txt', '/%2eenv', '/assets/%2ex']) {
      for (const withSession of [true, false]) {
        const res = await get(target, withSession);
        expect(res.status, `${target} session=${withSession}`).toBe(404);
        expect(await res.text(), `${target} session=${withSession}`).not.toContain(SECRET);
      }
    }
    expect((await get('/favicon.svg', false)).status).toBe(200);
    expect((await get('/assets/app-abc123.js', false)).status).toBe(200);
    expect(await (await get('/index.html')).text()).toBe(INDEX);
  });

  test('HEAD tới file tĩnh: cùng status và header như GET, không body', async () => {
    const { app } = await setup();
    const get = await app.request('/assets/app-abc123.js');
    const head = await app.request('/assets/app-abc123.js', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Type')).toBe(get.headers.get('Content-Type'));
    expect(head.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(await head.text()).toBe('');
    expect((await app.request('/assets/missing.js', { method: 'HEAD' })).status).toBe(404);
  });

  test('POST tới file tĩnh: 405', async () => {
    const { app } = await setup();
    const res = await app.request('/assets/app-abc123.js', { method: 'POST' });
    expect(res.status).toBe(405);
  });
});

describe('thiếu bản build', () => {
  const missing = () => path.join(root, 'khong-co-dist');

  test('dựng server không ném lỗi; API và đăng nhập vẫn chạy', async () => {
    const { get } = await setup(missing());
    expect((await get('/api/me')).status).toBe(200);
    expect((await get('/dang-nhap', false)).status).toBe(200);
    expect((await get('/duyet', false)).status).toBe(302);
  });

  test('route SPA có phiên: 503 kèm hướng dẫn build, không phải trang trắng', async () => {
    const { get } = await setup(missing());
    const res = await get('/duyet');
    expect(res.status).toBe(503);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    expect(await res.text()).toContain('pnpm --filter @hr-portal/web build');
  });

  test('file tĩnh: 404', async () => {
    const { get } = await setup(missing());
    expect((await get('/assets/app-abc123.js', false)).status).toBe(404);
  });

  test('dist là file thường thay vì thư mục: vẫn không crash', async () => {
    const { get } = await setup(path.join(root, 'secret.txt'));
    expect((await get('/duyet')).status).toBe(503);
    expect((await get('/assets/x.js', false)).status).toBe(404);
  });
});

describe('header an toàn', () => {
  test('mọi response có CSP, HSTS, X-Frame-Options; /api thêm no-store', async () => {
    const { get } = await setup();
    for (const target of ['/', '/dang-nhap', '/assets/app-abc123.js', '/api/me']) {
      const res = await get(target);
      expect(res.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
      expect(res.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
      expect(res.headers.get('X-Frame-Options')).toBe('DENY');
      expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    }
    expect((await get('/api/me')).headers.get('Cache-Control')).toBe('no-store');
  });

  test('/auth/verify giữ Referrer-Policy same-origin', async () => {
    const { get } = await setup();
    expect((await get('/auth/verify?token=x', false)).headers.get('Referrer-Policy')).toBe('same-origin');
  });
});

describe('webDistDir', () => {
  test('mặc định là apps/web/dist của monorepo', () => {
    const dir = webDistDir({});
    expect(path.isAbsolute(dir)).toBe(true);
    expect(dir.split(path.sep).slice(-3)).toEqual(['apps', 'web', 'dist']);
  });

  test('WEB_DIST_DIR đổi được, đường dẫn tương đối tính từ thư mục chạy', () => {
    expect(webDistDir({ WEB_DIST_DIR: '/srv/hr/web' })).toBe('/srv/hr/web');
    expect(webDistDir({ WEB_DIST_DIR: 'build/web' })).toBe(path.resolve('build/web'));
    expect(webDistDir({ WEB_DIST_DIR: '' }).split(path.sep).slice(-3)).toEqual(['apps', 'web', 'dist']);
  });
});

test('owner không có hồ sơ vào được trang SPA', async () => {
  const { app, deps } = await setup();
  const res = await app.request('/bao-cao/ngay/2026-12-07', { headers: { Cookie: await sessionCookie(deps, OWNER_EMAIL) } });
  expect(res.status).toBe(200);
  expect(await res.text()).toBe(INDEX);
});
