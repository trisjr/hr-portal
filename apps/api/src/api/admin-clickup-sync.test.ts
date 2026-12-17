import type { AdminClickUpSyncDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';
import { CLICKUP_NOBODY_ON } from './admin-clickup-sync.js';

const ADMIN = 'tnm020@tenomad.test';
const FOLDER = '901813005462';

/** Thứ 4 của tuần 2026-W50 (07/12 – 13/12), Sprint 24 đang chạy; Sprint 23 phủ tuần 2026-W48. */
async function setup(options: { clickUpArchiveEnabled?: boolean } = {}) {
  const h = createHarness({ now: vn('2026-12-09', '10:00'), ownerEmail: OWNER_EMAIL, clickUpArchiveEnabled: options.clickUpArchiveEnabled });
  h.clickUp.addFolder(FOLDER, [
    { id: 'L23', name: 'Sprint 23 (16/11 - 29/11)', status: 'closed' },
    { id: 'L24', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
  ]);
  const ocean = (await h.repos.units.list()).find((u) => u.name === 'Ocean')!;
  await h.repos.units.setClickUpFolder(ocean.id, FOLDER);
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const sync = async (body: unknown, upn = ADMIN) =>
    app.request('/api/admin/clickup-sync', {
      method: 'POST',
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  /** Bật Sync ClickUp cho những người này (như họ tự bật trên trang Logwork). */
  const enable = async (...personnelIds: string[]) => {
    for (const id of personnelIds) h.repos.employees.update(h.people.find((p) => p.personnelId === id)!.id, { clickUpSyncEnabled: true });
    await h.cache.refresh();
  };
  const addLine = (personnelId: string, date: string, category: string, content: string) =>
    h.repos.logworkEntries.add({
      personnelId,
      workDate: parseLocalDate(date),
      addedAt: vn(date, '09:00'),
      category,
      content,
      links: [],
      detail: null,
    });
  const tasks = () => [...h.clickUp.tasks.values()];
  return { h, sync, enable, addLine, tasks, ocean };
}

describe('Admin sync một Unit', () => {
  test('chỉ sync người đã bật Sync ClickUp; tuần cũ vào List sprint của tuần đó; trả kết quả từng người', async () => {
    const s = await setup();
    await s.enable('TNM001');
    await s.addLine('TNM001', '2026-11-24', 'MS', 'Fix login');
    await s.addLine('TNM010', '2026-11-24', 'MS', 'Review');

    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W48' });

    expect(res.status).toBe(200);
    expect(s.tasks().map((t) => [t.listId, t.name])).toEqual([['L23', 'MS - Nguyễn Văn A - 2026-W48 - Logwork']]);
    expect((await res.json()) as AdminClickUpSyncDto).toEqual({
      week: '2026-W48',
      unit: 'Ocean',
      people: [
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', outcome: 'synced', error: null, tasks: [{ category: 'MS', url: s.tasks()[0]!.url }] },
      ],
    });
  });

  test('Unit không ai bật Sync ClickUp: báo không ai bật, không gọi ClickUp', async () => {
    const s = await setup();
    await s.addLine('TNM001', '2026-12-07', 'MS', 'Fix login');
    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: CLICKUP_NOBODY_ON });
    expect(s.h.clickUp.calls).toEqual([]);
  });

  test('ClickUp từ chối token: kết quả của người đó là failed, có lỗi', async () => {
    const s = await setup();
    await s.enable('TNM001', 'TNM010');
    await s.addLine('TNM001', '2026-12-07', 'MS', 'Fix login');
    await s.addLine('TNM010', '2026-12-07', 'MS', 'Review');
    s.h.clickUp.tokenRejected = true;
    const dto = (await (await s.sync({ unitId: s.ocean.id, week: '2026-W50' })).json()) as AdminClickUpSyncDto;
    expect(dto.people.map((p) => [p.personnelId, p.outcome, p.tasks])).toEqual([
      ['TNM001', 'failed', []],
      ['TNM010', 'failed', []],
    ]);
    expect(dto.people[0]!.error).toContain('401');
  });
});

describe('Admin sync một người', () => {
  test('chỉ sync người được chọn', async () => {
    const s = await setup();
    await s.enable('TNM001', 'TNM010');
    await s.addLine('TNM001', '2026-12-07', 'MS', 'Fix login');
    await s.addLine('TNM010', '2026-12-07', 'MS', 'Review');
    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50', personnelId: 'TNM010' });
    expect(res.status).toBe(200);
    expect(s.tasks().map((t) => t.name)).toEqual(['MS - Phạm Head Ocean - 2026-W50 - Logwork']);
    expect(((await res.json()) as AdminClickUpSyncDto).people.map((p) => [p.personnelId, p.outcome])).toEqual([['TNM010', 'synced']]);
  });

  test('người chưa bật Sync ClickUp: từ chối, nói rõ lý do, không ghi gì', async () => {
    const s = await setup();
    await s.enable('TNM001');
    await s.addLine('TNM010', '2026-12-07', 'MS', 'Review');
    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50', personnelId: 'TNM010' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Phạm Head Ocean has not turned Sync ClickUp on.' });
    expect(s.h.clickUp.calls).toEqual([]);
    expect(await s.h.repos.clickUpArchives.getStatus('TNM010', { year: 2026, week: 50 })).toBeNull();
  });

  test('người không thuộc Unit đã chọn: từ chối, không gọi ClickUp', async () => {
    const s = await setup();
    await s.enable('TNM001');
    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50', personnelId: 'TNM003' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Lê Văn C is not in Ocean.' });
    expect(s.h.clickUp.calls).toEqual([]);
  });
});

