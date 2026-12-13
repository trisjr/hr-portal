import type { MeDto } from '@hr-portal/contract';
import { expect, test } from 'vitest';
import { makeTestDeps, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createReferenceData } from '../jobs/reference-data.js';
import { createEventHub } from '../realtime/hub.js';
import { createReportBuilder, createReportDatasetLoader } from '../reports/index.js';
import { InMemoryEmployeeWriter } from '../shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../shared/fakes/in-memory-export-store.js';
import type { SiteDeps } from '../site/deps.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const NOW = vn('2026-12-07', '09:00');

function setup() {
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
  return { t, deps: siteDeps, app: createApi(siteDeps) };
}

test('GET /api/me không có phiên: 401 JSON, không redirect', async () => {
  const { app } = setup();
  const res = await app.request('/api/me');
  expect(res.status).toBe(401);
  expect(res.headers.get('Content-Type')).toContain('application/json');
  expect(res.headers.get('Location')).toBeNull();
  expect(await res.json()).toEqual({ error: expect.any(String) as string });
});

test('GET /api/me với cookie nhân viên: trả employee', async () => {
  const { app, deps } = setup();
  const res = await app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, 'tnm001@tenomad.test') } });
  expect(res.status).toBe(200);
  const me = (await res.json()) as MeDto;
  expect(me.upn).toBe('tnm001@tenomad.test');
  expect(me.isOwner).toBe(false);
  expect(me.employee?.personnelId).toBe('TNM001');
  expect(Object.keys(me.employee!).sort()).toEqual(['fullName', 'personnelId', 'role', 'unit']);
});

test('GET /api/me với owner không có trong HR_Employees: isOwner true, employee null', async () => {
  const { app, deps } = setup();
  const res = await app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, OWNER_EMAIL) } });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    upn: OWNER_EMAIL,
    isOwner: true,
    clickUpArchiveEnabled: false,
    logworkMcpEnabled: false,
    timesheetSyncEnabled: false,
    employee: null,
  });
});

test('owner nhận ra không phân biệt hoa thường', async () => {
  const { app, deps } = setup();
  const res = await app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, OWNER_EMAIL.toUpperCase()) } });
  expect(await res.json()).toMatchObject({ isOwner: true, employee: null });
});

test('UPN lạ được ghi log, nhân viên và owner thì không', async () => {
  const { t, app, deps } = setup();
  const me = async (upn: string) => app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, upn) } });
  await me('la@tenomad.test');
  expect(t.logger.lines.filter((l) => l.includes('UPN không khớp nhân viên'))).toEqual([
    'INFO UPN không khớp nhân viên {"upn":"la@tenomad.test"}',
  ]);
  await me('tnm001@tenomad.test');
  await me(OWNER_EMAIL);
  expect(t.logger.lines.filter((l) => l.includes('UPN không khớp'))).toHaveLength(1);
});

test('phiên hết hạn: 401', async () => {
  const { app, deps } = setup();
  const old = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000 - 1000);
  const res = await app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, 'tnm001@tenomad.test', old) } });
  expect(res.status).toBe(401);
});

test('phiên hết hạn đúng mốc 7 ngày theo đồng hồ', async () => {
  const { t, app, deps } = setup();
  const cookie = await sessionCookie(deps, 'tnm001@tenomad.test');
  t.clock.advance(7 * 24 * 3600 * 1000 - 1000);
  expect((await app.request('/api/me', { headers: { Cookie: cookie } })).status).toBe(200);
  t.clock.advance(2000);
  expect((await app.request('/api/me', { headers: { Cookie: cookie } })).status).toBe(401);
});

test('cookie bị sửa (chữ ký sai): 401', async () => {
  const { app, deps } = setup();
  const cookie = await sessionCookie(deps, 'tnm001@tenomad.test');
  const tampered = `${cookie.slice(0, -2)}${cookie.endsWith('AA') ? 'BB' : 'AA'}`;
  const res = await app.request('/api/me', { headers: { Cookie: tampered } });
  expect(res.status).toBe(401);
});

test('GET /api/me với UPN không khớp ai và không phải owner: employee null, isOwner false', async () => {
  const { app, deps } = setup();
  const res = await app.request('/api/me', { headers: { Cookie: await sessionCookie(deps, 'stranger@tenomad.test') } });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    upn: 'stranger@tenomad.test',
    isOwner: false,
    clickUpArchiveEnabled: false,
    logworkMcpEnabled: false,
    timesheetSyncEnabled: false,
    employee: null,
  });
});

test('POST/PUT sai Origin: 403 JSON, kể cả khi có phiên', async () => {
  const { app, deps } = setup();
  const cookie = await sessionCookie(deps, 'tnm001@tenomad.test');
  for (const method of ['POST', 'PUT']) {
    for (const headers of [{ Cookie: cookie, Origin: 'https://evil.example.com' }, { Cookie: cookie }]) {
      const res = await app.request('/api/me', { method, headers });
      expect(res.status).toBe(403);
      expect(res.headers.get('Content-Type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
  }
});

test('POST đúng Origin nhưng không có phiên: 401 (không phải 403)', async () => {
  const { app } = setup();
  const res = await app.request('/api/me', { method: 'POST', headers: { Origin: TEST_ORIGIN } });
  expect(res.status).toBe(401);
});
