import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { makeTestDeps, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createPgRepos } from '../data/postgres/index.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import { createReferenceData } from '../jobs/reference-data.js';
import { createEventHub } from '../realtime/hub.js';
import { createReportBuilder, createReportDatasetLoader } from '../reports/index.js';
import { createServer } from '../server.js';
import { InMemoryEmployeeWriter } from '../shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../shared/fakes/in-memory-export-store.js';
import type { SiteDeps } from './deps.js';
import { createLoginService } from './login-service.js';
import { pathOf, safeReturnTo } from './return-to.js';
import { cookieOptions } from './session.js';
import { postForm, sessionCookie, TEST_ORIGIN } from './testing.js';

const NOW = vn('2026-12-07', '09:00');
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const HOUR = 3600 * 1000;
const XLSX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

async function setup() {
  const t = makeTestDeps(NOW);
  const { deps, repos } = t;
  const exportReader = new InMemoryExportStore();
  const siteDeps: SiteDeps = {
    ...deps,
    reports: createReportBuilder({ rules: deps.rules, shifts: deps.config.shifts }),
    loader: createReportDatasetLoader(repos),
    exportReader,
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
    exportsDir: mkdtempSync(path.join(tmpdir(), 'hr-login-app-')),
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
  const app = createServer(siteDeps, login, { distDir: path.join(tmpdir(), 'khong-co-dist-login') });
  const pending = () => pg.outbox.listPending(1000, deps.clock.now());
  /** Token trong link đang chờ gửi của `email` (mỗi email chỉ còn một dòng: link mới hủy link cũ). */
  const lastToken = async (email = MEMBER) => {
    const row = (await pending()).find((r) => r.recipient === email)!;
    return /token=([A-Za-z0-9_-]+)/.exec(JSON.stringify(row.card))![1]!;
  };
  const verify = (token: string, returnTo = '/', origin = TEST_ORIGIN) =>
    app.request('/auth/verify', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, returnTo }).toString(),
    });
  return { t, deps: siteDeps, pg, app, exportReader, pending, lastToken, verify };
}

const cookieNamed = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

describe('/dang-nhap và /auth/request', () => {
  test('(a) GET /dang-nhap: 200 có ô email, returnTo đã lọc', async () => {
    const { app } = await setup();
    const res = await app.request('/dang-nhap?returnTo=%2Fduyet%2FREQ-1');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('name="email"');
    expect(html).toContain('action="/auth/request"');
    expect(html).toContain('value="/duyet/REQ-1"');
    expect(html).not.toContain('<script');
    expect(await (await app.request('/dang-nhap?returnTo=%2F%2Fevil.com')).text()).not.toContain('evil.com');
  });

  test('(b) cùng phản hồi cho email hợp lệ, email lạ, không Active và vượt giới hạn', async () => {
    const { app, t, pending } = await setup();
    t.repos.employees.seed([{ ...t.employee('TNM001'), personnelId: 'TNM099', email: 'off@tenomad.test', active: false }]);
    const ask = (email: string) => postForm(app, '/auth/request', { email, returnTo: '/' });

    const valid = await ask(MEMBER);
    expect(await pending()).toHaveLength(1);
    const unknown = await ask('la@x.com');
    const inactive = await ask('off@tenomad.test');
    expect(await pending()).toHaveLength(1);
    await ask(MEMBER);
    await ask(MEMBER);
    const before = (await pending()).length;
    const limited = await ask(MEMBER);
    expect((await pending()).length).toBe(before);

    const bodies = await Promise.all([valid, unknown, inactive, limited].map((r) => r.text()));
    for (const r of [unknown, inactive, limited]) expect(r.status).toBe(valid.status);
    expect(valid.status).toBe(200);
    for (const b of bodies) expect(b).toBe(bodies[0]);
    expect(bodies[0]).toContain('If your email is registered, a sign-in link has been sent to your Teams.');
  });

  test('(c) POST /auth/request sai hoặc thiếu Origin: 403, không có dòng mới', async () => {
    const { app, pending } = await setup();
    for (const headers of [{ Origin: 'https://evil.com' }, {}]) {
      const res = await app.request('/auth/request', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email: MEMBER }).toString(),
      });
      expect(res.status).toBe(403);
    }
    expect(await pending()).toEqual([]);
  });
});

