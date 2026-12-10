import type { LogworkCategoryDto, TodayDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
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
  /** Hạng mục trên form logwork của màn Check-out chiều TNM001 trong trang Hôm nay. */
  const checkOutCategories = async () => {
    const today = (await (await send('GET', '/api/today', undefined, MEMBER)).json()) as TodayDto;
    const views = today.punches.map((p) => p.view);
    const checkOut = views.find((v) => v.kind === 'checkOut' && v.view.shift === 'AFTERNOON');
    return checkOut?.kind === 'checkOut' ? checkOut.view.logworkEditor?.categories : undefined;
  };
  return { h, send, add, checkOutCategories };
}

describe('Hạng mục logwork do Admin quản lý (#67)', () => {
  test('Admin thêm hạng mục: trả hạng mục đang dùng, hiện trên form Check-out chiều', async () => {
    const { send, add, checkOutCategories } = setup();
    const res = await send('POST', PATH, { name: '  HR Portal  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: expect.any(String) as string, name: 'HR Portal', active: true });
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

