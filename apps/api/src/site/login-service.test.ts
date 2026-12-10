import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { employee } from '../data/testing/repo-contract.js';
import { createPgRepos } from '../data/postgres/index.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { createLoginService } from './login-service.js';

const T0 = new Date('2026-12-07T01:00:00Z');
const BASE = 'https://hr.example.com';
const OWNER = 'owner@tenomad.com';
const MIN = 60_000;

async function setup() {
  const clock = new FakeClock(T0);
  const s = await createPgRepos({ db: await openTestDatabase(), exportsDir: mkdtempSync(join(tmpdir(), 'hr-portal-login-')), baseUrl: BASE, clock });
  await s.writer.upsertEmployee(employee);
  await s.writer.upsertEmployee({ ...employee, personnelId: 'TNM002', email: 'off@tenomad.com', active: false });
  const kick = vi.fn();
  const login = createLoginService({
    kick,
    store: s.loginStore,
    outbox: s.outbox,
    employees: s.repos.employees,
    clock,
    baseUrl: BASE,
    ownerEmail: OWNER,
  });
  const pending = () => s.outbox.listPending(1000, clock.now());
  /** URL trong thẻ của dòng LOGIN_LINK. */
  const urlOf = (card: unknown) => {
    const m = /https:\/\/hr\.example\.com\/auth\/verify\?[^"]+/.exec(JSON.stringify(card));
    if (!m) throw new Error('Thẻ không có link đăng nhập');
    return new URL(m[0]);
  };
  /** Token của link đang chờ gửi cho `email` (link mới hủy link cũ nên chỉ có một). */
  const lastToken = async (email = 'a@tenomad.com') => {
    const row = (await pending()).find((r) => r.recipient === email)!;
    return urlOf(row.card).searchParams.get('token')!;
  };
  const addStaff = async (n: number) => {
    for (let i = 1; i <= n; i++) {
      await s.writer.upsertEmployee({ ...employee, personnelId: `S${i}`, email: `s${i}@tenomad.com` });
    }
  };
  return { clock, s, login, kick, pending, urlOf, lastToken, addStaff };
}

describe('LoginService.requestLink', () => {
  test('(a) nhân viên Active: đúng một LOGIN_LINK, recipient chuẩn hóa, card có URL có token', async () => {
    const { login, pending, urlOf } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'LOGIN_LINK', recipient: 'a@tenomad.com' });
    expect(rows[0]!.key).toMatch(/^LOGIN-/);
    const url = urlOf(rows[0]!.card);
    expect(url.pathname).toBe('/auth/verify');
    expect(url.searchParams.get('token')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.has('returnTo')).toBe(false);
  });

  test('(b) DB không chứa token thô', async () => {
    const { login, s, lastToken } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const token = await lastToken();
    const { rows } = await s.db.query('SELECT * FROM login_tokens');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toBe(token);
    for (const v of Object.values(rows[0]!)) expect(String(v)).not.toContain(token);
  });

  test('(c) email lạ, nhân viên không Active: không có thông báo, vẫn resolve', async () => {
    const { login, pending } = await setup();
    await expect(login.requestLink({ email: 'la@x.com', ip: '1.1.1.1' })).resolves.toBeUndefined();
    await expect(login.requestLink({ email: 'off@tenomad.com', ip: '1.1.1.1' })).resolves.toBeUndefined();
    expect(await pending()).toEqual([]);
  });

  test('(n) gọi kick đúng một lần sau mỗi link được ghi; email lạ, không Active, bị chặn thì không gọi', async () => {
    const { login, kick } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    expect(kick).toHaveBeenCalledTimes(1);
    await login.requestLink({ email: 'la@x.com', ip: '1.1.1.1' });
    await login.requestLink({ email: 'off@tenomad.com', ip: '1.1.1.1' });
    expect(kick).toHaveBeenCalledTimes(1);
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    expect(kick).toHaveBeenCalledTimes(3);
  });

  test('(d) owner không có trong employees vẫn nhận link', async () => {
    const { login, pending } = await setup();
    await login.requestLink({ email: 'Owner@Tenomad.com', ip: '1.1.1.1' });
    expect((await pending()).map((r) => r.recipient)).toEqual([OWNER]);
  });

  test('(e) email có khoảng trắng và chữ hoa vẫn khớp', async () => {
    const { login, pending } = await setup();
    await login.requestLink({ email: '  A@Tenomad.com ', ip: '1.1.1.1' });
    expect((await pending()).map((r) => r.recipient)).toEqual(['a@tenomad.com']);
  });

  test('(f) yêu cầu thứ 4 trong 15 phút bị chặn; sau 15 phút 1 ms lại được', async () => {
    const { login, s, clock } = await setup();
    const count = async () =>
      (await s.db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM notifications WHERE kind = 'LOGIN_LINK'")).rows[0]!.n;
    for (let i = 0; i < 4; i++) {
      await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
      clock.advance(1_000);
    }
    expect(await count()).toBe(3);
    clock.set(new Date(T0.getTime() + 15 * MIN + 1));
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    expect(await count()).toBe(4);
  });

  test('(g) văn phòng chung IP: 30 nhân viên cùng IP đều nhận', async () => {
    const { login, pending, addStaff, clock } = await setup();
    await addStaff(30);
    for (let i = 1; i <= 30; i++) {
      await login.requestLink({ email: `s${i}@tenomad.com`, ip: '10.0.0.1' });
      clock.advance(1_000);
    }
    expect(await pending()).toHaveLength(30);
  });

  test('(g) 200 email lạ từ một IP chặn IP đó, IP khác vẫn được', async () => {
    const { login, pending } = await setup();
    for (let i = 0; i < 200; i++) await login.requestLink({ email: `x${i}@la.com`, ip: '10.0.0.1' });
    await login.requestLink({ email: 'a@tenomad.com', ip: '10.0.0.1' });
    expect(await pending()).toEqual([]);
    await login.requestLink({ email: 'a@tenomad.com', ip: '10.0.0.2' });
    expect(await pending()).toHaveLength(1);
  });

  test('(k) returnTo //evil.com thành /; returnTo hợp lệ được giữ', async () => {
    const { login, pending, urlOf } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1', returnTo: '//evil.com' });
    expect(urlOf((await pending())[0]!.card).searchParams.has('returnTo')).toBe(false);
    await login.requestLink({ email: 'owner@tenomad.com', ip: '1.1.1.1', returnTo: '/duyet/REQ-1' });
    const owner = (await pending()).find((r) => r.recipient === OWNER)!;
    expect(urlOf(owner.card).searchParams.get('returnTo')).toBe('/duyet/REQ-1');
  });

  test('(l) yêu cầu lần hai khi lần một còn Chờ gửi: dòng cũ thành Lỗi', async () => {
    const { login, pending, s } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const [first] = await pending();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.key).not.toBe(first!.key);
    expect((await s.db.query('SELECT status, error FROM notifications WHERE key = $1', [first!.key])).rows[0]).toEqual({
      status: 'FAILED',
      error: 'Đã thay bằng link mới',
    });
  });

  test('(m) lượt và token cũ hơn 1 ngày bị xóa sau một requestLink hợp lệ', async () => {
    const { login, s, clock } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    await login.requestLink({ email: 'la@x.com', ip: '1.1.1.1' });
    clock.advance(24 * 60 * MIN + 1);
    await login.requestLink({ email: 'owner@tenomad.com', ip: '1.1.1.1' });
    const tokens = (await s.db.query<{ email: string }>('SELECT email FROM login_tokens')).rows;
    const attempts = (await s.db.query<{ key: string }>('SELECT key FROM login_attempts')).rows;
    expect(tokens.map((t) => t.email)).toEqual([OWNER]);
    expect(attempts.map((a) => a.key)).toEqual([OWNER]);
  });
});