describe('/auth/verify', () => {
  test('(d) trình xem trước link mở GET hai lần, POST vẫn đăng nhập được đúng một lần', async () => {
    const { app, lastToken, verify } = await setup();
    await postForm(app, '/auth/request', { email: MEMBER });
    const token = await lastToken();
    for (let i = 0; i < 2; i++) {
      const page = await app.request(`/auth/verify?token=${token}`);
      expect(page.status).toBe(200);
      expect(page.headers.get('Cache-Control')).toBe('no-store');
      expect(page.headers.get('Referrer-Policy')).toBe('same-origin');
      expect(await page.text()).toContain(`value="${token}"`);
    }
    const ok = await verify(token);
    expect(ok.status).toBe(302);
    expect(ok.headers.get('Location')).toBe('/');
    const session = cookieNamed(ok, 'hr_session')!;
    expect(session).toContain('HttpOnly');
    expect(session).toContain('Max-Age=604800');
    const me = await app.request('/api/me', { headers: { Cookie: session.split(';')[0]! } });
    expect(((await me.json()) as { upn: string }).upn).toBe(MEMBER);

    const again = await verify(token);
    expect(again.status).toBe(400);
    expect(cookieNamed(again, 'hr_session')).toBeUndefined();
  });

  test('(e) POST /auth/verify sai Origin: 403 và token chưa bị dùng', async () => {
    const { app, lastToken, verify } = await setup();
    await postForm(app, '/auth/request', { email: MEMBER });
    const token = await lastToken();
    expect((await verify(token, '/', 'https://evil.com')).status).toBe(403);
    expect((await verify(token, '/', 'null')).status).toBe(403);
    expect((await verify(token)).status).toBe(302);
  });

  test('(f) token rác và token hết hạn: cùng 400', async () => {
    const { app, lastToken, verify, t } = await setup();
    await postForm(app, '/auth/request', { email: MEMBER });
    const token = await lastToken();
    t.clock.advance(10 * 60 * 1000 + 1);
    const expired = await verify(token);
    const junk = await verify('rác');
    expect(expired.status).toBe(400);
    expect(junk.status).toBe(400);
    const text = await expired.text();
    expect(text).toContain('This link is invalid or has expired.');
    expect(await junk.text()).toBe(text);
  });

  test('(g) returnTo: //evil.com thành /, path nội bộ được giữ', async () => {
    const { app, lastToken, verify } = await setup();
    // Mỗi ca một email: một email chỉ xin được 3 link trong 15 phút.
    const cases: [string, string, string][] = [
      [MEMBER, '//evil.com', '/'],
      [OWNER_EMAIL, '/duyet/REQ-1', '/duyet/REQ-1'],
      [ADMIN, '/\t/evil.com', '/'],
      ['tnm010@tenomad.test', 'https://evil.com', '/'],
    ];
    for (const [email, returnTo, location] of cases) {
      await postForm(app, '/auth/request', { email });
      const res = await verify(await lastToken(email), returnTo);
      expect(res.status, returnTo).toBe(302);
      expect(res.headers.get('Location'), returnTo).toBe(location);
    }
  });

  test('(h) token chứa ký tự HTML được escape', async () => {
    const { app } = await setup();
    const res = await app.request(`/auth/verify?token=${encodeURIComponent('"><script>alert(1)</script>')}&returnTo=%2Fa`);
    const html = await res.text();
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });

  test('(i) POST /auth/logout: 302 /dang-nhap và xóa cookie; Origin lạ thì 403', async () => {
    const { app, deps } = await setup();
    const cookie = await sessionCookie(deps, MEMBER);
    const res = await postForm(app, '/auth/logout', {}, cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/dang-nhap');
    expect(cookieNamed(res, 'hr_session')).toContain('Max-Age=0');
    const evil = await app.request('/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://evil.com' } });
    expect(evil.status).toBe(403);
  });
});

