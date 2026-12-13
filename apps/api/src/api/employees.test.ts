import type { EmployeeDto, EmployeeErrorDto, EmployeeImportResultDto, EmployeeUpdateDto, NewEmployeeDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';

/** `refreshFails`: làm mới cache sau khi ghi luôn lỗi (DB vẫn ghi được), như mất kết nối lúc đọc lại. */
async function setup(options: { refreshFails?: boolean } = {}) {
  const h = createHarness({ now: vn('2026-12-07', '09:00'), ownerEmail: OWNER_EMAIL });
  await h.cache.refresh();
  const deps = h.siteDeps;
  if (options.refreshFails === true) {
    const failing = () => Promise.reject(new Error('mất kết nối'));
    deps.refreshCache = failing;
    deps.referenceData = h.buildReferenceData({ refreshCache: failing });
  }
  const app = createApi(deps);
  const origin = new URL(deps.config.site.baseUrl).origin;
  const cookie = (upn: string) => sessionCookie(deps, upn);
  /** Id của Unit trong danh mục của harness. */
  const unitId = async (name: string) => (await h.repos.units.list()).find((u) => u.name === name)!.id;
  const get = async (upn = ADMIN) => app.request('/api/employees', { headers: { Cookie: await cookie(upn) } });
  const add = async (body: Partial<NewEmployeeDto>, upn = ADMIN) =>
    app.request('/api/employees', {
      method: 'POST',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...NEW, unitId: await unitId('Ocean'), ...body }),
    });
  const edit = async (personnelId: string, body: Partial<EmployeeUpdateDto>, upn = ADMIN) =>
    app.request(`/api/employees/${personnelId}`, {
      method: 'PUT',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...EDIT, unitId: await unitId('Ocean'), ...body }),
    });
  const upload = async (file: File | null, upn = ADMIN) => {
    const form = new FormData();
    if (file !== null) form.set('file', file);
    return app.request('/api/employees/import', {
      method: 'POST',
      headers: { Cookie: await cookie(upn), Origin: origin },
      body: form,
    });
  };
  /** Danh sách bot đang thấy (qua cache). */
  const cached = async () => (await deps.employees.list()).map((e) => e.personnelId).sort();
  return { h, get, add, edit, upload, cached, unitId };
}

/** `unitId` mặc định là Ocean, do `add` điền vì id do danh mục cấp. */
const NEW: Omit<NewEmployeeDto, 'unitId'> = {
  personnelId: 'TNM100',
  fullName: 'Người Mới',
  email: 'moi@tenomad.test',
  role: 'Member',
  attendanceRequired: true,
  logworkRequired: true,
  active: true,
  startDate: '2026-12-01',
  endDate: '',
  shortName: '',
};

/** Form sửa TNM001 như đang có (fixture), trừ khi test đổi trường. */
const EDIT: Omit<EmployeeUpdateDto, 'unitId'> = {
  fullName: 'Nguyễn Văn A',
  email: 'tnm001@tenomad.test',
  role: 'Member',
  attendanceRequired: true,
  logworkRequired: true,
  active: true,
  startDate: '2026-01-01',
  endDate: '',
  shortName: '',
};

const HEADER = 'PersonnelID,FullName,Email,Unit,Role,AttendanceRequired,LogworkRequired,Active,StartDate';
const csv = (...lines: string[]) => new File([[HEADER, ...lines].join('\n')], 'nv.csv', { type: 'text/csv' });

describe('quyền', () => {
  test.each(['tnm001@tenomad.test', 'tnm010@tenomad.test', 'la@tenomad.test'])(
    '%s nhận 403 ở mọi route',
    async (upn) => {
      const { get, add, edit, upload } = await setup();
      for (const res of [await get(upn), await add({}, upn), await edit('TNM001', {}, upn), await upload(csv(), upn)]) {
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Only owner, Admin and CEO can access this page.' });
      }
    },
  );

  test('Admin, CEO và owner không có hồ sơ đều xem được', async () => {
    const { get } = await setup();
    expect((await get(ADMIN)).status).toBe(200);
    expect((await get('tnm030@tenomad.test')).status).toBe(200);
    expect((await get(OWNER_EMAIL)).status).toBe(200);
  });
});

