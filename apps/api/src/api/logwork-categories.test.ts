import type { LogworkCategoryDto, TodayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const PATH = '/api/admin/logwork-categories';

function setup() {
  const h = createHarness({ now: vn(DAY, '17:40'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
  const app = createApi(h.siteDeps);
  const send = async (method: string, path: string, body?: unknown, upn = ADMIN) =>
    app.request(path, {
      method,
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const add = async (name: string) => (await (await send('POST', PATH, { name })).json()) as LogworkCategoryDto;
  /** Tên các hạng mục trên form logwork của màn Check-out chiều TNM001 trong trang Hôm nay. */
  const checkOutCategories = async () => {
    const today = (await (await send('GET', '/api/today', undefined, MEMBER)).json()) as TodayDto;
    const views = today.punches.map((p) => p.view);
    const checkOut = views.find((v) => v.kind === 'checkOut' && v.view.shift === 'AFTERNOON');
    return checkOut?.kind === 'checkOut' ? checkOut.view.logworkEditor?.categories.map((c) => c.name) : undefined;
  };
  return { h, send, add, checkOutCategories };
}

describe('Hạng mục logwork do Admin quản lý (#67)', () => {
  test('Admin thêm hạng mục: trả hạng mục đang dùng, hiện trên form Check-out chiều', async () => {
    const { send, add, checkOutCategories } = setup();
    const res = await send('POST', PATH, { name: '  HR Portal  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: expect.any(String) as string, name: 'HR Portal', active: true, clickUpCode: null, description: null });
    await add('Internal');
    expect(await checkOutCategories()).toEqual(['HR Portal', 'Internal']);
    expect(await (await send('GET', PATH)).json()).toEqual([
      expect.objectContaining({ name: 'HR Portal', active: true }),
      expect.objectContaining({ name: 'Internal', active: true }),
    ]);
  });

  test('Member không đọc, không ghi được hạng mục: 403, không đổi gì', async () => {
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
    expect(await h.repos.logworkCategories.list()).toEqual([a]);
  });

  test('tên rỗng, quá dài hoặc trùng (không phân biệt hoa thường): 400, không thêm', async () => {
    const { h, send, add } = setup();
    const a = await add('HR Portal');
    for (const body of [{ name: '   ' }, { name: 'x'.repeat(101) }, { name: 'hr portal' }, {}, { name: 5 }]) {
      const res = await send('POST', PATH, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect(await h.repos.logworkCategories.list()).toEqual([a]);
  });

  test('đổi tên, ngừng dùng, dùng lại, sắp xếp lại; form Check-out theo đúng thứ tự và chỉ hạng mục đang dùng', async () => {
    const { send, add, checkOutCategories } = setup();
    const a = await add('HR Portal');
    const b = await add('Internal');
    const c = await add('Meeting');
    expect(await (await send('PUT', `${PATH}/${a.id}`, { name: 'HR Portal' })).json()).toEqual({ ...a, name: 'HR Portal' });
    expect((await send('PUT', `${PATH}/${b.id}`, { active: false })).status).toBe(200);
    const reordered = await send('POST', `${PATH}/reorder`, { ids: [c.id, b.id, a.id] });
    expect(await reordered.json()).toEqual([c, { ...b, active: false }, { ...a, name: 'HR Portal' }]);
    expect(await checkOutCategories()).toEqual(['Meeting', 'HR Portal']);
    await send('PUT', `${PATH}/${b.id}`, { active: true });
    expect(await checkOutCategories()).toEqual(['Meeting', 'Internal', 'HR Portal']);
  });

  test('sửa: id không có 404; tên trùng hạng mục khác, body sai 400; sắp xếp thiếu hạng mục 400', async () => {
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
    expect(await h.repos.logworkCategories.list()).toEqual([a, b]);
  });
});

describe('Mã ClickUp của hạng mục (#244)', () => {
  test('thêm kèm mã: cắt khoảng trắng hai đầu; ô trống thì không có mã; không ép format', async () => {
    const { send } = setup();
    const res = await send('POST', PATH, { name: 'Backend Development', clickUpCode: '  BE  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: expect.any(String) as string,
      name: 'Backend Development',
      active: true,
      clickUpCode: 'BE',
      description: null,
    });
    for (const [name, clickUpCode] of [['Internal', '   '], ['Meeting', '']] as const) {
      expect(await (await send('POST', PATH, { name, clickUpCode })).json()).toMatchObject({ name, clickUpCode: null });
    }
    expect(await (await send('POST', PATH, { name: 'Mobile', clickUpCode: 'mobile app' })).json()).toMatchObject({
      clickUpCode: 'mobile app',
    });
  });

  test('sửa chỉ mã là thay đổi hợp lệ: đổi mã, rồi xóa mã bằng chuỗi rỗng; tên và trạng thái giữ nguyên', async () => {
    const { send, add } = setup();
    const a = await add('Backend Development');
    const changed = await send('PUT', `${PATH}/${a.id}`, { clickUpCode: ' BE ' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...a, clickUpCode: 'BE' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { clickUpCode: 'Back' })).json()).toEqual({ ...a, clickUpCode: 'Back' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { clickUpCode: '' })).json()).toEqual({ ...a, clickUpCode: null });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { name: 'Backend' })).json()).toEqual({ ...a, name: 'Backend', clickUpCode: null });
  });

  test('mã quá 20 ký tự, sai kiểu hoặc trùng mã hạng mục khác (không phân biệt hoa thường): 400, không đổi gì', async () => {
    const { h, send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', clickUpCode: 'BE' })).json()) as LogworkCategoryDto;
    const b = (await (await send('POST', PATH, { name: 'Frontend', clickUpCode: 'FE' })).json()) as LogworkCategoryDto;
    expect((await send('POST', PATH, { name: 'Twenty', clickUpCode: 'x'.repeat(20) })).status).toBe(200);
    const before = await h.repos.logworkCategories.list();
    for (const body of [
      { name: 'Ops', clickUpCode: 'x'.repeat(21) },
      { name: 'Ops', clickUpCode: 5 },
      { name: 'Ops', clickUpCode: ' be ' },
    ]) {
      const res = await send('POST', PATH, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    for (const body of [{ clickUpCode: 'x'.repeat(21) }, { clickUpCode: 5 }, { clickUpCode: 'be' }, { name: 'Web', clickUpCode: 'Be' }]) {
      const res = await send('PUT', `${PATH}/${b.id}`, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect(await h.repos.logworkCategories.list()).toEqual(before);
    expect(before.slice(0, 2)).toEqual([a, b]);
  });

  test('lỗi mã trùng nêu mã, khác lỗi tên trùng', async () => {
    const { send } = setup();
    await send('POST', PATH, { name: 'Backend', clickUpCode: 'BE' });
    expect(await (await send('POST', PATH, { name: 'Bridge', clickUpCode: 'be' })).json()).toEqual({
      error: 'ClickUp code "be" is already used by another category.',
    });
    expect(await (await send('POST', PATH, { name: 'backend', clickUpCode: 'X' })).json()).toEqual({
      error: 'Category "backend" already exists.',
    });
  });

  test('CEO đặt mã như Admin; Member nhận 403, không đổi gì', async () => {
    const { h, send, add } = setup();
    const a = await add('Backend');
    expect((await send('PUT', `${PATH}/${a.id}`, { clickUpCode: 'BE' }, MEMBER)).status).toBe(403);
    expect((await send('POST', PATH, { name: 'Ops', clickUpCode: 'OP' }, MEMBER)).status).toBe(403);
    expect(await h.repos.logworkCategories.list()).toEqual([a]);
    expect(await (await send('PUT', `${PATH}/${a.id}`, { clickUpCode: 'BE' }, CEO)).json()).toEqual({ ...a, clickUpCode: 'BE' });
    expect(await (await send('POST', PATH, { name: 'Ops', clickUpCode: 'OP' }, CEO)).json()).toMatchObject({ name: 'Ops', clickUpCode: 'OP' });
  });
});

describe('Mô tả của hạng mục (#245)', () => {
  test('thêm kèm mô tả: cắt khoảng trắng hai đầu, giữ xuống dòng bên trong; ô trống thì không có mô tả', async () => {
    const { send } = setup();
    const res = await send('POST', PATH, { name: 'Backend', description: '  API, database.\nKhông gồm deploy.  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: expect.any(String) as string,
      name: 'Backend',
      active: true,
      clickUpCode: null,
      description: 'API, database.\nKhông gồm deploy.',
    });
    for (const [name, description] of [['Internal', '   '], ['Meeting', '']] as const) {
      expect(await (await send('POST', PATH, { name, description })).json()).toMatchObject({ name, description: null });
    }
  });

  test('sửa chỉ mô tả là thay đổi hợp lệ: đổi, rồi xóa bằng chuỗi rỗng; tên, mã và trạng thái giữ nguyên', async () => {
    const { send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', clickUpCode: 'BE' })).json()) as LogworkCategoryDto;
    await send('PUT', `${PATH}/${a.id}`, { active: false });
    const inactive = { ...a, active: false };
    const changed = await send('PUT', `${PATH}/${a.id}`, { description: ' Server ' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...inactive, description: 'Server' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: 'API' })).json()).toEqual({ ...inactive, description: 'API' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { clickUpCode: 'B' })).json()).toEqual({ ...inactive, clickUpCode: 'B', description: 'API' });
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: '' })).json()).toEqual({ ...inactive, clickUpCode: 'B', description: null });
  });

  test('mô tả quá 500 ký tự hoặc sai kiểu: 400, không đổi gì', async () => {
    const { h, send } = setup();
    const a = (await (await send('POST', PATH, { name: 'Backend', description: 'x'.repeat(500) })).json()) as LogworkCategoryDto;
    expect(a.description).toBe('x'.repeat(500));
    const before = await h.repos.logworkCategories.list();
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
    expect(await h.repos.logworkCategories.list()).toEqual(before);
  });

  test('CEO sửa mô tả như Admin', async () => {
    const { send, add } = setup();
    const a = await add('Backend');
    expect(await (await send('PUT', `${PATH}/${a.id}`, { description: 'Server' }, CEO)).json()).toEqual({ ...a, description: 'Server' });
  });
});
