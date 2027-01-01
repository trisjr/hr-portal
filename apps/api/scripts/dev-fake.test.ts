import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { ActionResultDto, HolidayDto, LateReminderMonthDto, LateReminderPreviewDto, LogworkMonthDto, MeDto, SwapWorkdayDto, TodayDto, UnitDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { vn } from '../src/bot/testing/fixtures.js';
import { createHarness } from '../src/jobs/testing/harness.js';
import { recordIdOf } from '../src/shared/model/attendance.js';
import { parseLocalDate } from '../src/shared/time.js';
import { createServer } from '../src/server.js';
import { stubLogin } from '../src/site/testing.js';
import { assertDevelopment, createDevFakeApp, DEV_ROLES } from './dev-fake-app.js';

const exec = promisify(execFile);
const API_DIR = fileURLToPath(new URL('..', import.meta.url));
const DEV_ENV = { APP_ENV: 'development' };
const ORIGIN = 'http://localhost:5173';

const sessionOf = (res: Response) => res.headers.get('Set-Cookie')?.split(';')[0] ?? '';

describe('guard APP_ENV', () => {
  test.each([undefined, '', 'production', 'staging'])('APP_ENV=%s: từ chối', (appEnv) => {
    expect(() => assertDevelopment({ APP_ENV: appEnv })).toThrow(/APP_ENV=development/);
    expect(() => createDevFakeApp({ APP_ENV: appEnv })).toThrow(/APP_ENV=development/);
  });

  test('APP_ENV=development: cho chạy', () => {
    expect(() => assertDevelopment(DEV_ENV)).not.toThrow();
  });

  test('NODE_ENV=production: từ chối kể cả khi APP_ENV=development', () => {
    expect(() => assertDevelopment({ APP_ENV: 'development', NODE_ENV: 'production' })).toThrow(/NODE_ENV=production/);
    expect(() => createDevFakeApp({ APP_ENV: 'development', NODE_ENV: 'production' })).toThrow(/NODE_ENV=production/);
    expect(() => assertDevelopment({ APP_ENV: 'development', NODE_ENV: 'test' })).not.toThrow();
  });

  test.each([{ APP_ENV: 'production' }, {}])(
    'chạy thẳng script với %j: thoát mã 1, báo rõ lý do',
    async (env) => {
      const run = exec(process.execPath, ['--import', 'tsx', 'scripts/dev-fake.ts'], {
        cwd: API_DIR,
        env: { PATH: process.env.PATH, ...env },
        timeout: 20_000,
      });
      await expect(run).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('APP_ENV=development') as unknown });
    },
    30_000,
  );

  // Đi qua đúng npm script (`pnpm dev` ở gốc chạy script này): script không được ghi đè APP_ENV có sẵn.
  test.each([
    [{ APP_ENV: 'production' }, 'APP_ENV=production'],
    [{ APP_ENV: 'production', NODE_ENV: 'production' }, 'APP_ENV=production'],
    [{ APP_ENV: 'development', NODE_ENV: 'production' }, 'NODE_ENV=production'],
    // Rỗng là đã đặt (sai), không phải chưa đặt: script không được đổi nó thành development.
    [{ APP_ENV: '' }, 'Hiện APP_ENV=. '],
  ])(
    'pnpm run dev:fake với %j: thoát lỗi, không mở cổng',
    async (env, reason) => {
      const run = exec('pnpm', ['run', 'dev:fake'], { cwd: API_DIR, env: { ...process.env, PORT: '0', ...env }, timeout: 25_000 });
      await expect(run).rejects.toMatchObject({
        code: 1,
        stdout: expect.not.stringContaining('nghe ở') as unknown,
        stderr: expect.stringContaining(reason) as unknown,
      });
    },
    30_000,
  );
});