describe('(j) /exports/:name', () => {
  test('Admin, CEO và owner tải được; Member, Head 403; không phiên 302', async () => {
    const { app, deps, exportReader } = await setup();
    await exportReader.save('BangCong_2026-11.xlsx', XLSX);
    const get = async (upn: string | null, name = 'BangCong_2026-11.xlsx') =>
      app.request(`/exports/${name}`, upn === null ? {} : { headers: { Cookie: await sessionCookie(deps, upn) } });

    for (const upn of [ADMIN, 'tnm030@tenomad.test', OWNER_EMAIL]) {
      const res = await get(upn);
      expect(res.status, upn).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="BangCong_2026-11.xlsx"');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(XLSX);
    }
    for (const upn of [MEMBER, 'tnm010@tenomad.test']) expect((await get(upn)).status, upn).toBe(403);
    const anon = await get(null);
    expect(anon.status).toBe(302);
    expect(anon.headers.get('Location')).toBe('/dang-nhap?returnTo=%2Fexports%2FBangCong_2026-11.xlsx');
  });

  test('tên có .. hoặc /, không đuôi .xlsx, hoặc không có file: 404', async () => {
    const { app, deps, exportReader } = await setup();
    await exportReader.save('BangCong_2026-11.xlsx', XLSX);
    const cookie = await sessionCookie(deps, ADMIN);
    for (const name of ['..%2fhr-portal.db', '..%2F..%2Fsecret.xlsx', 'BangCong_2026-11', 'hr-portal.db', 'Khong_co.xlsx']) {
      expect((await app.request(`/exports/${name}`, { headers: { Cookie: cookie } })).status, name).toBe(404);
    }
  });
});

describe('(k) gia hạn phiên', () => {
  test('cấp 25 giờ trước: 200 và cấp lại cookie 7 ngày; 1 giờ trước: không cấp lại; quá 7 ngày: 401', async () => {
    const { app, deps } = await setup();
    const at = (msAgo: number) => sessionCookie(deps, MEMBER, new Date(NOW.getTime() - msAgo));

    const old = await app.request('/api/me', { headers: { Cookie: await at(25 * HOUR) } });
    expect(old.status).toBe(200);
    expect(cookieNamed(old, 'hr_session')).toContain('Max-Age=604800');

    const fresh = await app.request('/api/me', { headers: { Cookie: await at(HOUR) } });
    expect(fresh.status).toBe(200);
    expect(cookieNamed(fresh, 'hr_session')).toBeUndefined();

    const expired = await app.request('/api/me', { headers: { Cookie: await at(7 * 24 * HOUR + 1000) } });
    expect(expired.status).toBe(401);
  });

  test('trang SPA cũng gia hạn', async () => {
    const { app, deps } = await setup();
    const res = await app.request('/duyet', { headers: { Cookie: await sessionCookie(deps, MEMBER, new Date(NOW.getTime() - 25 * HOUR)) } });
    expect(cookieNamed(res, 'hr_session')).toContain('Max-Age=604800');
  });
});

describe('(l) chuyển hướng khi chưa đăng nhập', () => {
  test('GET /duyet/REQ-1 không phiên: 302 /dang-nhap?returnTo=...; /dang-nhap không bị fallback SPA nuốt', async () => {
    const { app } = await setup();
    const res = await app.request('/duyet/REQ-1');
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/dang-nhap?returnTo=%2Fduyet%2FREQ-1');
    const login = await app.request('/dang-nhap');
    expect(login.status).toBe(200);
    expect(await login.text()).toContain('name="email"');
  });
});

test('safeReturnTo chặn đường ra ngoài, giữ path nội bộ có query', () => {
  for (const v of ['/\t/evil.com', '/\t\\evil.com', '/\\evil.com', 'https://evil.com', '/a\nb', '/a\rb', '//evil.com']) {
    expect(safeReturnTo(v), JSON.stringify(v)).toBe('/');
  }
  expect(safeReturnTo('/duyet/R-1?a=b')).toBe('/duyet/R-1?a=b');
});

test('pathOf lấy path và query của URL tuyệt đối, đã qua safeReturnTo', () => {
  expect(pathOf('https://hr.example.com/duyet?a=1')).toBe('/duyet?a=1');
  expect(pathOf('https://hr.example.com//evil.com')).toBe('/');
  expect(pathOf(undefined)).toBe('/');
});

test('cookie Secure theo scheme không phân biệt hoa thường', () => {
  expect(cookieOptions({ baseUrl: 'HTTPS://Hr.Example.com', sessionSecret: 's' }, 1).secure).toBe(true);
  expect(cookieOptions({ baseUrl: 'http://localhost:3978', sessionSecret: 's' }, 1).secure).toBe(false);
});
