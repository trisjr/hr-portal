import type { AttendanceDetailDto, AttendanceTableDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { vnAt } from '../jobs/testing/day.js';
import { createHarness } from '../jobs/testing/harness.js';
import { unitOf } from '../reports/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const HEAD = 'tnm010@tenomad.test';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
/** Thiết bị rút gọn của mốc bấm từ `IPHONE` trên bảng Attendance detail. */
const IPHONE_SUMMARY = { kind: 'phone', label: 'iPhone · Safari' };

/** `env` của request giả như @hono/node-server: địa chỉ socket của kết nối tới. */
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

function setup(at = '08:05', opts: { trustPrivateProxy?: boolean; employees?: typeof FIXTURE_EMPLOYEES } = {}) {
  const h = createHarness({ now: vn(DAY, at), employees: opts.employees ?? FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
  const deps = h.siteDeps;
  if (opts.trustPrivateProxy) deps.config = { ...deps.config, site: { ...deps.config.site, trustPrivateProxy: true } };
  const app = createApi(deps);
  /** Tự bấm như trình duyệt: từ `remote` (`null`: không có thông tin kết nối), kèm `User-Agent` (`null`: không có header). */
  const punch = async (
    card: 'CHECK_IN' | 'CHECK_OUT',
    shift: 'MORNING' | 'AFTERNOON',
    {
      upn = MEMBER,
      personnelId = 'TNM001',
      remote = '198.51.100.4',
      userAgent = IPHONE,
      headers = {},
    }: { upn?: string; personnelId?: string; remote?: string | null; userAgent?: string | null; headers?: Record<string, string> } = {},
  ) => {
    const res = await app.request(
      '/api/actions',
      {
        method: 'POST',
        headers: {
          Origin: TEST_ORIGIN,
          'Content-Type': 'application/json',
          Cookie: await sessionCookie(deps, upn),
          ...(userAgent === null ? {} : { 'User-Agent': userAgent }),
          ...headers,
        },
        body: JSON.stringify({ verb: 'punch', personnelId, workDate: DAY, card, shift, choice: 'confirm' }),
      },
      remote === null ? undefined : from(remote),
    );
    expect(res.status).toBe(200);
    return res;
  };
  const get = async (path: string, upn = ADMIN) => app.request(path, { headers: { Cookie: await sessionCookie(deps, upn) } });
  const detail = async (personnelId = 'TNM001', date = DAY, upn = ADMIN) => {
    const res = await get(`/api/attendance-detail/${date}/${personnelId}`, upn);
    expect(res.status).toBe(200);
    return (await res.json()) as AttendanceDetailDto;
  };
  const slot = async (name: string, personnelId = 'TNM001') => (await detail(personnelId)).slots.find((s) => s.slot === name)!;
  const proxy = async (slot: string, time: string) => {
    const res = await app.request('/api/actions', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(deps, ADMIN), 'User-Agent': WINDOWS },
      body: JSON.stringify({ verb: 'proxy', mode: 'one', personnelId: 'TNM001', slot, workDate: DAY, time, reason: 'quên bấm' }),
    }, from('192.0.2.50'));
    expect(JSON.stringify(await res.json())).toContain('Recorded');
  };
  /** Bản ghi như trước khi có Thiết bị bấm: có giờ mốc, không có nguồn từng mốc. */
  const seedLegacy = (personnelId: string, patch: Partial<AttendanceRecord>) => {
    const base = emptyRecord(h.people.find((p) => p.personnelId === personnelId)!, D);
    return h.repos.attendance.mutate(base.recordId, () => ({ ...base, sourceAudit: ['SELF'], ...patch }));
  };
  return { h, deps, app, punch, get, detail, slot, proxy, seedLegacy };
}

describe('Thiết bị bấm: ghi IP và User-Agent khi tự bấm', () => {
  test('tự bấm In và Out sáng: mỗi mốc giữ IP và User-Agent của lượt bấm ghi nó', async () => {
    const { h, punch, detail } = setup('08:05');
    await punch('CHECK_IN', 'MORNING', { remote: '198.51.100.4', userAgent: IPHONE });
    h.clock.set(vn(DAY, '12:02'));
    await punch('CHECK_OUT', 'MORNING', { remote: '203.0.113.7', userAgent: WINDOWS });

    expect(await detail()).toEqual({
      person: { personnelId: 'TNM001', fullName: 'Nguyễn Văn A' },
      date: DAY,
      slots: [
        { slot: 'inMorning', time: vn(DAY, '08:05').toISOString(), source: 'self', device: { ip: '198.51.100.4', userAgent: IPHONE, label: 'iPhone · Safari' }, note: null },
        { slot: 'outMorning', time: vn(DAY, '12:02').toISOString(), source: 'self', device: { ip: '203.0.113.7', userAgent: WINDOWS, label: 'Windows · Chrome' }, note: null },
        { slot: 'inAfternoon', time: null, source: null, device: null, note: null },
        { slot: 'outAfternoon', time: null, source: null, device: null, note: null },
      ],
    } satisfies AttendanceDetailDto);
  });

  test('bấm lại Check-out khi đã có Out: giữ thiết bị bấm của lượt đầu', async () => {
    const { h, punch, slot } = setup('08:05');
    await punch('CHECK_IN', 'MORNING');
    h.clock.set(vn(DAY, '12:02'));
    await punch('CHECK_OUT', 'MORNING', { remote: '203.0.113.7', userAgent: WINDOWS });
    h.clock.set(vn(DAY, '12:20'));
    await punch('CHECK_OUT', 'MORNING', { remote: '192.0.2.99', userAgent: IPHONE });
    expect(await slot('outMorning')).toEqual({
      slot: 'outMorning',
      time: vn(DAY, '12:02').toISOString(),
      source: 'self',
      device: { ip: '203.0.113.7', userAgent: WINDOWS, label: 'Windows · Chrome' },
      note: null,
    });
  });

  test('X-Forwarded-For chỉ được tin khi kết nối tới từ proxy tin cậy', async () => {
    const xff = { 'X-Forwarded-For': '1.2.3.4, 203.0.113.9' };
    const trusting = setup('08:05', { trustPrivateProxy: true });
    await trusting.punch('CHECK_IN', 'MORNING', { remote: '10.0.1.5', headers: xff });
    expect((await trusting.slot('inMorning')).device).toMatchObject({ ip: '203.0.113.9' });

    const strict = setup('08:05');
    await strict.punch('CHECK_IN', 'MORNING', { remote: '10.0.1.5', headers: xff });
    expect((await strict.slot('inMorning')).device).toMatchObject({ ip: '10.0.1.5' });

    const outside = setup('08:05', { trustPrivateProxy: true });
    await outside.punch('CHECK_IN', 'MORNING', { remote: '198.51.100.4', headers: xff });
    expect((await outside.slot('inMorning')).device).toMatchObject({ ip: '198.51.100.4' });
  });

  test('không có User-Agent và không biết IP: vẫn bấm được, lưu đúng như vậy', async () => {
    const { punch, slot } = setup('08:05');
    await punch('CHECK_IN', 'MORNING', { remote: null, userAgent: null });
    expect(await slot('inMorning')).toEqual({
      slot: 'inMorning',
      time: vn(DAY, '08:05').toISOString(),
      source: 'self',
      device: { ip: 'unknown', userAgent: null, label: 'Unknown device' },
      note: null,
    });
  });
});

describe('Thiết bị bấm: nhãn dễ đọc', () => {
  const UA = {
    ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidTeams: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 TeamsMobile-Android/1.0 Teams/1.0',
    winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    winTeams: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Teams/1.7.0 Chrome/126.0.0.0 Electron/31.0.0 Safari/537.36',
    macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
    linuxChrome: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };
  const CASES: [string, string][] = [
    [IPHONE, 'iPhone · Safari'],
    [UA.ipad, 'iPad · Safari'],
    [UA.androidChrome, 'Android · Chrome'],
    [UA.androidTeams, 'Android · Teams'],
    [WINDOWS, 'Windows · Chrome'],
    [UA.winEdge, 'Windows · Edge'],
    [UA.winFirefox, 'Windows · Firefox'],
    [UA.winTeams, 'Windows · Teams'],
    [UA.macSafari, 'macOS · Safari'],
    [UA.macChrome, 'macOS · Chrome'],
    [UA.linuxFirefox, 'Linux · Firefox'],
    [UA.linuxChrome, 'Linux · Chrome'],
    ['curl/8.4.0', 'Unknown device'],
    ['', 'Unknown device'],
  ];

  test.each(CASES)('User-Agent thật %s: nhãn %s', async (userAgent, label) => {
    const { punch, slot } = setup('08:05');
    await punch('CHECK_IN', 'MORNING', { userAgent: userAgent || null });
    const s = await slot('inMorning');
    expect(s.device).toMatchObject({ label, userAgent: userAgent || null });
  });
});

describe('Thiết bị bấm: chấm hộ và mốc cũ', () => {
  test('chấm hộ mốc trống: nguồn proxy, không có thiết bị bấm (kể cả của Admin)', async () => {
    const { h, proxy, slot } = setup('15:00');
    await proxy('inMorning', '08:00');
    expect(await slot('inMorning')).toEqual({ slot: 'inMorning', time: vn(DAY, '08:00').toISOString(), source: 'proxy', device: null, note: null });
    expect(JSON.stringify(await h.repos.logs.listInRange(D, D))).not.toContain('192.0.2.50');
  });

  test('chấm hộ đè mốc tự bấm: thiết bị bấm cũ mất, log điều chỉnh không giữ thiết bị', async () => {
    const { h, punch, proxy, slot } = setup('08:40');
    await punch('CHECK_IN', 'MORNING', { remote: '198.51.100.4', userAgent: IPHONE });
    h.clock.set(vn(DAY, '15:00'));
    await proxy('inMorning', '08:00');
    expect(await slot('inMorning')).toEqual({ slot: 'inMorning', time: vn(DAY, '08:00').toISOString(), source: 'proxy', device: null, note: null });
    const logs = JSON.stringify(await h.repos.logs.listInRange(D, D));
    expect(logs).toContain('InMorning');
    expect(logs).not.toContain('198.51.100.4');
    expect(logs).not.toContain('iPhone');
  });

  test('bản ghi trước khi có Thiết bị bấm: mốc có giờ ghi nguồn unknown', async () => {
    const { seedLegacy, detail } = setup('15:00');
    await seedLegacy('TNM001', { inMorning: vn(DAY, '08:01'), outMorning: vn(DAY, '12:00') });
    expect((await detail()).slots).toEqual([
      { slot: 'inMorning', time: vn(DAY, '08:01').toISOString(), source: 'unknown', device: null, note: null },
      { slot: 'outMorning', time: vn(DAY, '12:00').toISOString(), source: 'unknown', device: null, note: null },
      { slot: 'inAfternoon', time: null, source: null, device: null, note: null },
      { slot: 'outAfternoon', time: null, source: null, device: null, note: null },
    ]);
  });
});

describe('Ghi chú mốc trên Attendance detail (ADR 0009)', () => {
  /** Out sáng 10:00 tự bấm sớm kèm ghi chú, In chiều 13:45 kèm ghi chú (ghi thẳng vào bản ghi). */
  async function dayWithNotes(s: ReturnType<typeof setup>) {
    const { h, app, deps } = s;
    await s.punch('CHECK_IN', 'MORNING');
    h.clock.set(vn(DAY, '10:00'));
    const res = await app.request('/api/actions', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(deps, MEMBER) },
      body: JSON.stringify({ verb: 'punch', personnelId: 'TNM001', workDate: DAY, card: 'CHECK_OUT', shift: 'MORNING', choice: 'confirm', note: 'Đi khám bệnh' }),
    });
    expect(res.status).toBe(200);
    const id = recordIdOf(D, 'TNM001');
    await h.repos.attendance.mutate(id, (r) => ({
      ...r!,
      inAfternoon: vn(DAY, '13:45'),
      punchNotes: { ...r!.punchNotes, inAfternoon: 'Kẹt xe' },
    }));
  }

  test('mỗi ghi chú nằm trên mốc của nó, mốc không có ghi chú là null', async () => {
    const s = setup('08:05');
    await dayWithNotes(s);
    expect((await s.detail()).slots.map((x) => [x.slot, x.note])).toEqual([
      ['inMorning', null],
      ['outMorning', 'Đi khám bệnh'],
      ['inAfternoon', 'Kẹt xe'],
      ['outAfternoon', null],
    ]);
  });

  test('chấm hộ đè giờ Out sáng 10:00 thành 11:00: giữ ghi chú, mất thiết bị bấm', async () => {
    const s = setup('08:05');
    await dayWithNotes(s);
    s.h.clock.set(vn(DAY, '15:00'));
    await s.proxy('outMorning', '11:00');
    expect(await s.slot('outMorning')).toEqual({
      slot: 'outMorning',
      time: vn(DAY, '11:00').toISOString(),
      source: 'proxy',
      device: null,
      note: 'Đi khám bệnh',
    });
  });

  test('ghi chú theo quyền xem giờ mốc: Admin, CEO và Head cùng Unit thấy; Head Unit khác và Member nhận 403', async () => {
    const s = setup('08:05');
    await dayWithNotes(s);
    for (const upn of [ADMIN, CEO, HEAD]) {
      expect((await s.detail('TNM001', DAY, upn)).slots[1]!.note).toBe('Đi khám bệnh');
    }
    expect((await s.get(`/api/attendance-detail/${DAY}/TNM001`, 'tnm011@tenomad.test')).status).toBe(403);
    expect((await s.get(`/api/attendance-detail/${DAY}/TNM001`, MEMBER)).status).toBe(403);
  });
});