test('GET trả mọi người (kể cả nghỉ việc), sắp theo mã, chỉ các trường của DTO', async () => {
  const { h, get } = await setup();
  h.repos.employees.update(h.people.find((p) => p.personnelId === 'TNM002')!.id, { active: false });
  await h.cache.refresh();
  const list = (await (await get()).json()) as EmployeeDto[];
  expect(list.map((e) => e.personnelId)).toEqual([...list.map((e) => e.personnelId)].sort());
  expect(list).toHaveLength(h.people.length);
  expect(list.find((e) => e.personnelId === 'TNM002')!.active).toBe(false);
  expect(Object.keys(list[0]!).sort()).toEqual(
    [
      'active',
      'attendanceRequired',
      'email',
      'endDate',
      'fullName',
      'logworkRequired',
      'personnelId',
      'role',
      'shortName',
      'startDate',
      'unit',
    ],
  );
});

describe('POST /api/employees', () => {
  test('thêm người mới: trả người đó, bot thấy ngay qua cache', async () => {
    const { add, cached } = await setup();
    const res = await add({});
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM100', unit: { name: 'Ocean' }, endDate: null, active: true });
    expect(await cached()).toContain('TNM100');
  });

  test('Unit không có trong danh mục: 400, không ghi', async () => {
    const { add, cached } = await setup();
    const res = await add({ unitId: '999' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['Unit not found.']);
    expect(await cached()).not.toContain('TNM100');
  });

  test.each(['Admin', 'CEO'] as const)('%s không thuộc Unit nào vẫn thêm được', async (role) => {
    const { add } = await setup();
    const res = await add({ role, unitId: '' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM100', role, unit: null });
  });

  test('owner thêm được', async () => {
    const { add } = await setup();
    expect((await add({}, OWNER_EMAIL)).status).toBe(200);
  });

  test('mã đã có: 400, không ghi đè', async () => {
    const { h, add } = await setup();
    const res = await add({ personnelId: 'TNM001', email: 'khac@tenomad.test' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Employee ID "TNM001" already exists.', errors: ['Employee ID "TNM001" already exists.'] });
    expect((await h.repos.employees.list()).find((e) => e.personnelId === 'TNM001')!.email).toBe('tnm001@tenomad.test');
  });

  test('email đã thuộc người khác (không phân biệt hoa thường): 400', async () => {
    const { add, cached } = await setup();
    const res = await add({ email: 'TNM001@tenomad.test' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['Email "TNM001@tenomad.test" is already assigned to TNM001']);
    expect(await cached()).not.toContain('TNM100');
  });

  test('thiếu trường bắt buộc, sai định dạng: 400 kèm từng lỗi', async () => {
    const { add } = await setup();
    const res = await add({ fullName: '', email: 'sai', startDate: '01/12/2026' });
    expect(res.status).toBe(400);
    const body = (await res.json()) as EmployeeErrorDto;
    expect(body.error).toBe('3 errors found, nothing was saved.');
    expect(body.errors).toEqual([
      'Email "sai" không hợp lệ',
      'FullName bị trống',
      'StartDate "01/12/2026" không hợp lệ (cần dạng YYYY-MM-DD)',
    ]);
  });

  test('body không phải JSON object: 400', async () => {
    const { h } = await setup();
    const res = await createApi(h.siteDeps).request('/api/employees', {
      method: 'POST',
      headers: { Cookie: await sessionCookie(h.siteDeps, ADMIN), Origin: new URL(h.siteDeps.config.site.baseUrl).origin },
      body: '[]',
    });
    expect(res.status).toBe(400);
  });
});

describe('PUT /api/employees/:personnelId', () => {
  test('sửa: lưu mọi trường của form, giữ lịch sử Unit, bot thấy ngay qua cache', async () => {
    const { h, edit, unitId } = await setup();
    h.repos.employees.update(h.people.find((p) => p.personnelId === 'TNM001')!.id, { unitHistory: 'Pixel→Ocean' });
    await h.cache.refresh();
    const res = await edit('TNM001', {
      fullName: 'Nguyễn Văn A (đổi)',
      email: 'A.Moi@tenomad.test',
      unitId: await unitId('Pixel'),
      role: 'Head',
      logworkRequired: false,
      active: false,
      endDate: '2026-11-30',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM001', fullName: 'Nguyễn Văn A (đổi)', unit: { name: 'Pixel' } });
    const after = (await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    expect(after).toMatchObject({
      fullName: 'Nguyễn Văn A (đổi)',
      email: 'A.Moi@tenomad.test',
      unit: { name: 'Pixel' },
      role: 'Head',
      logworkRequired: false,
      active: false,
      endDate: '2026-11-30',
      unitHistory: 'Pixel→Ocean',
    });
  });

  test('owner sửa được; giữ nguyên email của chính mình không bị coi là trùng', async () => {
    const { edit } = await setup();
    expect((await edit('TNM001', { email: 'TNM001@tenomad.test' }, OWNER_EMAIL)).status).toBe(200);
  });

  test('mã không có: 404', async () => {
    const { edit, cached } = await setup();
    const res = await edit('TNM999', { email: 'moi@tenomad.test' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Employee not found.' });
    expect(await cached()).not.toContain('TNM999');
  });

  test('email đã thuộc người khác: 400, không ghi', async () => {
    const { h, edit } = await setup();
    const res = await edit('TNM001', { email: 'tnm002@tenomad.test', fullName: 'Tên mới' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['Email "tnm002@tenomad.test" is already assigned to TNM002']);
    expect((await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!.fullName).toBe('Nguyễn Văn A');
  });

  test('thiếu trường bắt buộc, sai định dạng: 400 kèm từng lỗi', async () => {
    const { edit } = await setup();
    const res = await edit('TNM001', { fullName: '', email: 'sai' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['Email "sai" không hợp lệ', 'FullName bị trống']);
  });

  test('thiếu Origin: 403, không ghi', async () => {
    const { h } = await setup();
    const res = await createApi(h.siteDeps).request('/api/employees/TNM001', {
      method: 'PUT',
      headers: { Cookie: await sessionCookie(h.siteDeps, ADMIN), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...EDIT, fullName: 'Tên mới' }),
    });
    expect(res.status).toBe(403);
    expect((await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!.fullName).toBe('Nguyễn Văn A');
  });
});

describe('Sync ClickUp do người đó tự bật', () => {
  const syncEnabledOf = async (s: Awaited<ReturnType<typeof setup>>, personnelId: string) =>
    (await s.h.siteDeps.employees.list()).find((e) => e.personnelId === personnelId)?.clickUpSyncEnabled;

  test('sửa người qua form hay import đều giữ Sync ClickUp đang bật; người mới mặc định tắt', async () => {
    const s = await setup();
    s.h.repos.employees.update(s.h.people.find((p) => p.personnelId === 'TNM001')!.id, { clickUpSyncEnabled: true });
    await s.h.cache.refresh();

    expect((await s.edit('TNM001', { fullName: 'Nguyễn Văn A (đổi)' })).status).toBe(200);
    expect(await syncEnabledOf(s, 'TNM001')).toBe(true);

    const res = await s.upload(
      csv(
        'TNM001,Nguyễn Văn A,tnm001@tenomad.test,Ocean,Member,true,true,true,2026-01-01',
        'TNM100,Người Mới,moi@tenomad.test,Ocean,Member,true,true,true,2026-12-01',
      ),
    );
    expect(res.status).toBe(200);
    expect(await syncEnabledOf(s, 'TNM001')).toBe(true);
    expect(await syncEnabledOf(s, 'TNM100')).toBe(false);
    expect((await s.add({ personnelId: 'TNM101', email: 'moi2@tenomad.test' })).status).toBe(200);
    expect(await syncEnabledOf(s, 'TNM101')).toBe(false);
  });
});

describe('Tên ngắn (ShortName)', () => {
  /** Gán tên ngắn cho một người có sẵn trong harness. */
  async function withShortName(s: Awaited<ReturnType<typeof setup>>, personnelId: string, shortName: string) {
    s.h.repos.employees.update(s.h.people.find((p) => p.personnelId === personnelId)!.id, { shortName });
    await s.h.cache.refresh();
  }
  const shortNameOf = async (s: Awaited<ReturnType<typeof setup>>, personnelId: string) =>
    (await s.h.siteDeps.employees.list()).find((e) => e.personnelId === personnelId)?.shortName;

  test('thêm người có tên ngắn: lưu, trả trong DTO và danh sách', async () => {
    const s = await setup();
    const res = await s.add({ shortName: 'TrisJr' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM100', shortName: 'TrisJr' });
    const list = (await (await s.get()).json()) as EmployeeDto[];
    expect(list.find((e) => e.personnelId === 'TNM100')!.shortName).toBe('TrisJr');
  });

  test('để trống: không có tên ngắn', async () => {
    const s = await setup();
    await withShortName(s, 'TNM001', 'TrisJr');
    const res = await s.edit('TNM001', { shortName: '' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM001', shortName: null });
    expect(await shortNameOf(s, 'TNM001')).toBeNull();
  });

  test('có khoảng trắng: 400, không ghi', async () => {
    const s = await setup();
    const res = await s.add({ shortName: 'Tris Jr' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['ShortName "Tris Jr" không được chứa khoảng trắng']);
    expect(await s.cached()).not.toContain('TNM100');
  });

  test('trùng tên ngắn của người khác (không phân biệt hoa thường): 400, không ghi', async () => {
    const s = await setup();
    await withShortName(s, 'TNM001', 'TrisJr');
    const added = await s.add({ shortName: 'TRISJR' });
    expect(added.status).toBe(400);
    expect(((await added.json()) as EmployeeErrorDto).errors).toEqual(['Short name "TRISJR" is already assigned to TNM001']);
    expect(await s.cached()).not.toContain('TNM100');
    const edited = await s.edit('TNM002', { email: 'tnm002@tenomad.test', shortName: 'trisjr' });
    expect(edited.status).toBe(400);
    expect(await shortNameOf(s, 'TNM002')).toBeNull();
  });

  test('sửa người giữ nguyên tên ngắn của chính mình, hoặc chỉ đổi hoa thường: 200', async () => {
    const s = await setup();
    await withShortName(s, 'TNM001', 'TrisJr');
    expect((await s.edit('TNM001', { shortName: 'TrisJr' })).status).toBe(200);
    expect((await s.edit('TNM001', { shortName: 'trisjr' })).status).toBe(200);
    expect(await shortNameOf(s, 'TNM001')).toBe('trisjr');
  });

  test('import có cột ShortName: ghi tên ngắn, ô trống là không có', async () => {
    const s = await setup();
    await withShortName(s, 'TNM001', 'TrisJr');
    const res = await s.upload(
      new File(
        [
          'PersonnelID,FullName,Email,Role,StartDate,ShortName\n' +
            'TNM100,Người Mới,moi@tenomad.test,Member,2026-12-01,NguoiMoi\n' +
            'TNM001,Nguyễn Văn A,tnm001@tenomad.test,Member,2026-01-01,',
        ],
        'nv.csv',
      ),
    );
    expect(res.status).toBe(200);
    expect(await shortNameOf(s, 'TNM100')).toBe('NguoiMoi');
    expect(await shortNameOf(s, 'TNM001')).toBeNull();
  });

  test('import không có cột ShortName: người đã có giữ tên ngắn cũ', async () => {
    const s = await setup();
    await withShortName(s, 'TNM001', 'TrisJr');
    const res = await s.upload(csv('TNM001,Nguyễn Văn A (đổi),tnm001@tenomad.test,Ocean,Member,true,true,true,2026-01-01'));
    expect(res.status).toBe(200);
    expect(await shortNameOf(s, 'TNM001')).toBe('TrisJr');
  });

  test('import: ShortName có khoảng trắng, trùng trong file, trùng người khác trong DB là lỗi theo dòng, không ghi', async () => {
    const s = await setup();
    await withShortName(s, 'TNM002', 'BinhT');
    const before = await s.cached();
    const res = await s.upload(
      new File(
        [
          'PersonnelID,FullName,Email,Role,StartDate,ShortName\n' +
            'TNM100,A,a100@tenomad.test,Member,2026-12-01,Tris Jr\n' +
            'TNM101,B,a101@tenomad.test,Member,2026-12-01,Moi\n' +
            'TNM102,C,a102@tenomad.test,Member,2026-12-01,MOI\n' +
            'TNM103,D,a103@tenomad.test,Member,2026-12-01,binht',
        ],
        'nv.csv',
      ),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([
      '2: ShortName "Tris Jr" không được chứa khoảng trắng',
      '4: ShortName "MOI" trùng với dòng 3',
    ]);
    expect(await s.cached()).toEqual(before);
    const dbOnly = await s.upload(
      new File(['PersonnelID,FullName,Email,Role,StartDate,ShortName\nTNM103,D,a103@tenomad.test,Member,2026-12-01,binht'], 'nv.csv'),
    );
    expect(dbOnly.status).toBe(400);
    expect(((await dbOnly.json()) as EmployeeErrorDto).errors).toEqual(['2: ShortName "binht" đã thuộc về TNM002']);
    expect(await s.cached()).toEqual(before);
  });
});

describe('Unit ngừng dùng', () => {
  /** Thêm Unit Moon rồi ngừng dùng; `retire`: TNM001 nghỉ việc và đang thuộc Moon. */
  async function withMoon(retire = false) {
    const s = await setup();
    const moon = (await s.h.repos.units.add('Moon'))!;
    expect(await s.h.repos.units.setActive(moon.id, false)).toMatchObject({ active: false });
    if (retire) {
      const a = s.h.people.find((p) => p.personnelId === 'TNM001')!;
      s.h.repos.employees.update(a.id, { active: false, unit: { id: moon.id, name: 'Moon' } });
      await s.h.cache.refresh();
    }
    return { ...s, moon };
  }
  const INACTIVE = 'Unit "Moon" is inactive.';

  test.each([true, false])('thêm người (active=%s) vào Unit ngừng dùng: 400, không ghi', async (active) => {
    const { add, cached, moon } = await withMoon();
    const res = await add({ unitId: moon.id, active });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([INACTIVE]);
    expect(await cached()).not.toContain('TNM100');
  });

  test('chuyển người Active sang Unit ngừng dùng: 400, không ghi', async () => {
    const { h, edit, moon } = await withMoon();
    const res = await edit('TNM001', { unitId: moon.id });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([INACTIVE]);
    expect((await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!.unit!.name).toBe('Ocean');
  });

  test('người không Active đang thuộc Unit ngừng dùng: lưu giữ nguyên Unit được', async () => {
    const { edit, moon } = await withMoon(true);
    const res = await edit('TNM001', { unitId: moon.id, active: false, fullName: 'Tên mới' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ fullName: 'Tên mới', unit: { name: 'Moon' }, active: false });
  });

  test('người không Active đang thuộc Unit ngừng dùng, lưu thành Active: 400, không ghi', async () => {
    const { h, edit, moon } = await withMoon(true);
    const res = await edit('TNM001', { unitId: moon.id, active: true });
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([INACTIVE]);
    expect((await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!.active).toBe(false);
  });

  test('import: dòng có Unit ngừng dùng là lỗi theo dòng, không ghi', async () => {
    const { upload, cached } = await withMoon();
    const before = await cached();
    const res = await upload(csv('TNM100,Người Mới,moi@tenomad.test,Moon,Member,true,true,false,2026-12-01'));
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['2: Unit "Moon" đã ngừng dùng']);
    expect(await cached()).toEqual(before);
  });

  test('import không có cột Unit: người đang thuộc Unit ngừng dùng thành Active là lỗi theo dòng, không ghi', async () => {
    const { h, upload } = await withMoon(true);
    const file = new File(
      ['PersonnelID,FullName,Email,Role,StartDate,Active\nTNM002,B,tnm002@tenomad.test,Member,2026-01-01,true\nTNM001,A,tnm001@tenomad.test,Member,2026-01-01,true'],
      'nv.csv',
    );
    const res = await upload(file);
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['3: Unit "Moon" đã ngừng dùng']);
    expect((await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!.active).toBe(false);
  });
});

describe('DB đã ghi mà làm mới cache lỗi: vẫn 200, trả đúng dữ liệu vừa ghi', () => {
  test('thêm từ form', async () => {
    const { add } = await setup({ refreshFails: true });
    const res = await add({});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      personnelId: 'TNM100',
      fullName: 'Người Mới',
      email: 'moi@tenomad.test',
      unit: expect.objectContaining({ name: 'Ocean' }) as unknown,
      role: 'Member',
      attendanceRequired: true,
      logworkRequired: true,
      active: true,
      startDate: '2026-12-01',
      endDate: null,
      shortName: null,
    });
  });

  test('sửa từ form', async () => {
    const { edit } = await setup({ refreshFails: true });
    const res = await edit('TNM001', { fullName: 'Nguyễn Văn A (đổi)' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ personnelId: 'TNM001', fullName: 'Nguyễn Văn A (đổi)', unit: { name: 'Ocean' } });
  });

  test('import', async () => {
    const { h, upload } = await setup({ refreshFails: true });
    const res = await upload(
      csv(
        'TNM100,Người Mới,moi@tenomad.test,Ocean,Member,true,true,true,2026-12-01',
        'TNM001,Nguyễn Văn A (đổi),tnm001@tenomad.test,Pixel,Member,true,true,true,2026-01-01',
      ),
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as EmployeeImportResultDto).toEqual({ created: 1, updated: 1 });
    expect((await h.repos.employees.list()).map((e) => e.personnelId)).toContain('TNM100');
  });
});

describe('POST /api/employees/import', () => {
  test('CSV: thêm người mới, ghi đè người cùng mã, đếm đúng', async () => {
    const { h, upload, cached } = await setup();
    const res = await upload(
      csv(
        'TNM100,Người Mới,moi@tenomad.test,Ocean,Member,true,true,true,2026-12-01',
        'TNM001,Nguyễn Văn A (đổi),tnm001@tenomad.test,Pixel,Member,có,không,1,2026-01-01',
      ),
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as EmployeeImportResultDto).toEqual({ created: 1, updated: 1 });
    expect(await cached()).toContain('TNM100');
    const a = (await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    expect(a).toMatchObject({ fullName: 'Nguyễn Văn A (đổi)', unit: { name: 'Pixel' }, logworkRequired: false });
  });

  test('cột Unit là tên, không phân biệt hoa thường; lấy Unit trong danh mục', async () => {
    const { h, upload, unitId } = await setup();
    const res = await upload(csv('TNM100,Người Mới,moi@tenomad.test,ocean,Member,true,true,true,2026-12-01'));
    expect(res.status).toBe(200);
    const e = (await h.siteDeps.employees.list()).find((x) => x.personnelId === 'TNM100')!;
    expect(e.unit).toEqual({ id: await unitId('Ocean'), name: 'Ocean' });
  });

  test('tên Unit không có trong danh mục: lỗi theo dòng, không ghi, không tạo Unit', async () => {
    const { h, upload, cached } = await setup();
    const before = await cached();
    const res = await upload(
      csv('TNM100,Người Mới,moi@tenomad.test,Ocean,Member,true,true,true,2026-12-01', 'TNM101,Người Hai,hai@tenomad.test,Moon,Member,true,true,true,2026-12-01'),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['3: Unit "Moon" không có trong danh mục']);
    expect(await cached()).toEqual(before);
    expect((await h.repos.units.list()).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('ghi đè chỉ theo cột có trong file: cột thiếu giữ giá trị cũ, ô trống ở cột có mặt thì xóa', async () => {
    const { h, upload } = await setup();
    const a = h.people.find((p) => p.personnelId === 'TNM001')!;
    h.repos.employees.update(a.id, { active: false, endDate: parseLocalDate('2026-11-30'), unitHistory: 'Pixel→Ocean' });
    await h.cache.refresh();
    const res = await upload(new File(['PersonnelID,FullName,Email,Role,StartDate,Unit\nTNM001,A mới,tnm001@tenomad.test,Member,2026-01-01,'], 'nv.csv'));
    expect(res.status).toBe(200);
    const after = (await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    expect(after).toMatchObject({
      fullName: 'A mới',
      unit: null,
      active: false,
      endDate: '2026-11-30',
      unitHistory: 'Pixel→Ocean',
    });
  });

  test('file cũ còn cột ClickUpUserId: vẫn nhập, cột đó bị bỏ qua', async () => {
    const { h, upload } = await setup();
    const res = await upload(
      new File(
        [
          'PersonnelID,FullName,Email,Unit,Role,ClickUpUserId,AttendanceRequired,LogworkRequired,Active,StartDate\n' +
            'TNM100,Người Mới,moi@tenomad.test,Ocean,Member,cu100,true,false,true,2026-12-01',
        ],
        'nv.csv',
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ created: 1, updated: 0 });
    const e = (await h.siteDeps.employees.list()).find((x) => x.personnelId === 'TNM100')!;
    expect(e).toMatchObject({ unit: { name: 'Ocean' }, logworkRequired: false, startDate: '2026-12-01' });
    expect(e).not.toHaveProperty('clickUpUserId');
  });

  test('có dòng lỗi: 400 liệt kê lỗi theo dòng, không ghi dòng nào', async () => {
    const { upload, cached } = await setup();
    const before = await cached();
    const res = await upload(
      csv('TNM100,Người Mới,moi@tenomad.test,Ocean,Member,true,true,true,2026-12-01', 'TNM101,,x@tenomad.test,,Boss,true,true,true,2026-12-01'),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([
      '3: FullName bị trống',
      '3: Role "Boss" không hợp lệ (nhận Member, Head, Admin, CEO)',
    ]);
    expect(await cached()).toEqual(before);
  });

  test('email trùng người khác trong DB: 400, không ghi gì', async () => {
    const { upload, cached } = await setup();
    const before = await cached();
    const res = await upload(csv('TNM100,Người Mới,tnm002@tenomad.test,Ocean,Member,true,true,true,2026-12-01'));
    expect(res.status).toBe(400);
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual(['Email "tnm002@tenomad.test" is already assigned to TNM002']);
    expect(await cached()).toEqual(before);
  });

  test('XLSX: sheet đầu, ô ngày kiểu Date, ô boolean, bỏ hàng trống cuối', async () => {
    const { upload, h } = await setup();
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('NV');
    sheet.addRow(HEADER.split(','));
    sheet.addRow(['TNM100', 'Người Mới', 'moi@tenomad.test', 'Ocean', 'Member', true, false, true, new Date(Date.UTC(2026, 11, 1))]);
    sheet.getRow(5).getCell(1).numFmt = '@'; // hàng trống đã định dạng
    const data = await wb.xlsx.writeBuffer();
    const res = await upload(new File([new Uint8Array(data)], 'NV.XLSX'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ created: 1, updated: 0 });
    const e = (await h.siteDeps.employees.list()).find((x) => x.personnelId === 'TNM100')!;
    expect(e).toMatchObject({ startDate: '2026-12-01', attendanceRequired: true, logworkRequired: false });
  });

  test('đuôi file khác, file hỏng, file rỗng, thiếu file: 400 kèm câu báo', async () => {
    const { upload } = await setup();
    const cases: [File | null, string][] = [
      [new File(['x'], 'nv.xls'), 'Only .csv or .xlsx files are supported.'],
      [new File(['không phải zip'], 'nv.xlsx'), 'Could not read file. Please check that it is a valid .csv or .xlsx file.'],
      [csv(), 'File contains no employee rows.'],
      [null, 'No file selected.'],
    ];
    for (const [file, error] of cases) {
      const res = await upload(file);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error, errors: [error] });
    }
  });

  test('thiếu cột tiêu đề: báo ở dòng 1', async () => {
    const { upload } = await setup();
    const res = await upload(new File(['PersonnelID,FullName\nTNM100,A'], 'nv.csv'));
    expect(((await res.json()) as EmployeeErrorDto).errors).toEqual([
      '1: Email thiếu cột tiêu đề',
      '1: Role thiếu cột tiêu đề',
      '1: StartDate thiếu cột tiêu đề',
    ]);
  });

  test('file lớn hơn 2 MB: 413', async () => {
    const { upload } = await setup();
    const res = await upload(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'nv.csv'));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'File exceeds 2 MB.', errors: ['File exceeds 2 MB.'] });
  });
});
