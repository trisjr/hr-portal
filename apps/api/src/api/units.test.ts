import type { ApiError, EmployeeDto, EmployeeUpdateDto, MeDto, UnitDto, UnitErrorDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { makeRecord, punch } from '../reports/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const FOLDER = '901813005462';

/** `refreshFails`: làm mới cache sau khi ghi luôn lỗi (DB vẫn ghi được), như mất kết nối lúc đọc lại. */
async function setup({ refreshFails, ...options }: { clickUpArchiveEnabled?: boolean; refreshFails?: boolean } = {}) {
  const h = createHarness({ now: vn('2026-12-07', '09:00'), ownerEmail: OWNER_EMAIL, ...options });
  await h.cache.refresh();
  if (refreshFails === true) {
    const failing = () => Promise.reject(new Error('mất kết nối'));
    h.siteDeps.referenceData = h.buildReferenceData({ refreshCache: failing });
  }
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const cookie = (upn: string) => sessionCookie(h.siteDeps, upn);
  const list = async (upn = ADMIN) => app.request('/api/units', { headers: { Cookie: await cookie(upn) } });
  const add = async (body: unknown, upn = ADMIN) =>
    app.request('/api/units', {
      method: 'POST',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const rename = async (id: string, body: unknown, upn = ADMIN) =>
    app.request(`/api/units/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const setActive = async (id: string, active: unknown, upn = ADMIN) =>
    app.request(`/api/units/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
  const remove = async (id: string, upn = ADMIN, headers: Record<string, string> = { Origin: origin }) =>
    app.request(`/api/units/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Cookie: await cookie(upn), ...headers } });
  /** Id của Unit trong danh mục của harness. */
  const unitId = async (name: string) => (await h.repos.units.list()).find((u) => u.name === name)!.id;
  /** Cho mọi nhân viên của Unit `name` nghỉ việc (không Active). */
  const retireAll = async (name: string) => {
    for (const e of await h.repos.employees.list()) if (e.unit?.name === name) h.repos.employees.update(e.id, { active: false });
    await h.cache.refresh();
  };
  return { h, app, origin, cookie, list, add, rename, setActive, remove, unitId, retireAll };
}

describe('quyền', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'la@tenomad.test'])(
    '%s nhận 403 khi xem, thêm, đổi tên, ngừng dùng, dùng lại và xóa',
    async (upn) => {
      const { h, list, add, rename, setActive, remove, unitId } = await setup();
      const ocean = await unitId('Ocean');
      const moon = (await h.repos.units.add('Moon'))!;
      await h.repos.units.setActive(moon.id, false);
      for (const res of [
        await list(upn),
        await add({ name: 'Sun' }, upn),
        await rename(ocean, { name: 'Biển' }, upn),
        await setActive(ocean, false, upn),
        await setActive(moon.id, true, upn),
        await remove(moon.id, upn),
        await rename(ocean, { name: 'Ocean', clickUpFolderId: FOLDER }, upn),
      ]) {
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Only owner, Admin and CEO can access this page.' });
      }
      expect((await h.repos.units.list()).map((u) => [u.name, u.active])).toEqual([
        ['Moon', false],
        ['Ocean', true],
        ['Pixel', true],
      ]);
      expect(h.clickUp.calls).toEqual([]);
    },
  );

  test('CEO xem được Unit', async () => {
    const { list } = await setup();
    expect((await list('tnm030@tenomad.test')).status).toBe(200);
  });

  test('Admin và owner không có hồ sơ đều xem, thêm và đổi tên được', async () => {
    const { list, add, rename, unitId } = await setup();
    expect((await rename(await unitId('Ocean'), { name: 'Biển' }, OWNER_EMAIL)).status).toBe(200);
    expect((await rename(await unitId('Pixel'), { name: 'Điểm' }, ADMIN)).status).toBe(200);
    expect((await list(ADMIN)).status).toBe(200);
    expect((await list(OWNER_EMAIL)).status).toBe(200);
    expect((await add({ name: 'Moon' }, OWNER_EMAIL)).status).toBe(200);
    expect((await add({ name: 'Sun' }, ADMIN)).status).toBe(200);
  });
});

test('GET trả mọi Unit theo tên; `used` cho biết Unit đã từng dùng', async () => {
  const { list, add } = await setup();
  await add({ name: 'Moon' });
  const units = (await (await list()).json()) as UnitDto[];
  expect(units.map((u) => [u.name, u.active, u.used])).toEqual([
    ['Moon', true, false],
    ['Ocean', true, true],
    ['Pixel', true, true],
  ]);
  expect(Object.keys(units[0]!).sort()).toEqual(['active', 'activeMembers', 'clickUpFolderId', 'heads', 'id', 'name', 'needsHead', 'used']);
});

describe('Head và số nhân viên Active của từng Unit', () => {
  const summary = async (s: Awaited<ReturnType<typeof setup>>) =>
    ((await (await s.list()).json()) as UnitDto[]).map((u) => [u.name, u.heads, u.activeMembers]);

  test('đếm mọi nhân viên Active của Unit; Head là người role Head của Unit đó', async () => {
    const s = await setup();
    await s.add({ name: 'Moon' });
    expect(await summary(s)).toEqual([
      ['Moon', [], 0],
      ['Ocean', ['Phạm Head Ocean'], 2],
      ['Pixel', ['Đỗ Head Pixel 2', 'Võ Head Pixel 1'], 3],
    ]);
  });

  test('nhân viên không Active không được đếm và không hiện là Head', async () => {
    const s = await setup();
    const head = (await s.h.repos.employees.list()).find((e) => e.personnelId === 'TNM010')!;
    s.h.repos.employees.update(head.id, { active: false });
    await s.h.cache.refresh();
    expect((await summary(s)).find(([name]) => name === 'Ocean')).toEqual(['Ocean', [], 1]);
  });

  test('chuyển nhân viên sang Unit khác ở trang Nhân viên: số đếm đổi ngay', async () => {
    const s = await setup();
    const moon = (await (await s.add({ name: 'Moon' })).json()) as UnitDto;
    const res = await s.app.request('/api/employees/TNM001', {
      method: 'PUT',
      headers: { Cookie: await s.cookie(ADMIN), Origin: s.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Nguyễn Văn A',
        email: 'tnm001@tenomad.test',
        unitId: moon.id,
        role: 'Member',
        attendanceRequired: true,
        logworkRequired: true,
        active: true,
        startDate: '2026-01-01',
        endDate: '',
        shortName: '',
      } satisfies EmployeeUpdateDto),
    });
    expect(res.status).toBe(200);
    expect(await summary(s)).toEqual([
      ['Moon', [], 1],
      ['Ocean', ['Phạm Head Ocean'], 1],
      ['Pixel', ['Đỗ Head Pixel 2', 'Võ Head Pixel 1'], 3],
    ]);
  });
});

test('needsHead: chỉ Unit có Member hoặc Head Active mới cần Head', async () => {
  const s = await setup();
  const moon = (await (await s.add({ name: 'Moon' })).json()) as UnitDto;
  await s.add({ name: 'Sun' });
  const admin = (await s.h.repos.employees.list()).find((e) => e.personnelId === 'TNM020')!;
  s.h.repos.employees.update(admin.id, { unit: { id: moon.id, name: moon.name } });
  await s.h.cache.refresh();
  const units = (await (await s.list()).json()) as UnitDto[];
  expect(units.map((u) => [u.name, u.activeMembers, u.needsHead])).toEqual([
    ['Moon', 1, false],
    ['Ocean', 2, true],
    ['Pixel', 3, true],
    ['Sun', 0, false],
  ]);
});

describe('POST /api/units', () => {
  test('cắt khoảng trắng của tên, trả Unit đang dùng, có ngay trong danh sách', async () => {
    const { list, add } = await setup();
    const res = await add({ name: '  Moon Nomad ' });
    expect(res.status).toBe(200);
    const created = (await res.json()) as UnitDto;
    expect(created).toEqual({
      id: expect.any(String) as string,
      name: 'Moon Nomad',
      active: true,
      used: false,
      heads: [],
      activeMembers: 0,
      needsHead: false,
      clickUpFolderId: null,
    });
    expect(((await (await list()).json()) as UnitDto[]).map((u) => u.name)).toEqual(['Moon Nomad', 'Ocean', 'Pixel']);
  });

  test.each([{ name: '' }, { name: '   ' }, {}, { name: 5 }])('tên trống: 400 (%j)', async (body) => {
    const { add } = await setup();
    const res = await add(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Enter a Unit name.' } satisfies ApiError);
  });

  test('tên trùng Unit đã có, không phân biệt hoa thường: 400, không thêm', async () => {
    const { h, add } = await setup();
    const res = await add({ name: ' ocean' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Unit "ocean" already exists.' } satisfies ApiError);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('body không phải JSON object: 400', async () => {
    const { add } = await setup();
    expect((await add([])).status).toBe(400);
  });
});

describe('PUT /api/units/:id', () => {
  test('cắt khoảng trắng, trả Unit đã đổi tên, giữ id', async () => {
    const { list, rename, unitId } = await setup();
    const id = await unitId('Ocean');
    const res = await rename(id, { name: '  Biển ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id,
      name: 'Biển',
      active: true,
      used: true,
      heads: ['Phạm Head Ocean'],
      activeMembers: 2,
      needsHead: true,
      clickUpFolderId: null,
    } satisfies UnitDto);
    expect(((await (await list()).json()) as UnitDto[]).map((u) => [u.id, u.name])).toEqual([
      [id, 'Biển'],
      [await unitId('Pixel'), 'Pixel'],
    ]);
  });

  test('chỉ đổi hoa thường của chính Unit đó: được', async () => {
    const { rename, unitId } = await setup();
    const res = await rename(await unitId('Ocean'), { name: 'OCEAN' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as UnitDto).name).toBe('OCEAN');
  });

  test.each([{ name: '' }, { name: '   ' }, {}, { name: 5 }])('tên trống: 400 (%j)', async (body) => {
    const { h, rename, unitId } = await setup();
    const res = await rename(await unitId('Ocean'), body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Enter a Unit name.' } satisfies ApiError);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('tên trùng Unit khác, không phân biệt hoa thường: 400, không đổi', async () => {
    const { h, rename, unitId } = await setup();
    const res = await rename(await unitId('Pixel'), { name: 'ocean ' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Unit "ocean" already exists.' } satisfies ApiError);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('làm mới cache lỗi sau khi DB đã ghi: vẫn 200 với tên mới, không 500', async () => {
    const { h, rename, unitId } = await setup({ refreshFails: true });
    const id = await unitId('Ocean');
    const res = await rename(id, { name: 'Biển' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, name: 'Biển' } satisfies Partial<UnitDto>);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Biển', 'Pixel']);
  });

  test('Unit không có: 404', async () => {
    const { rename } = await setup();
    const res = await rename('999999', { name: 'Biển' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Unit not found.' } satisfies ApiError);
  });
});

describe('ngừng dùng và dùng lại: PUT /api/units/:id với { active }', () => {
  test('Unit còn nhân viên Active: 400 kèm câu báo, vẫn đang dùng', async () => {
    const { h, setActive, unitId } = await setup();
    const res = await setActive(await unitId('Ocean'), false);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Unit "Ocean" still has active employees. Move or deactivate them first.',
    } satisfies ApiError);
    expect((await h.repos.units.list()).find((u) => u.name === 'Ocean')!.active).toBe(true);
  });

  test('Unit chỉ còn nhân viên không Active: ngừng dùng được; dùng lại được', async () => {
    const { list, setActive, unitId, retireAll } = await setup();
    const pixel = await unitId('Pixel');
    await retireAll('Pixel');
    const off = await setActive(pixel, false);
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({
      id: pixel,
      name: 'Pixel',
      active: false,
      used: true,
      heads: [],
      activeMembers: 0,
      needsHead: false,
      clickUpFolderId: null,
    } satisfies UnitDto);
    const on = await setActive(pixel, true);
    expect(on.status).toBe(200);
    expect(((await on.json()) as UnitDto).active).toBe(true);
    expect(((await (await list()).json()) as UnitDto[]).map((u) => u.active)).toEqual([true, true]);
  });

  test('Unit chưa có ai: ngừng dùng được', async () => {
    const { add, setActive } = await setup();
    const moon = (await (await add({ name: 'Moon' })).json()) as UnitDto;
    expect((await setActive(moon.id, false)).status).toBe(200);
  });

  test.each(['false', 0, null])('active không phải boolean: 400 (%j)', async (active) => {
    const { setActive, unitId } = await setup();
    const res = await setActive(await unitId('Ocean'), active);
    expect(res.status).toBe(400);
  });

  test('Unit không có: 404', async () => {
    const { setActive } = await setup();
    expect((await setActive('999999', false)).status).toBe(404);
  });

  test('body có cả name và active: 400, không đổi gì', async () => {
    const { h, rename, unitId, retireAll } = await setup();
    await retireAll('Pixel');
    const res = await rename(await unitId('Pixel'), { name: 'Điểm', active: false });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Send either a new name or active, not both.' } satisfies ApiError);
    expect((await h.repos.units.list()).find((u) => u.name === 'Pixel')!.active).toBe(true);
  });
});

describe('DELETE /api/units/:id', () => {
  test('Unit chưa từng dùng: xóa khỏi danh mục', async () => {
    const { list, add, remove } = await setup();
    const moon = (await (await add({ name: 'Moon' })).json()) as UnitDto;
    const res = await remove(moon.id);
    expect(res.status).toBe(200);
    expect(((await (await list()).json()) as UnitDto[]).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('Unit có nhân viên (kể cả không Active): 400, không xóa', async () => {
    const { h, remove, unitId, retireAll, setActive } = await setup();
    const pixel = await unitId('Pixel');
    await retireAll('Pixel');
    await setActive(pixel, false);
    const res = await remove(pixel);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Unit "Pixel" has been used and cannot be deleted. Deactivate it instead.',
    } satisfies ApiError);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('Unit chỉ có bản ghi chấm công: 400, không xóa', async () => {
    const { h, add, remove } = await setup();
    const moon = (await (await add({ name: 'Moon' })).json()) as UnitDto;
    const day = '2026-12-04';
    await h.repos.attendance.mutate(recordIdOf(parseLocalDate(day), 'TNM001'), () =>
      makeRecord('TNM001', day, { unit: { id: moon.id, name: 'Moon' } }),
    );
    expect((await remove(moon.id)).status).toBe(400);
    expect((await h.repos.units.list()).map((u) => u.name)).toContain('Moon');
  });

  test('Unit không có: 404', async () => {
    const { remove } = await setup();
    expect((await remove('999999')).status).toBe(404);
  });

  test('thiếu hoặc sai Origin: 403, không xóa', async () => {
    const { h, add, remove } = await setup();
    const moon = (await (await add({ name: 'Moon' })).json()) as UnitDto;
    for (const headers of [{}, { Origin: 'https://evil.com' }] as Record<string, string>[]) {
      expect((await remove(moon.id, ADMIN, headers)).status).toBe(403);
    }
    expect((await h.repos.units.list()).map((u) => u.name)).toContain('Moon');
  });
});

describe('sau khi đổi tên', () => {
  const RENAMED = 'Biển';
  const get = async (s: Awaited<ReturnType<typeof setup>>, path: string, upn = ADMIN) =>
    s.app.request(path, { headers: { Cookie: await s.cookie(upn) } });

  test('danh sách nhân viên hiện tên mới; UnitHistory giữ nguyên', async () => {
    const s = await setup();
    const tnm001 = (await s.h.repos.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    s.h.repos.employees.update(tnm001.id, { unitHistory: '01/2026: chuyển từ Pixel sang Ocean' });
    await s.h.cache.refresh();
    expect((await s.rename(await s.unitId('Ocean'), { name: RENAMED })).status).toBe(200);
    const list = (await (await get(s, '/api/employees')).json()) as EmployeeDto[];
    const ocean = list.filter((e) => e.unit?.id === tnm001.unit!.id).map((e) => [e.personnelId, e.unit!.name]);
    expect(ocean).toEqual([
      ['TNM001', RENAMED],
      ['TNM010', RENAMED],
    ]);
    const stored = (await s.h.repos.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    expect(stored.unitHistory).toBe('01/2026: chuyển từ Pixel sang Ocean');
  });

  test('báo cáo một ngày cũ có chấm công của thành viên Unit hiện tên mới', async () => {
    const s = await setup();
    const day = '2026-12-04';
    const ocean = { id: await s.unitId('Ocean'), name: 'Ocean' };
    await s.h.repos.attendance.mutate(recordIdOf(parseLocalDate(day), 'TNM001'), () =>
      makeRecord('TNM001', day, { unit: ocean, inMorning: punch(day, '08:20'), shift1Status: 'LATE', lateMinutes: 20 }),
    );
    expect((await s.rename(ocean.id, { name: RENAMED })).status).toBe(200);
    for (const [path, upn] of [
      [`/api/reports/ngay/${day}`, 'tnm010@tenomad.test'],
      [`/api/reports/tuan/${day}`, 'tnm010@tenomad.test'],
    ] as const) {
      const res = await get(s, path, upn);
      expect(res.status, path).toBe(200);
      // "Phạm Head Ocean" là họ tên, không phải tên Unit.
      const text = JSON.stringify(await res.json()).replaceAll('Phạm Head Ocean', '');
      expect(text, path).toContain(RENAMED);
      expect(text, path).not.toContain('Ocean');
    }
  });

  test('file Excel bảng công hiện tên mới', async () => {
    const s = await setup();
    expect((await s.rename(await s.unitId('Ocean'), { name: RENAMED })).status).toBe(200);
    const res = await s.app.request('/api/admin/export', {
      method: 'POST',
      headers: { Cookie: await s.cookie(ADMIN), Origin: s.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: '2026-12' }),
    });
    expect(res.status).toBe(200);
    const [bytes] = [...s.h.exportStore.files.values()];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes!) as unknown as ExcelJS.Buffer);
    const cells: string[] = [];
    wb.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell.text))));
    expect(cells).toContain(RENAMED);
    expect(cells.some((c) => c.replaceAll('Phạm Head Ocean', '').includes('Ocean'))).toBe(false);
  });
});

describe('Folder ClickUp của Unit', () => {
  /** Harness có ClickUp giả với Folder `FOLDER` và `901800000000`. */
  async function withFolders(options: { clickUpArchiveEnabled?: boolean } = {}) {
    const s = await setup(options);
    s.h.clickUp.addFolder(FOLDER, [{ id: '901', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' }]);
    s.h.clickUp.addFolder('901800000000', []);
    return s;
  }
  const folderOf = async (s: Awaited<ReturnType<typeof setup>>, name: string) =>
    ((await (await s.list()).json()) as UnitDto[]).find((u) => u.name === name)!.clickUpFolderId;

  test.each([ADMIN, OWNER_EMAIL])('%s đặt, đổi rồi xóa Folder của Unit; đặt và đổi đều kiểm tra Folder trên ClickUp', async (upn) => {
    const s = await withFolders();
    const ocean = await s.unitId('Ocean');
    const set = await s.rename(ocean, { name: 'Ocean', clickUpFolderId: ` ${FOLDER} ` }, upn);
    expect(set.status).toBe(200);
    expect(((await set.json()) as UnitDto).clickUpFolderId).toBe(FOLDER);
    expect(await folderOf(s, 'Ocean')).toBe(FOLDER);
    expect((await s.rename(ocean, { name: 'Ocean', clickUpFolderId: '901800000000' }, upn)).status).toBe(200);
    expect(await folderOf(s, 'Ocean')).toBe('901800000000');
    expect(s.h.clickUp.calls).toEqual([
      { op: 'listLists', id: FOLDER },
      { op: 'listLists', id: '901800000000' },
    ]);
    const cleared = await s.rename(ocean, { name: 'Ocean', clickUpFolderId: '' }, upn);
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as UnitDto).clickUpFolderId).toBeNull();
    expect(s.h.clickUp.calls).toHaveLength(2);
  });

  test('xóa bằng null cũng được và không gọi ClickUp, kể cả khi token hỏng', async () => {
    const s = await withFolders();
    const ocean = await s.unitId('Ocean');
    await s.rename(ocean, { name: 'Ocean', clickUpFolderId: FOLDER });
    s.h.clickUp.tokenRejected = true;
    expect((await s.rename(ocean, { name: 'Ocean', clickUpFolderId: null })).status).toBe(200);
    expect(await folderOf(s, 'Ocean')).toBeNull();
    expect(s.h.clickUp.calls).toHaveLength(1);
  });

  test('thêm Unit kèm Folder: kiểm tra rồi lưu cùng Unit mới', async () => {
    const s = await withFolders();
    const res = await s.add({ name: 'Moon', clickUpFolderId: FOLDER });
    expect(res.status).toBe(200);
    expect(((await res.json()) as UnitDto).clickUpFolderId).toBe(FOLDER);
    expect(await folderOf(s, 'Moon')).toBe(FOLDER);
  });

  test('Folder không có trên ClickUp: 400, không đổi tên cũng không đổi Folder', async () => {
    const s = await withFolders();
    const ocean = await s.unitId('Ocean');
    const res = await s.rename(ocean, { name: 'Biển', clickUpFolderId: '123' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'ClickUp Folder 123 was not found.', field: 'clickUpFolderId' } satisfies UnitErrorDto);
    expect((await s.h.repos.units.list()).find((u) => u.id === ocean)).toMatchObject({ name: 'Ocean', clickUpFolderId: null });
  });

  test('token không vào được Folder: 400 với câu báo riêng', async () => {
    const s = await withFolders();
    s.h.clickUp.deniedFolders.add(FOLDER);
    const res = await s.rename(await s.unitId('Ocean'), { name: 'Ocean', clickUpFolderId: FOLDER });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: `The ClickUp token cannot access Folder ${FOLDER}.`,
      field: 'clickUpFolderId',
    } satisfies UnitErrorDto);
    expect(await folderOf(s, 'Ocean')).toBeNull();
  });

  test('thêm Unit với Folder không có: 400, không thêm Unit', async () => {
    const s = await withFolders();
    expect((await s.add({ name: 'Moon', clickUpFolderId: '123' })).status).toBe(400);
    expect((await s.h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('đổi tên mà giữ nguyên Folder: không kiểm tra lại, ClickUp lỗi vẫn đổi tên được', async () => {
    const s = await withFolders();
    const ocean = await s.unitId('Ocean');
    await s.rename(ocean, { name: 'Ocean', clickUpFolderId: FOLDER });
    s.h.clickUp.tokenRejected = true;
    expect((await s.rename(ocean, { name: 'Biển', clickUpFolderId: FOLDER })).status).toBe(200);
    expect(s.h.clickUp.calls).toHaveLength(1);
  });

  test('body đổi tên không có clickUpFolderId: giữ Folder đã lưu', async () => {
    const s = await withFolders();
    const ocean = await s.unitId('Ocean');
    await s.rename(ocean, { name: 'Ocean', clickUpFolderId: FOLDER });
    expect((await s.rename(ocean, { name: 'Biển' })).status).toBe(200);
    expect(await folderOf(s, 'Biển')).toBe(FOLDER);
  });

  test.each([5, true, {}])('clickUpFolderId không phải chuỗi: 400 (%j)', async (value) => {
    const s = await withFolders();
    const res = await s.rename(await s.unitId('Ocean'), { name: 'Ocean', clickUpFolderId: value });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'ClickUp Folder id must be text.', field: 'clickUpFolderId' } satisfies UnitErrorDto);
    expect(s.h.clickUp.calls).toEqual([]);
  });

  test('body có cả active và clickUpFolderId: 400, không đổi gì', async () => {
    const s = await withFolders();
    const { h, rename, unitId, retireAll } = s;
    await retireAll('Pixel');
    const res = await rename(await unitId('Pixel'), { active: false, clickUpFolderId: FOLDER });
    expect(res.status).toBe(400);
    expect((await h.repos.units.list()).find((u) => u.name === 'Pixel')).toMatchObject({ active: true, clickUpFolderId: null });
  });

  describe('chưa đặt CLICKUP_ARCHIVE_TOKEN', () => {
    test('/api/me báo tính năng tắt; có token thì bật', async () => {
      for (const [clickUpArchiveEnabled, expected] of [[false, false], [true, true]] as const) {
        const s = await setup({ clickUpArchiveEnabled });
        const me = await s.app.request('/api/me', { headers: { Cookie: await s.cookie(ADMIN) } });
        expect(((await me.json()) as MeDto).clickUpArchiveEnabled).toBe(expected);
      }
    });

    test('đặt Folder: 400, không lưu; Folder rỗng thì bỏ qua, vẫn thêm và đổi tên được', async () => {
      const s = await withFolders({ clickUpArchiveEnabled: false });
      const ocean = await s.unitId('Ocean');
      const res = await s.rename(ocean, { name: 'Ocean', clickUpFolderId: FOLDER });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'ClickUp archive is not set up on this server.', field: 'clickUpFolderId' } satisfies UnitErrorDto);
      expect(await folderOf(s, 'Ocean')).toBeNull();
      expect((await s.rename(ocean, { name: 'Biển', clickUpFolderId: '' })).status).toBe(200);
      expect((await s.add({ name: 'Moon', clickUpFolderId: null })).status).toBe(200);
      expect(s.h.clickUp.calls).toEqual([]);
    });
  });
});