describe('/dev-login', () => {
  const login = (as?: string) => {
    const { app } = createDevFakeApp(DEV_ENV);
    return { app, res: app.request(as === undefined ? '/dev-login' : `/dev-login?as=${as}`) };
  };

  test('đặt cookie phiên như production (HttpOnly, SameSite=Lax) và chuyển về /', async () => {
    const res = await login('admin').res;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/');
    const cookie = res.headers.get('Set-Cookie') ?? '';
    expect(cookie).toMatch(/^hr_session=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=604800');
    // baseUrl dev là http nên không đặt Secure; production (https) có Secure qua cookieOptions.
    expect(cookie).not.toContain('Secure');
  });

  test('theme=light|dark chuyển tiếp sang SPA, giá trị khác thì bỏ', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const location = async (q: string) => (await app.request(`/dev-login?as=member&${q}`)).headers.get('Location');
    expect(await location('theme=dark')).toBe('/?theme=dark');
    expect(await location('theme=light')).toBe('/?theme=light');
    expect(await location('theme=evil')).toBe('/');
  });

  test.each([
    ['member', 'TNM001', 'Member', false],
    ['head', 'TNM010', 'Head', false],
    ['admin', 'TNM020', 'Admin', false],
    ['ceo', 'TNM030', 'CEO', false],
    ['owner', null, null, true],
    ['unknown', null, null, false],
  ] as const)('as=%s chọn đúng vai', async (as, personnelId, role, isOwner) => {
    const { app, res } = login(as);
    const cookie = sessionOf(await res);
    const me = await app.request('/api/me', { headers: { Cookie: cookie } });
    expect(me.status).toBe(200);
    const dto = (await me.json()) as MeDto;
    expect(dto.isOwner).toBe(isOwner);
    expect(dto.employee?.personnelId ?? null).toBe(personnelId);
    expect(dto.employee?.role ?? null).toBe(role);
  });

  test('thiếu as thì là Member, không phân biệt hoa thường', async () => {
    for (const as of [undefined, 'MEMBER']) {
      const { app, res } = login(as);
      const me = await app.request('/api/me', { headers: { Cookie: sessionOf(await res) } });
      expect(((await me.json()) as MeDto).employee?.role).toBe('Member');
    }
    expect(DEV_ROLES).toContain('unknown');
  });

  test('vai lạ: 400, không đặt cookie', async () => {
    const res = await login('hacker').res;
    expect(res.status).toBe(400);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(await res.text()).toContain('member, head, admin, ceo, owner, unknown');
  });

  test('POST /api/actions với Origin của Vite (http://localhost:5173) qua được kiểm Origin', async () => {
    const { app, deps, baseUrl } = createDevFakeApp(DEV_ENV);
    expect(baseUrl).toBe(ORIGIN);
    const cookie = sessionOf(await app.request('/dev-login?as=member'));
    const day = '2026-12-07';
    const post = (origin: string) =>
      app.request('/api/actions', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ verb: 'punch', personnelId: 'TNM001', workDate: day, card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' }),
      });
    expect((await post('https://evil.example.com')).status).toBe(403);
    const ok = await post(ORIGIN);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as ActionResultDto).kind).toBe('view');
    expect((await deps.attendance.get(recordIdOf(parseLocalDate(day), 'TNM001')))?.inMorning).toEqual(vn(day, '08:05'));
  });

  test('trang Units có sẵn các Unit người giả đang thuộc', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const cookie = sessionOf(await app.request('/dev-login?as=admin'));
    const res = await app.request('/api/units', { headers: { Cookie: cookie } });
    expect(((await res.json()) as UnitDto[]).map((u) => u.name)).toEqual(['Ocean', 'Pixel']);
  });

  test('trang Ngày lễ có sẵn một chuỗi nhiều ngày và một ngày lẻ trong năm hiện tại', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const cookie = sessionOf(await app.request('/dev-login?as=admin'));
    const res = await app.request('/api/holidays?year=2026', { headers: { Cookie: cookie } });
    expect((await res.json()) as HolidayDto[]).toEqual([
      { date: '2026-09-01', name: 'Quốc khánh', editable: false },
      { date: '2026-09-02', name: 'Quốc khánh', editable: false },
      { date: '2026-12-31', name: 'Tất niên', editable: true },
    ]);
  });

  test('mục Ngày làm thay có sẵn một Thứ 7 đã khóa và một Thứ 7 còn sửa được', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const cookie = sessionOf(await app.request('/dev-login?as=admin'));
    const res = await app.request('/api/swap-workdays?year=2026', { headers: { Cookie: cookie } });
    expect((await res.json()) as SwapWorkdayDto[]).toEqual([
      { date: '2026-10-10', name: 'Làm bù Quốc khánh', editable: false },
      { date: '2026-12-19', name: 'Làm bù Tết Dương lịch', editable: true },
    ]);
  });

  test('trang Logwork của Member có sẵn một dòng có Chi tiết nhiều dòng (#291)', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const cookie = sessionOf(await app.request('/dev-login?as=member'));
    const page = (await (await app.request('/api/logwork/2026-12', { headers: { Cookie: cookie } })).json()) as LogworkMonthDto;
    const details = page.days.flatMap((d) => d.entries).map((e) => e.detail).filter((x) => x !== null);
    expect(details).toHaveLength(1);
    expect(details[0]!.split('\n').length).toBeGreaterThan(2);
  });

  test('trang Logwork của Member có sẵn một bản nháp có Chi tiết nhiều dòng (#292)', async () => {
    const { app } = createDevFakeApp(DEV_ENV);
    const cookie = sessionOf(await app.request('/dev-login?as=member'));
    const page = (await (await app.request('/api/logwork/2026-12', { headers: { Cookie: cookie } })).json()) as LogworkMonthDto;
    const details = page.drafts.map((d) => d.detail).filter((x) => x !== null);
    expect(details).toHaveLength(1);
    expect(details[0]!.split('\n').length).toBeGreaterThan(2);
  });

  test('trang Late reminders có sẵn người đi muộn: ân hạn đã duyệt và đang chờ, có và không có CC (#335)', async () => {
    const { app, deps, ready } = createDevFakeApp(DEV_ENV);
    await ready;
    const cookie = sessionOf(await app.request('/dev-login?as=admin'));
    const res = await app.request('/api/admin/late-reminders/2026-12', { headers: { Cookie: cookie } });
    const { people } = (await res.json()) as LateReminderMonthDto;
    expect(people.map((p) => [p.personnelId, p.cc.length > 0, p.graceWaiting, p.lines.map((l) => l.lateMinutes)])).toEqual([
      ['TNM001', true, false, [5, 10, 22]],
      ['TNM002', false, true, [18]],
      ['TNM003', true, false, [47]],
      ['TNM010', false, false, [33]],
    ]);
    expect(people[0]!.lines.map((l) => l.grace)).toEqual(['NONE', 'NONE', 'APPROVED']);
    // Bản ghi đã được tính công như khi bấm mốc thật, để các trang khác hiện đúng trạng thái ca.
    const record = await deps.attendance.get(recordIdOf(parseLocalDate('2026-12-04'), 'TNM003'));
    expect([record?.shift1Status, record?.shift2Status]).toEqual(['ON_TIME', 'Ro']);
  });

  test('SITE_BASE_URL đặt sẵn thì dùng; DEV_CLOCK_START đặt giờ', () => {
    const { baseUrl, deps } = createDevFakeApp({ ...DEV_ENV, SITE_BASE_URL: 'http://localhost:4000/', DEV_CLOCK_START: '2026-12-07T13:40:00+07:00' });
    expect(baseUrl).toBe('http://localhost:4000');
    expect(deps.clock.now()).toEqual(vn('2026-12-07', '13:40'));
    expect(() => createDevFakeApp({ ...DEV_ENV, DEV_CLOCK_START: 'không phải ngày' })).toThrow(/DEV_CLOCK_START/);
  });
});