describe('LoginService.consume', () => {
  test('(h) yêu cầu mới vô hiệu token trước', async () => {
    const { login, lastToken } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const t1 = await lastToken();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const t2 = await lastToken();
    expect(await login.consume(t1)).toBeNull();
    expect(await login.consume(t2)).toBe('a@tenomad.com');
  });

  test('(i) lần hai null; quá 10 phút null; rác và rỗng null', async () => {
    const { login, lastToken, clock } = await setup();
    await login.requestLink({ email: 'a@tenomad.com', ip: '1.1.1.1' });
    const t1 = await lastToken();
    expect(await login.consume(t1)).toBe('a@tenomad.com');
    expect(await login.consume(t1)).toBeNull();

    await login.requestLink({ email: 'owner@tenomad.com', ip: '1.1.1.1' });
    const t2 = await lastToken(OWNER);
    clock.advance(10 * MIN + 1);
    expect(await login.consume(t2)).toBeNull();
    expect(await login.consume('rác')).toBeNull();
    expect(await login.consume('')).toBeNull();
  });
});

describe('LoginService.issueLink', () => {
  test('(j) Active trả URL dùng được; email lạ null; không tạo thông báo, không tăng bộ đếm', async () => {
    const { login, pending, s } = await setup();
    const url = await login.issueLink(' A@tenomad.com', '/duyet/REQ-1');
    expect(url).not.toBeNull();
    const u = new URL(url!);
    expect(u.searchParams.get('returnTo')).toBe('/duyet/REQ-1');
    expect(await login.issueLink('la@x.com')).toBeNull();
    expect(await pending()).toEqual([]);
    expect((await s.db.query('SELECT COUNT(*)::int AS n FROM login_attempts')).rows).toEqual([{ n: 0 }]);
    expect(await login.consume(u.searchParams.get('token')!)).toBe('a@tenomad.com');
  });
});