describe('Attendance detail: quyền xem', () => {
  test('CEO xem được như Admin', async () => {
    const { get, seedLegacy } = setup('15:00');
    await seedLegacy('TNM001', { inMorning: vn(DAY, '08:00') });
    expect((await get(`/api/attendance-detail?from=${DAY}&to=${DAY}`, CEO)).status).toBe(200);
    expect((await get(`/api/attendance-detail/${DAY}/TNM001`, CEO)).status).toBe(200);
  });

  test('Member nhận 403 ở cả hai endpoint', async () => {
    const { get, seedLegacy } = setup('15:00');
    await seedLegacy('TNM001', { inMorning: vn(DAY, '08:00') });
    expect((await get(`/api/attendance-detail?from=${DAY}&to=${DAY}`, MEMBER)).status).toBe(403);
    expect((await get(`/api/attendance-detail/${DAY}/TNM001`, MEMBER)).status).toBe(403);
  });

  test('người không tồn tại, người không có bản ghi ngày đó, ngày sai: 404', async () => {
    const { get, seedLegacy } = setup('15:00');
    await seedLegacy('TNM001', { inMorning: vn(DAY, '08:00') });
    expect((await get(`/api/attendance-detail/${DAY}/TNM999`)).status).toBe(404);
    expect((await get(`/api/attendance-detail/${DAY}/TNM002`)).status).toBe(404);
    expect((await get('/api/attendance-detail/2026-12-08/TNM001')).status).toBe(404);
    expect((await get('/api/attendance-detail/2026-13-01/TNM001')).status).toBe(404);
  });
});