describe('trạng thái công thật', () => {
  const post = (app: ReturnType<typeof createDevFakeApp>['app'], cookie: string, path: string, body: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });

  test('check-in muộn 20 phút qua /api/actions: trang Today hiện muộn 20 phút và hỏi lý do ân hạn', async () => {
    const { app } = createDevFakeApp({ ...DEV_ENV, DEV_CLOCK_START: '2026-12-07T08:20:00+07:00' });
    const cookie = sessionOf(await app.request('/dev-login?as=member'));
    const punch = await post(app, cookie, '/api/actions', {
      verb: 'punch',
      personnelId: 'TNM001',
      workDate: '2026-12-07',
      card: 'CHECK_IN',
      shift: 'MORNING',
      choice: 'confirm',
    });
    expect(punch.status).toBe(200);

    const today = (await (await app.request('/api/today', { headers: { Cookie: cookie } })).json()) as TodayDto;
    const morningIn = today.punches.map((p) => p.view).find((v) => v.kind === 'checkIn' && v.view.shift === 'MORNING');
    expect(morningIn).toMatchObject({ view: { state: { kind: 'done', late: { kind: 'askReason', lateMinutes: 20 } } } });
  });

  test('thêm Ngày lễ qua /api/holidays: công của ngày đã chấm được tính lại thành L như production', async () => {
    const { app, deps } = createDevFakeApp(DEV_ENV);
    const member = sessionOf(await app.request('/dev-login?as=member'));
    const day = '2026-12-07';
    const punch = await post(app, member, '/api/actions', {
      verb: 'punch',
      personnelId: 'TNM001',
      workDate: day,
      card: 'CHECK_IN',
      shift: 'MORNING',
      choice: 'confirm',
    });
    expect(punch.status).toBe(200);
    const codeOf = async () => (await deps.attendance.get(recordIdOf(parseLocalDate(day), 'TNM001')))?.dailyCode ?? null;
    expect(await codeOf()).not.toBe('L');

    const admin = sessionOf(await app.request('/dev-login?as=admin'));
    const added = await post(app, admin, '/api/holidays', { name: 'Nghỉ công ty', from: day, to: day });
    expect(added.status).toBe(200);

    expect(await codeOf()).toBe('L');
  });
});

