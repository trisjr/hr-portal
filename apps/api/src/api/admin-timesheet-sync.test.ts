// Admin bấm sync Bảng giờ (ADR 0008): `POST /api/admin/timesheet-sync` chạy nền, trả 202 ngay.
import type { MeDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { sessionCookie } from '../site/testing.js';
import { createApi, TIMESHEET_SYNC_BUSY } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const MEMBER = 'tnm001@tenomad.test';

async function setup(options: { timesheetSyncEnabled?: boolean } = {}) {
  const h = createHarness({ now: vn('2026-12-09', '10:00'), ownerEmail: OWNER_EMAIL, timesheetSyncEnabled: options.timesheetSyncEnabled });
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const sync = async (upn = ADMIN) =>
    app.request('/api/admin/timesheet-sync', {
      method: 'POST',
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin },
    });
  const me = async (upn = ADMIN) => (await (await app.request('/api/me', { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } })).json()) as MeDto;
  return { h, sync, me };
}

describe('Admin sync Bảng giờ tay', () => {
  test('Admin bấm: 202, lượt sync chạy nền gửi dòng sang List; xong thì bấm lại được', async () => {
    const s = await setup();

    const res = await s.sync();

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ status: 'started' });
    await s.h.jobs.stop();
    expect(s.h.timesheet.rows.size).toBeGreaterThan(0);
    expect((await s.sync()).status).toBe(202);
    await s.h.jobs.stop();
  });

  test('đang có lượt sync chạy: 409, báo đang chạy', async () => {
    const s = await setup();
    let release: () => void = () => undefined;
    const open = new Promise<void>((resolve) => (release = resolve));
    s.h.timesheet.beforeWrite = () => open;
    expect((await s.sync()).status).toBe(202);

    const res = await s.sync();

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: TIMESHEET_SYNC_BUSY });
    release();
    await s.h.jobs.stop();
  });

  test('không phải Admin: 403, không chạy sync', async () => {
    const s = await setup();
    expect((await s.sync(MEMBER)).status).toBe(403);
    expect(s.h.timesheet.calls).toEqual([]);
  });

  test('chưa đặt TIMESHEET_FLOW_URL: 404 như không có route, /api/me báo tắt', async () => {
    const s = await setup({ timesheetSyncEnabled: false });
    expect((await s.sync()).status).toBe(404);
    expect((await s.me()).timesheetSyncEnabled).toBe(false);
  });

  test('/api/me báo bật khi có cổng Bảng giờ', async () => {
    const s = await setup();
    expect((await s.me()).timesheetSyncEnabled).toBe(true);
  });
});