describe('Thiết bị bấm: xóa sau 3 tháng (ADR 0007)', () => {
  /** Chạy job cuối ngày của `date` (23:59): job xóa thiết bị bấm chạy trong đó. */
  const runEndOfDay = async (h: ReturnType<typeof setup>['h'], date: string) => {
    h.clock.set(vnAt(date, '23:59:30'));
    await h.jobs.tick();
  };
  const withoutOrigins = (r: AttendanceRecord) => ({ ...r, punchOrigins: {} });

  test('quá 3 tháng: mốc tự bấm thành expired, giờ, nguồn và trạng thái ngày giữ nguyên; mốc chấm hộ vẫn không có thiết bị', async () => {
    const { h, punch, proxy, slot } = setup('08:05');
    await punch('CHECK_IN', 'MORNING');
    h.clock.set(vn(DAY, '15:00'));
    await proxy('outMorning', '12:00');
    await runEndOfDay(h, DAY);
    const id = recordIdOf(D, 'TNM001');
    const before = (await h.repos.attendance.get(id))!;
    expect(before.shift1Status).not.toBeNull();

    await runEndOfDay(h, '2027-03-08');

    expect(await slot('inMorning')).toEqual({ slot: 'inMorning', time: vn(DAY, '08:05').toISOString(), source: 'self', device: 'expired', note: null });
    expect(await slot('outMorning')).toEqual({ slot: 'outMorning', time: vn(DAY, '12:00').toISOString(), source: 'proxy', device: null, note: null });
    expect(withoutOrigins((await h.repos.attendance.get(id))!)).toEqual(withoutOrigins(before));
  });

  test('vừa đúng 3 tháng: còn giữ thiết bị bấm', async () => {
    const { h, punch, detail } = setup('08:05');
    await punch('CHECK_IN', 'MORNING');
    const inside = emptyRecord(h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate('2026-12-08'));
    await h.repos.attendance.mutate(inside.recordId, () => ({
      ...inside,
      inMorning: vn('2026-12-08', '08:01'),
      sourceAudit: ['SELF'],
      punchOrigins: { inMorning: { trigger: 'self', device: { ip: '198.51.100.4', userAgent: IPHONE } } },
    }));

    await runEndOfDay(h, '2027-03-08');

    expect((await detail('TNM001', DAY)).slots[0]!.device).toBe('expired');
    expect((await detail('TNM001', '2026-12-08')).slots[0]!.device).toMatchObject({ ip: '198.51.100.4', userAgent: IPHONE });
  });

  test('chạy lần hai (sau khi khởi động lại) không đổi gì', async () => {
    const { h, punch } = setup('08:05');
    await punch('CHECK_IN', 'MORNING');
    await runEndOfDay(h, '2027-03-08');
    const id = recordIdOf(D, 'TNM001');
    const once = await h.repos.attendance.get(id);
    h.restart();
    await h.jobs.tick();
    expect(await h.repos.attendance.get(id)).toEqual(once);
    expect(h.logger.lines.filter((l) => l.startsWith('ERROR'))).toEqual([]);
  });

  test('ngày không làm việc (Chủ nhật, việc cuối ngày Thứ 6 đã hết hạn) vẫn xóa: sau kỳ nghỉ dài không còn thiết bị quá hạn', async () => {
    const { h, detail } = setup('08:05');
    const friday = emptyRecord(h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate('2026-12-04'));
    await h.repos.attendance.mutate(friday.recordId, () => ({
      ...friday,
      inMorning: vn('2026-12-04', '08:01'),
      sourceAudit: ['SELF'],
      punchOrigins: { inMorning: { trigger: 'self', device: { ip: '198.51.100.4', userAgent: IPHONE } } },
    }));

    await runEndOfDay(h, '2027-03-07');

    expect((await detail('TNM001', '2026-12-04')).slots[0]!.device).toBe('expired');
  });

  test('không có gì để xóa: không lỗi', async () => {
    const { h } = setup('08:05');
    await runEndOfDay(h, '2027-03-08');
    expect(h.logger.lines.filter((l) => l.startsWith('ERROR'))).toEqual([]);
  });
});

