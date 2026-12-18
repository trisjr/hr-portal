import type { LogworkProjectDto, TodayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const PATH = '/api/admin/logwork-projects';

function setup() {
  const h = createHarness({ now: vn(DAY, '17:40'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
  const app = createApi(h.siteDeps);
  const send = async (method: string, path: string, body?: unknown, upn = ADMIN) =>
    app.request(path, {
      method,
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const add = async (name: string) => (await (await send('POST', PATH, { name })).json()) as LogworkProjectDto;
  /** Tên các dự án trên form logwork của màn Check-out chiều TNM001 trong trang Hôm nay. */
  const checkOutProjects = async () => {
    const today = (await (await send('GET', '/api/today', undefined, MEMBER)).json()) as TodayDto;
    const views = today.punches.map((p) => p.view);
    const checkOut = views.find((v) => v.kind === 'checkOut' && v.view.shift === 'AFTERNOON');
    return checkOut?.kind === 'checkOut' ? checkOut.view.logworkEditor?.projects.map((p) => p.name) : undefined;
  };
  return { h, send, add, checkOutProjects };
}

describe('Dự án logwork do Admin quản lý (#67)', () => {
  test('Admin thêm dự án: trả dự án đang dùng, hiện trên form Check-out chiều', async () => {
    const { send, add, checkOutProjects } = setup();
    const res = await send('POST', PATH, { name: '  HR Portal  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: expect.any(String) as string, name: 'HR Portal', active: true, code: null, description: null });
    await add('Internal');
    expect(await checkOutProjects()).toEqual(['HR Portal', 'Internal']);
    expect(await (await send('GET', PATH)).json()).toEqual([
      expect.objectContaining({ name: 'HR Portal', active: true }),
      expect.objectContaining({ name: 'Internal', active: true }),
    ]);
  });

  test('Member không đọc, không ghi được dự án: 403, không đổi gì', async () => {
    const { h, send, add } = setup();
    const a = await add('HR Portal');
    for (const [method, path, body] of [
      ['GET', PATH, undefined],
      ['POST', PATH, { name: 'Internal' }],
      ['PUT', `${PATH}/${a.id}`, { name: 'Khác', active: false }],
      ['POST', `${PATH}/reorder`, { ids: [a.id] }],
    ] as const) {
      const res = await send(method, path, body, MEMBER);
      expect(res.status).toBe(403);
    }
    expect(await h.repos.logworkProjects.list()).toEqual([a]);
  });

  test('tên rỗng, quá dài hoặc trùng (không phân biệt hoa thường): 400, không thêm', async () => {
    const { h, send, add } = setup();
    const a = await add('HR Portal');
    for (const body of [{ name: '   ' }, { name: 'x'.repeat(101) }, { name: 'hr portal' }, {}, { name: 5 }]) {
      const res = await send('POST', PATH, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect(await h.repos.logworkProjects.list()).toEqual([a]);
  });

  test('đổi tên, ngừng dùng, dùng lại, sắp xếp lại; form Check-out theo đúng thứ tự và chỉ dự án đang dùng', async () => {
    const { send, add, checkOutProjects } = setup();
    const a = await add('HR Portal');
    const b = await add('Internal');
    const c = await add('Meeting');
    expect(await (await send('PUT', `${PATH}/${a.id}`, { name: 'HR Portal' })).json()).toEqual({ ...a, name: 'HR Portal' });
    expect((await send('PUT', `${PATH}/${b.id}`, { active: false })).status).toBe(200);
    const reordered = await send('POST', `${PATH}/reorder`, { ids: [c.id, b.id, a.id] });
    expect(await reordered.json()).toEqual([c, { ...b, active: false }, { ...a, name: 'HR Portal' }]);
    expect(await checkOutProjects()).toEqual(['Meeting', 'HR Portal']);
    await send('PUT', `${PATH}/${b.id}`, { active: true });
    expect(await checkOutProjects()).toEqual(['Meeting', 'Internal', 'HR Portal']);
  });

  test('sửa: id không có 404; tên trùng dự án khác, body sai 400; sắp xếp thiếu dự án 400', async () => {
    const { h, send, add } = setup();
    const a = await add('HR Portal');
    const b = await add('Internal');
    expect((await send('PUT', `${PATH}/999`, { name: 'Khác' })).status).toBe(404);
    for (const body of [{ name: 'HR PORTAL' }, { name: '' }, { active: 'no' }, {}]) {
      expect((await send('PUT', `${PATH}/${b.id}`, body)).status).toBe(400);
    }
    for (const body of [{ ids: [b.id] }, { ids: 'x' }, { ids: [b.id, a.id, 5] }]) {
      expect((await send('POST', `${PATH}/reorder`, body)).status).toBe(400);
    }
    expect(await h.repos.logworkProjects.list()).toEqual([a, b]);
  });

  test('đường dẫn cũ /api/admin/logwork-categories không còn: Admin nhận 404, không đổi gì', async () => {
    const { h, send, add } = setup();
    const a = await add('HR Portal');
    const OLD = '/api/admin/logwork-categories';
    for (const [method, path, body] of [
      ['GET', OLD, undefined],
      ['POST', OLD, { name: 'Internal' }],
      ['PUT', `${OLD}/${a.id}`, { name: 'Khác' }],
      ['POST', `${OLD}/reorder`, { ids: [a.id] }],
    ] as const) {
      expect((await send(method, path, body)).status).toBe(404);
    }
    expect(await h.repos.logworkProjects.list()).toEqual([a]);
  });
});

describe('Mã ClickUp của dự án (#244)', () => {
  test('thêm kèm mã: cắt khoảng trắng hai đầu; ô trống thì không có mã; không ép format', async () => {
    const { send } = setup();
    const res = await send('POST', PATH, { name: 'Backend Development', code: '  BE  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: expect.any(String) as string,
      name: 'Backend Development',
      active: true,
      code: 'BE',
      description: null,
    });
    for (const [name, code] of [['Internal', '   '], ['Meeting', '']] as const) {
      expect(await (await send('POST', PATH, { name, code })).json()).toMatchObject({ name, code: null });
    }
    expect(await (await send('POST', PATH, { name: 'Mobile', code: 'mobile app' })).json()).toMatchObject({
      code: 'mobile app',
    });
  });

  test('sửa chỉ mã là thay đổi hợp lệ: đổi mã, rồi xóa mã bằng chuỗi rỗng; tên và trạng thái giữ nguyên', async () => {
    const { send, add } = setup();
    const a = await add('Backend Development');
    const changed = await send('PUT', `${PATH}/${a.id}`, { code: ' BE ' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...a, code: 'BE' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { code: 'Back' })).json()).toEqual({ ...a, code: 'Back' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { code: '' })).json()).toEqual({ ...a, code: null });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { name: 'Backend' })).json()).toEqual({ ...a, name: 'Backend', code: null });
  });

  test('mã quá 20 ký tự, sai kiểu hoặc trùng mã ClickUp của dự án khác (không phân biệt hoa thường): 400, không đổi gì', async () => {
    const { h, send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', code: 'BE' })).json()) as LogworkProjectDto;
    const b = (await (await send('POST', PATH, { name: 'Frontend', code: 'FE' })).json()) as LogworkProjectDto;
    expect((await send('POST', PATH, { name: 'Twenty', code: 'x'.repeat(20) })).status).toBe(200);
    const before = await h.repos.logworkProjects.list();
    for (const body of [
      { name: 'Ops', code: 'x'.repeat(21) },
      { name: 'Ops', code: 5 },
      { name: 'Ops', code: ' be ' },
    ]) {
      const res = await send('POST', PATH, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    for (const body of [{ code: 'x'.repeat(21) }, { code: 5 }, { code: 'be' }, { name: 'Web', code: 'Be' }]) {
      const res = await send('PUT', `${PATH}/${b.id}`, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect(await h.repos.logworkProjects.list()).toEqual(before);
    expect(before.slice(0, 2)).toEqual([a, b]);
  });

  test('lỗi mã trùng nêu mã, khác lỗi tên trùng', async () => {
    const { send } = setup();
    await send('POST', PATH, { name: 'Backend', code: 'BE' });
    expect(await (await send('POST', PATH, { name: 'Bridge', code: 'be' })).json()).toEqual({
      error: 'Code "be" is already used by another project.',
    });
    expect(await (await send('POST', PATH, { name: 'backend', code: 'X' })).json()).toEqual({
      error: 'Project "backend" already exists.',
    });
  });

  test('CEO đặt mã như Admin; Member nhận 403, không đổi gì', async () => {
    const { h, send, add } = setup();
    const a = await add('Backend');
    expect((await send('PUT', `${PATH}/${a.id}`, { code: 'BE' }, MEMBER)).status).toBe(403);
    expect((await send('POST', PATH, { name: 'Ops', code: 'OP' }, MEMBER)).status).toBe(403);
    expect(await h.repos.logworkProjects.list()).toEqual([a]);
    expect(await (await send('PUT', `${PATH}/${a.id}`, { code: 'BE' }, CEO)).json()).toEqual({ ...a, code: 'BE' });
    expect(await (await send('POST', PATH, { name: 'Ops', code: 'OP' }, CEO)).json()).toMatchObject({ name: 'Ops', code: 'OP' });
  });
});

describe('Mô tả của dự án (#245)', () => {
  test('thêm kèm mô tả: cắt khoảng trắng hai đầu, giữ xuống dòng bên trong; ô trống thì không có mô tả', async () => {
    const { send } = setup();
    const res = await send('POST', PATH, { name: 'Backend', description: '  API, database.\nKhông gồm deploy.  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: expect.any(String) as string,
      name: 'Backend',
      active: true,
      code: null,
      description: 'API, database.\nKhông gồm deploy.',
    });
    for (const [name, description] of [['Internal', '   '], ['Meeting', '']] as const) {
      expect(await (await send('POST', PATH, { name, description })).json()).toMatchObject({ name, description: null });
    }
  });

  test('sửa chỉ mô tả là thay đổi hợp lệ: đổi, rồi xóa bằng chuỗi rỗng; tên, mã và trạng thái giữ nguyên', async () => {
    const { send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', code: 'BE' })).json()) as LogworkProjectDto;
    await send('PUT', `${PATH}/${a.id}`, { active: false });
    const inactive = { ...a, active: false };
    const changed = await send('PUT', `${PATH}/${a.id}`, { description: ' Server ' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...inactive, description: 'Server' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: 'API' })).json()).toEqual({ ...inactive, description: 'API' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { code: 'B' })).json()).toEqual({ ...inactive, code: 'B', description: 'API' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: '' })).json()).toEqual({ ...inactive, code: 'B', description: null });
  });

  test('mô tả quá 500 ký tự hoặc sai kiểu: 400, không đổi gì', async () => {
    const { h, send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', description: 'x'.repeat(500) })).json()) as LogworkProjectDto;
    expect(a.description).toBe('x'.repeat(500));
    const before = await h.repos.logworkProjects.list();
    for (const body of [
      { name: 'Ops', description: 'x'.repeat(501) },
      { name: 'Ops', description: 5 },
    ]) {
      const res = await send('POST', PATH, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    for (const body of [{ description: 'y'.repeat(501) }, { description: 5 }, { name: 'Web', description: 'y'.repeat(501) }]) {
      const res = await send('PUT', `${PATH}/${a.id}`, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect(await (await send('POST', PATH, { name: 'Ops', description: 'x'.repeat(501) })).json()).toEqual({
      error: 'Description must be at most 500 characters.',
    });
    expect(await h.repos.logworkProjects.list()).toEqual(before);
  });

  test('CEO sửa mô tả như Admin', async () => {
    const { send, add } = setup();
    const a = await add('Backend');
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: 'Server' }, CEO)).json()).toEqual({ ...a, description: 'Server' });
  });
});