describe('quyền và dữ liệu vào', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', OWNER_EMAIL])(
    '%s (Member, Head, owner) nhận 403, không gọi ClickUp',
    async (upn) => {
      const s = await setup();
      await s.enable('TNM001');
      await s.addLine('TNM001', '2026-12-07', 'MS', 'Fix login');
      const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50' }, upn);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Only Admin and CEO can access this page.' });
      expect(s.h.clickUp.calls).toEqual([]);
    },
  );

  test('CEO sync được như Admin', async () => {
    const s = await setup();
    await s.enable('TNM010');
    await s.addLine('TNM010', '2026-12-07', 'MS', 'Review');
    const res = await s.sync({ unitId: s.ocean.id, week: '2026-W50', personnelId: 'TNM010' }, 'tnm030@tenomad.test');
    expect(res.status).toBe(200);
    expect(((await res.json()) as AdminClickUpSyncDto).people.map((p) => [p.personnelId, p.outcome])).toEqual([['TNM010', 'synced']]);
  });

  test('không có CLICKUP_ARCHIVE_TOKEN: không có route', async () => {
    const s = await setup({ clickUpArchiveEnabled: false });
    expect((await s.sync({ unitId: s.ocean.id, week: '2026-W50' })).status).toBe(404);
  });

  test.each([
    [{ week: '2026-W50' }, 'Unit not found.'],
    [{ unitId: 'nope', week: '2026-W50' }, 'Unit not found.'],
    [{ unitId: 'OCEAN', week: '2026-50' }, 'Week must be in YYYY-Www format, e.g. 2026-W50.'],
    [{ unitId: 'OCEAN' }, 'Week must be in YYYY-Www format, e.g. 2026-W50.'],
    [{ unitId: 'OCEAN', week: '2026-W50', personnelId: 7 }, 'Employee not found.'],
    [{ unitId: 'OCEAN', week: '2026-W50', personnelId: 'TNM999' }, 'Employee not found.'],
  ])('body %j: 400 %s, không gọi ClickUp', async (body: Record<string, unknown>, error) => {
    const s = await setup();
    await s.enable('TNM001');
    const res = await s.sync(body.unitId === 'OCEAN' ? { ...body, unitId: s.ocean.id } : body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(s.h.clickUp.calls).toEqual([]);
  });
});