describe('Attendance detail: Head xem theo Unit của bản ghi ngày đó', () => {
  const HEAD_PIXEL = 'tnm011@tenomad.test';
  const DAY_A = '2026-12-07';
  const DAY_B = '2026-12-08';

  /** Bản ghi của `personnelId` ngày `date` mang Unit `unit` (Unit lưu trên bản ghi, không phải Unit hiện tại của người). */
  function seedIn(h: ReturnType<typeof setup>['h'], personnelId: string, date: string, unit: string | null) {
    const base = emptyRecord(h.people.find((p) => p.personnelId === personnelId)!, parseLocalDate(date));
    return h.repos.attendance.mutate(base.recordId, () => ({
      ...base,
      unit: unit === null ? null : unitOf(unit),
      inMorning: vn(date, '08:00'),
      sourceAudit: ['SELF'],
    }));
  }

  /** Mã nhân viên có dòng trong bảng ngày `date` của người xem `upn`. */
  const ids = async (get: ReturnType<typeof setup>['get'], date: string, upn: string) =>
    ((await (await get(`/api/attendance-detail?from=${date}&to=${date}`, upn)).json()) as AttendanceTableDto).rows.map((r) => r.personnelId);

  test('Head thấy người của Unit mình trong ngày và nhận 403 với người của Unit khác', async () => {
    const { h, get } = setup('15:00');
    await seedIn(h, 'TNM001', DAY_A, 'Ocean');
    await seedIn(h, 'TNM003', DAY_A, 'Pixel');

    expect(await ids(get, DAY_A, HEAD)).toEqual(['TNM001', 'TNM010']);
    expect((await get(`/api/attendance-detail/${DAY_A}/TNM001`, HEAD)).status).toBe(200);
    expect((await get(`/api/attendance-detail/${DAY_A}/TNM003`, HEAD)).status).toBe(403);
  });

  test('người chuyển Unit A sang B: Head A thấy ngày ở A và 403 ngày ở B; Head B ngược lại', async () => {
    const { h, get } = setup('15:00');
    // TNM001 ở Ocean ngày 07/12, chuyển sang Pixel từ 08/12 (Unit hiện tại trong hồ sơ vẫn là Ocean: không được dùng).
    await seedIn(h, 'TNM001', DAY_A, 'Ocean');
    await seedIn(h, 'TNM001', DAY_B, 'Pixel');

    expect((await get(`/api/attendance-detail/${DAY_A}/TNM001`, HEAD)).status).toBe(200);
    expect((await get(`/api/attendance-detail/${DAY_B}/TNM001`, HEAD)).status).toBe(403);
    expect(await ids(get, DAY_A, HEAD)).toContain('TNM001');
    expect(await ids(get, DAY_B, HEAD)).not.toContain('TNM001');

    expect((await get(`/api/attendance-detail/${DAY_A}/TNM001`, HEAD_PIXEL)).status).toBe(403);
    expect((await get(`/api/attendance-detail/${DAY_B}/TNM001`, HEAD_PIXEL)).status).toBe(200);
    expect(await ids(get, DAY_A, HEAD_PIXEL)).not.toContain('TNM001');
    expect(await ids(get, DAY_B, HEAD_PIXEL)).toContain('TNM001');
  });

  test('Head không có Unit thấy bảng rỗng và 403 với bản ghi không Unit; ngày không có ai trong phạm vi cũng rỗng', async () => {
    const { get: getHead } = setup('15:00');
    // Chủ nhật: không ai phải chấm công, không có bản ghi.
    expect(await ids(getHead, '2026-12-20', HEAD)).toEqual([]);

    const noUnitHead = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM010' ? { ...e, unit: null } : e));
    const { h, get } = setup('15:00', { employees: noUnitHead });
    await seedIn(h, 'TNM003', DAY_A, 'Pixel');
    await seedIn(h, 'TNM002', DAY_A, null);

    const res = await get(`/api/attendance-detail?from=${DAY_A}&to=${DAY_A}`, HEAD);
    expect(res.status).toBe(200);
    expect(((await res.json()) as AttendanceTableDto).rows).toEqual([]);
    expect((await get(`/api/attendance-detail/${DAY_A}/TNM002`, HEAD)).status).toBe(403);
  });
});

