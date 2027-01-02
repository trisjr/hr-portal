import type { MeDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const NOW = vn('2026-12-07', '09:00');

function setup() {
  const t = createHarness({ now: NOW, ownerEmail: OWNER_EMAIL, clickUpArchiveEnabled: false, timesheetSyncEnabled: false });
  return { t, deps: t.siteDeps, app: createApi(t.siteDeps) };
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
    can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false, seeMyMonth: false },
    employee: null,
  });
});

describe('GET /api/me: quyền của người xem (can)', () => {
  const OWNER_MEMBER = 'tnm001@tenomad.test';
  const HEAD_NO_UNIT = 'tnm019@tenomad.test';
  const none = { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false, seeMyMonth: false };
  // CEO của fixture không phải chấm công, nên không có Công của tôi.
  const all = { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true };

  test.each([
    ['Member', 'tnm003@tenomad.test', { ...none, seeMyMonth: true }],
    ['Head có Unit', 'tnm010@tenomad.test', { ...none, seeReports: true, seeAttendanceDetail: true, seeMyMonth: true }],
    ['Head không có Unit', HEAD_NO_UNIT, { ...none, seeAttendanceDetail: true, seeMyMonth: true }],
    ['Admin', 'tnm020@tenomad.test', { ...all, seeMyMonth: true }],
    ['CEO', 'tnm030@tenomad.test', { ...all, seeMyMonth: false }],
    ['owner không có hồ sơ nhân viên', OWNER_EMAIL, { ...none, manageHrData: true, seeReports: true }],
    ['owner có hồ sơ Member', OWNER_MEMBER, { ...none, manageHrData: true, seeReports: true, seeMyMonth: true }],
  ])('%s', async (_viewer, upn, can) => {
    const head = FIXTURE_EMPLOYEES.find((e) => e.personnelId === 'TNM010')!;
    const headNoUnit = { ...head, personnelId: 'TNM019', fullName: 'Head không Unit', email: HEAD_NO_UNIT, unit: null };
    // Owner thứ hai là nhân viên Member: harness chỉ có một owner, nên owner không hồ sơ chạy harness riêng.
    const t = createHarness({ now: NOW, employees: [...FIXTURE_EMPLOYEES, headNoUnit], ownerEmail: upn === OWNER_MEMBER ? OWNER_MEMBER : OWNER_EMAIL });
    const res = await createApi(t.siteDeps).request('/api/me', { headers: { Cookie: await sessionCookie(t.siteDeps, upn) } });
    expect(((await res.json()) as MeDto).can).toEqual(can);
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
    can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false, seeMyMonth: false },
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