describe('/dev-timesheet', () => {
  test('chạy sync Bảng giờ của ngày đang giả vào List giả và trả các dòng List đang giữ', async () => {
    const { app, ready } = createDevFakeApp(DEV_ENV);
    await ready;
    const rowsOf = async () => {
      const res = await app.request('/dev-timesheet');
      expect(res.status).toBe(200);
      return (await res.json()) as { workDate: string; rows: { key: string; morningIn: string | null }[] };
    };

    const first = await rowsOf();
    expect(first.workDate).toBe('2026-12-07');
    expect(first.rows.find((r) => r.key === 'ATT-20261207-TNM001')).toMatchObject({ morningIn: null });
    expect(first.rows.some((r) => r.key === 'ATT-20261201-TNM001')).toBe(true);

    const cookie = sessionOf(await app.request('/dev-login?as=member'));
    const punch = await app.request('/api/actions', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ verb: 'punch', personnelId: 'TNM001', workDate: '2026-12-07', card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' }),
    });
    expect(punch.status).toBe(200);

    expect((await rowsOf()).rows.find((r) => r.key === 'ATT-20261207-TNM001')).toMatchObject({ morningIn: '08:05' });
  });
});

describe('/dev-mails', () => {
  test('mail HR đã bấm Send hiện đủ người nhận, CC, tiêu đề và nội dung trong iframe sandbox; chưa gửi thì trang trống', async () => {
    const { app, ready } = createDevFakeApp(DEV_ENV);
    await ready;
    const page = async () => (await app.request('/dev-mails')).text();
    expect(await page()).toContain('Chưa có mail nào');

    const headers = { Cookie: sessionOf(await app.request('/dev-login?as=admin')), Origin: ORIGIN };
    const path = '/api/admin/late-reminders/2026-12/TNM001';
    const preview = (await (await app.request(`${path}/preview`, { headers })).json()) as LateReminderPreviewDto;
    const body = JSON.stringify({ version: preview.version, lastSendId: null });
    expect((await app.request(`${path}/send`, { method: 'POST', headers, body })).status).toBe(200);

    const html = await page();
    expect(html).toContain(preview.to.email);
    expect(html).toContain(preview.cc[0]!.email);
    expect(html).toContain(preview.subject);
    expect(html.match(/<iframe sandbox="" /g)).toHaveLength(1);
    expect(html).toContain('&lt;!DOCTYPE html&gt;');
  });
});

describe('production không có /dev-login', () => {
  test('createServer thật: /dev-login là route SPA (chưa phiên thì 302 sang đăng nhập), không đặt cookie', async () => {
    const h = createHarness({ now: vn('2026-12-07', '09:00') });
    const app = createServer(h.siteDeps, stubLogin, { distDir: path.join(API_DIR, 'không-có-dist') });
    for (const as of ['admin', 'member']) {
      const res = await app.request(`/dev-login?as=${as}`);
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toMatch(/^\/dang-nhap\?returnTo=/);
      expect(res.headers.get('Set-Cookie')).toBeNull();
    }
  });

  test('không file nào trong src (ngoài test) nhắc tới dev-login hoặc dev-fake', async () => {
    const src = path.join(API_DIR, 'src');
    const files = (await readdir(src, { recursive: true })).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    expect(files.length).toBeGreaterThan(50);
    const offenders: string[] = [];
    for (const f of files) {
      if (/dev-login|dev-fake/.test(await readFile(path.join(src, f), 'utf8'))) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });
});