describe('Attendance detail: bảng mọi người trong phạm vi (GET /api/attendance-detail?from=&to=)', () => {
  const table = async (s: ReturnType<typeof setup>, from: string, to = from, upn = ADMIN) => {
    const res = await s.get(`/api/attendance-detail?from=${from}&to=${to}`, upn);
    expect(res.status).toBe(200);
    return (await res.json()) as AttendanceTableDto;
  };
  const EMPTY_PUNCH = { time: null, proxyPunch: false, hasPunchNote: false, device: null };

  test('Admin thấy mọi người phải chấm công, sắp theo mã; người chưa có bản ghi lúc 08:05 có dòng trống', async () => {
    const s = setup('08:05');
    await s.punch('CHECK_IN', 'MORNING');
    const o = await table(s, DAY);

    expect(o.days).toEqual([{ date: DAY, holiday: false }]);
    expect(o.shifts).toEqual({ morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } });
    // CEO (TNM030) không phải chấm công; TNM002 không thuộc Unit nào vẫn có dòng.
    expect(o.rows.map((r) => r.personnelId)).toEqual(['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']);
    const [a, b] = o.rows;
    expect(a).toMatchObject({ personnelId: 'TNM001', fullName: 'Nguyễn Văn A', shortName: null, unit: 'Ocean' });
    expect(a!.days[0]).toMatchObject({ date: DAY, outOfScope: false });
    expect(a!.days[0]!.outOfScope === false && a!.days[0]!.punches.inMorning).toEqual({ time: vn(DAY, '08:05').toISOString(), proxyPunch: false, hasPunchNote: false, device: IPHONE_SUMMARY });
    expect(b).toEqual({
      personnelId: 'TNM002',
      unit: null,
      fullName: 'Trần Thị B',
      shortName: null,
      days: [
        {
          date: DAY,
          outOfScope: false,
          employed: true,
          punches: { inMorning: EMPTY_PUNCH, outMorning: EMPTY_PUNCH, inAfternoon: EMPTY_PUNCH, outAfternoon: EMPTY_PUNCH },
          shiftStatus: { MORNING: null, AFTERNOON: null },
        },
      ],
    });
  });

  test('người đã nghỉ trước ngày đó, hoặc bắt đầu sau ngày đó: không có dòng', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) =>
      e.personnelId === 'TNM001' ? { ...e, active: false, endDate: parseLocalDate('2026-12-04') }
      : e.personnelId === 'TNM003' ? { ...e, startDate: parseLocalDate('2026-12-08') }
      : e,
    );
    const s = setup('15:00', { employees });
    const ids = (await table(s, DAY)).rows.map((r) => r.personnelId);
    expect(ids).not.toContain('TNM001');
    expect(ids).not.toContain('TNM003');
    expect(ids).toContain('TNM002');
  });

  test('cuối tuần chỉ có người đã có bản ghi; Ngày lễ được đánh dấu trên ngày', async () => {
    const s = setup('15:00');
    const sat = '2026-12-12';
    const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM003')!, parseLocalDate(sat));
    await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, inMorning: vn(sat, '09:00') }));
    expect((await table(s, sat)).rows.map((x) => x.personnelId)).toEqual(['TNM003']);

    await s.h.repos.holidays.addDates([parseLocalDate('2026-12-08')], 'Nghỉ bù');
    await s.h.cache.refresh();
    const o = await table(s, '2026-12-08');
    expect(o.days).toEqual([{ date: '2026-12-08', holiday: true }]);
    expect(o.rows).toEqual([]);
    expect((await table(s, DAY, '2026-12-08')).days).toEqual([
      { date: DAY, holiday: false },
      { date: '2026-12-08', holiday: true },
    ]);
  });

  test('ngày cuối tuần theo lịch được đánh dấu weekend, kể cả khi trùng Ngày lễ; ngày thường không có cờ', async () => {
    const s = setup('15:00');
    await s.h.repos.holidays.addDates([parseLocalDate('2026-12-13')], 'Lễ thử');
    await s.h.cache.refresh();
    expect((await table(s, '2026-12-11', '2026-12-13')).days).toEqual([
      { date: '2026-12-11', holiday: false },
      { date: '2026-12-12', holiday: false, weekend: true },
      { date: '2026-12-13', holiday: true, weekend: true },
    ]);
  });

  test('tuần có Ngày làm thay Thứ 7: Thứ 7 không có cờ weekend và có dòng của mọi người phải chấm công; CN vẫn weekend', async () => {
    const s = setup('15:00');
    await s.h.repos.swapWorkdays.addDate(parseLocalDate('2026-12-12'), 'Làm bù');
    await s.h.cache.refresh();
    const week = await table(s, '2026-12-07', '2026-12-13');
    expect(week.days.slice(4)).toEqual([
      { date: '2026-12-11', holiday: false },
      { date: '2026-12-12', holiday: false },
      { date: '2026-12-13', holiday: false, weekend: true },
    ]);
    expect((await table(s, '2026-12-12')).rows.map((r) => r.personnelId)).toEqual(['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']);
  });

  test('Head chỉ thấy Unit mình: ngày có bản ghi theo Unit của bản ghi, ngày chưa có bản ghi theo Unit hiện tại của người', async () => {
    const s = setup('15:00');
    // TNM003 (hồ sơ ở Pixel) có bản ghi ngày đó ghi Unit Ocean; TNM001 (Ocean) chưa có bản ghi.
    const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM003')!, D);
    await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, unit: unitOf('Ocean'), inMorning: vn(DAY, '08:00') }));
    expect((await table(s, DAY, DAY, HEAD)).rows.map((x) => x.personnelId)).toEqual(['TNM001', 'TNM003', 'TNM010']);
    expect((await table(s, DAY, DAY, 'tnm011@tenomad.test')).rows.map((x) => x.personnelId)).toEqual(['TNM011', 'TNM012']);
  });

  test('người chuyển Unit giữa tuần: mỗi Head thấy ngày của Unit mình, ngày còn lại là outOfScope', async () => {
    const s = setup('15:00');
    const tue = '2026-12-08';
    for (const [date, unit] of [[DAY, 'Ocean'], [tue, 'Pixel']] as const) {
      const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate(date));
      await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, unit: unitOf(unit), inMorning: vn(date, '08:00') }));
    }
    const row = async (upn: string) => (await table(s, DAY, tue, upn)).rows.find((x) => x.personnelId === 'TNM001')!;
    expect((await row(HEAD)).days.map((d) => d.outOfScope)).toEqual([false, true]);
    expect((await row('tnm011@tenomad.test')).days.map((d) => d.outOfScope)).toEqual([true, false]);
    expect((await row('tnm011@tenomad.test')).days[0]).toEqual({ date: DAY, outOfScope: true });
  });

  test('tuần có người chuyển Unit từ Thứ 4: Head cũ thấy Thứ 2, Thứ 3, các ngày còn lại outOfScope; Head mới ngược lại', async () => {
    // Thứ 4 15:00: TNM001 đã sang Pixel (hồ sơ hiện tại), bản ghi Thứ 2, Thứ 3 mang Ocean, Thứ 4 mang Pixel; Thứ 5, Thứ 6 chưa có bản ghi.
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, unit: unitOf('Pixel') } : e));
    const s = setup('15:00', { employees });
    s.h.clock.set(vn('2026-12-09', '15:00'));
    for (const [date, unit] of [[DAY, 'Ocean'], ['2026-12-08', 'Ocean'], ['2026-12-09', 'Pixel']] as const) {
      const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate(date));
      await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, unit: unitOf(unit), inMorning: vn(date, '08:00') }));
    }
    const row = async (upn: string) => (await table(s, DAY, '2026-12-11', upn)).rows.find((x) => x.personnelId === 'TNM001')!;
    expect((await row(HEAD)).days.map((d) => d.outOfScope)).toEqual([false, false, true, true, true]);
    expect((await row('tnm011@tenomad.test')).days.map((d) => d.outOfScope)).toEqual([true, true, false, false, false]);
  });

  test('Unit của dòng theo bản ghi mới nhất trong phạm vi người xem: Head cũ thấy Unit cũ, Head mới thấy Unit mới', async () => {
    // TNM001 sang Pixel từ Thứ 4 (hồ sơ hiện tại là Pixel): bản ghi Thứ 2 mang Ocean, Thứ 4 mang Pixel.
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, unit: unitOf('Pixel') } : e));
    const s = setup('15:00', { employees });
    s.h.clock.set(vn('2026-12-09', '15:00'));
    for (const [date, unit] of [[DAY, 'Ocean'], ['2026-12-09', 'Pixel']] as const) {
      const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate(date));
      await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, unit: unitOf(unit), inMorning: vn(date, '08:00') }));
    }
    const unit = async (upn: string, from = DAY, to = '2026-12-11') =>
      (await table(s, from, to, upn)).rows.find((x) => x.personnelId === 'TNM001')?.unit;
    expect(await unit(HEAD)).toBe('Ocean');
    expect(await unit('tnm011@tenomad.test')).toBe('Pixel');
    expect(await unit(ADMIN)).toBe('Pixel');
    // Không có bản ghi nào trong phạm vi (Thứ 5, Thứ 6 chưa có bản ghi): theo hồ sơ hiện tại.
    expect(await unit('tnm011@tenomad.test', '2026-12-10', '2026-12-11')).toBe('Pixel');
  });

  test('người nghỉ việc giữa tuần (EndDate Thứ 4): có ô tới Thứ 4, Thứ 5 và Thứ 6 trống và không còn làm', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) =>
      e.personnelId === 'TNM001' ? { ...e, active: false, endDate: parseLocalDate('2026-12-09') } : e,
    );
    const s = setup('15:00', { employees });
    s.h.clock.set(vn('2026-12-14', '15:00'));
    for (const date of [DAY, '2026-12-08', '2026-12-09']) {
      const r = emptyRecord(s.h.people.find((p) => p.personnelId === 'TNM001')!, parseLocalDate(date));
      await s.h.repos.attendance.mutate(r.recordId, () => ({ ...r, inMorning: vn(date, '08:00'), shift1Status: 'ON_TIME' }));
    }
    const row = (await table(s, DAY, '2026-12-11')).rows.find((x) => x.personnelId === 'TNM001')!;
    expect(row.days.map((d) => !d.outOfScope && [d.punches.inMorning.time !== null, d.shiftStatus.MORNING, d.employed])).toEqual([
      [true, 'ON_TIME', true],
      [true, 'ON_TIME', true],
      [true, 'ON_TIME', true],
      [false, null, false],
      [false, null, false],
    ]);
    expect(row.days[3]).toEqual({
      date: '2026-12-10',
      outOfScope: false,
      employed: false,
      punches: { inMorning: EMPTY_PUNCH, outMorning: EMPTY_PUNCH, inAfternoon: EMPTY_PUNCH, outAfternoon: EMPTY_PUNCH },
      shiftStatus: { MORNING: null, AFTERNOON: null },
    });
  });

  test('Head không có Unit: bảng rỗng, không phải 403', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM010' ? { ...e, unit: null } : e));
    const s = setup('15:00', { employees });
    expect((await table(s, DAY, DAY, HEAD)).rows).toEqual([]);
  });

  test('Member nhận 403; khoảng quá 7 ngày, ngày sai, thiếu tham số hoặc from sau to: 400', async () => {
    const s = setup('15:00');
    expect((await s.get(`/api/attendance-detail?from=${DAY}&to=${DAY}`, MEMBER)).status).toBe(403);
    expect((await s.get('/api/attendance-detail?from=2026-12-07&to=2026-12-13')).status).toBe(200);
    for (const q of [
      'from=2026-12-07&to=2026-12-14',
      'from=2026-02-30&to=2026-03-01',
      'from=07/12/2026&to=2026-12-07',
      'from=2026-12-08&to=2026-12-07',
      'to=2026-12-07',
      'from=2026-12-07',
      '',
    ]) {
      expect((await s.get(`/api/attendance-detail?${q}`)).status, q).toBe(400);
    }
  });

  test('cờ chấm hộ, ghi chú mốc, thiết bị rút gọn và trạng thái hai ca đi qua; không trả IP hay User-Agent thô', async () => {
    const s = setup('08:05');
    await s.punch('CHECK_IN', 'MORNING');
    s.h.clock.set(vn(DAY, '15:00'));
    await s.proxy('outMorning', '12:00');
    await s.h.repos.attendance.mutate(recordIdOf(D, 'TNM001'), (r) => ({
      ...r!,
      punchNotes: { inMorning: 'Kẹt xe' },
      shift1Status: 'LATE',
      shift2Status: 'P',
    }));
    const res = await s.get(`/api/attendance-detail?from=${DAY}&to=${DAY}`);
    const text = await res.text();
    for (const leaked of ['"ip"', 'userAgent', '198.51.100.4', IPHONE]) expect(text).not.toContain(leaked);
    const day = (JSON.parse(text) as AttendanceTableDto).rows[0]!.days[0]!;
    expect(day).toEqual({
      date: DAY,
      outOfScope: false,
      employed: true,
      punches: {
        inMorning: { time: vn(DAY, '08:05').toISOString(), proxyPunch: false, hasPunchNote: true, device: IPHONE_SUMMARY },
        outMorning: { time: vn(DAY, '12:00').toISOString(), proxyPunch: true, hasPunchNote: false, device: null },
        inAfternoon: EMPTY_PUNCH,
        outAfternoon: EMPTY_PUNCH,
      },
      shiftStatus: { MORNING: 'LATE', AFTERNOON: 'P' },
    });
  });
});
