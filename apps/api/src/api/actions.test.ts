import type { ActionResultDto, ViewDto } from '@hr-portal/contract';
import { describe, expect, onTestFinished, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { runClock } from '../jobs/testing/day.js';
import { createHarness, type Harness } from '../jobs/testing/harness.js';
import { buildFacts } from '../reports/facts.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import { APPROVALS_TOPIC, ATTENDANCE_TOPIC, type Signal } from '../shared/ports/events.js';
import { parseLocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);
const MEMBER = 'tnm001@tenomad.test';
const ADMIN = 'tnm020@tenomad.test';
const STRANGER = 'la@tenomad.test';

const PUNCH = { verb: 'punch', personnelId: 'TNM001', workDate: DAY, card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' };

function setup(at = '08:05') {
  const h = createHarness({ now: vn(DAY, at), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
  const deps = h.siteDeps;
  const appFor = (d: SiteDeps) => createApi(d);
  const postTo = async (
    path: string,
    body: unknown,
    { upn = MEMBER, app = appFor(deps), headers = {} }: { upn?: string; app?: ReturnType<typeof appFor>; headers?: Record<string, string> } = {},
  ) =>
    app.request(path, {
      method: 'POST',
      headers: {
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
        Cookie: await sessionCookie(deps, upn),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const post = (body: unknown, opts?: Parameters<typeof postTo>[2]) => postTo('/api/actions', body, opts);
  const recordOf = (id: string) => h.repos.attendance.get(recordIdOf(D, id));
  return { h, deps, appFor, post, postTo, recordOf };
}

const viewOf = (dto: ActionResultDto): ViewDto => {
  if (dto.kind !== 'view') throw new Error(`mong đợi view, nhận message: ${dto.text}`);
  return dto.view;
};

describe('POST /api/actions', () => {
  test('punch hợp lệ: trả view và ghi bản ghi', async () => {
    const { post, recordOf } = setup();
    const res = await post(PUNCH);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    const dto = (await res.json()) as ActionResultDto;
    expect(viewOf(dto).kind).toBe('checkIn');
    expect(viewOf(dto)).toMatchObject({ kind: 'checkIn', view: { personnelId: 'TNM001', state: { kind: 'done' } } });
    expect((await recordOf('TNM001'))?.inMorning).toEqual(vn(DAY, '08:05'));
  });

  test('punch của người khác: message, không ghi', async () => {
    const { post, recordOf } = setup();
    const dto = (await (await post({ ...PUNCH, personnelId: 'TNM002' })).json()) as ActionResultDto;
    expect(dto).toEqual({ kind: 'message', text: 'This card does not belong to you.' });
    expect(await recordOf('TNM002')).toBeNull();
  });

  test('cùng một punch hai lần (tuần tự): cả hai 200 view, một bản ghi, mốc không đổi', async () => {
    const { h, post, recordOf } = setup();
    const first = await post(PUNCH);
    h.clock.set(vn(DAY, '08:07'));
    const second = await post(PUNCH);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(viewOf((await second.json()) as ActionResultDto).kind).toBe('checkIn');
    expect(await h.repos.attendance.listInRange(D, D)).toHaveLength(1);
    expect((await recordOf('TNM001'))?.inMorning).toEqual(vn(DAY, '08:05'));
  });

  test('hai punch song song: một bản ghi, cả hai 200', async () => {
    const { h, post, recordOf } = setup();
    const [a, b] = await Promise.all([post(PUNCH), post(PUNCH)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await h.repos.attendance.listInRange(D, D)).toHaveLength(1);
    expect((await recordOf('TNM001'))?.inMorning).toEqual(vn(DAY, '08:05'));
  });

  test('body có trường không phải chuỗi (số, object, mảng, null, boolean): bỏ qua, không lỗi', async () => {
    const { post, recordOf } = setup();
    const res = await post({ ...PUNCH, n: 5, nested: { a: 1 }, list: [1, 'x'], nothing: null, flag: true });
    expect(res.status).toBe(200);
    expect(viewOf((await res.json()) as ActionResultDto).kind).toBe('checkIn');
    expect((await recordOf('TNM001'))?.inMorning).toEqual(vn(DAY, '08:05'));
  });

  test('trường không phải chuỗi không thay được trường chuỗi: personnelId là số bị bỏ, thẻ không hợp lệ', async () => {
    const { post, recordOf } = setup();
    const res = await post({ ...PUNCH, personnelId: 1 });
    expect(res.status).toBe(200);
    expect((await res.json()) as ActionResultDto).toMatchObject({ kind: 'message' });
    expect(await recordOf('TNM001')).toBeNull();
  });

  test('verb lạ: 400, không tạo đơn', async () => {
    const { h, post } = setup();
    const bodies: unknown[] = [
      { verb: 'nope' },
      { verb: 5 },
      { personnelId: 'TNM001' },
    ];
    for (const body of bodies) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'This card is invalid or no longer usable.' });
    }
    expect(await h.repos.requests.listInRange(D, D)).toEqual([]);
  });

  test('verb OT, báo trước đi muộn, giải trình và Kiểm tra lại logwork đã gỡ: 400 báo không hỗ trợ, không tạo đơn, không ghi', async () => {
    const { h, post, recordOf } = setup();
    const bodies: unknown[] = [
      { verb: 'lateNotice', workDate: DAY, shift: 'MORNING', reason: 'Kẹt xe' },
      { verb: 'otRequest', workDate: DAY, start: '18:00', end: '20:00', reason: 'Làm thêm' },
      { verb: 'otPunch', personnelId: 'TNM001', requestId: 'REQ-1', punch: 'In' },
      { verb: 'explain', personnelId: 'TNM001', workDate: DAY, requestType: 'MISSING_PUNCH', shift: 'MORNING', reasonChoice: 'Quên bấm', note: '' },
      { verb: 'recheckLogwork', personnelId: 'TNM001', workDate: DAY },
    ];
    for (const body of bodies) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'This action is no longer supported.' });
    }
    expect(await h.repos.requests.listInRange(D, D)).toEqual([]);
    expect(await recordOf('TNM001')).toBeNull();
  });

  test('body không phải JSON object: 400 {error}', async () => {
    const { post } = setup();
    for (const body of ['{không phải json', '', '[]', 'null', '"punch"', '42']) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
  });

  test('Origin sai hoặc thiếu: 403 JSON, không ghi', async () => {
    const { h, post } = setup();
    const evil = await post(PUNCH, { headers: { Origin: 'https://evil.example.com' } });
    expect(evil.status).toBe(403);
    expect(await evil.json()).toEqual({ error: expect.any(String) as string });
    const { deps } = setup();
    const missing = await createApi(deps).request('/api/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(deps, MEMBER) },
      body: JSON.stringify(PUNCH),
    });
    expect(missing.status).toBe(403);
    expect(await h.repos.attendance.listInRange(D, D)).toEqual([]);
  });

  test('không có phiên: 401', async () => {
    const { deps } = setup();
    const res = await createApi(deps).request('/api/actions', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify(PUNCH),
    });
    expect(res.status).toBe(401);
  });

  test('viewer không nhận ra (kể cả owner): 403, handler không chạy', async () => {
    const { h, post } = setup();
    for (const upn of [STRANGER, OWNER_EMAIL]) {
      const res = await post(PUNCH, { upn });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Account not recognized. Please contact HR.' });
    }
    expect(await h.repos.attendance.listInRange(D, D)).toEqual([]);
  });

  test('handler ném lỗi: 500 JSON chung, ghi log, không lộ message hay stack', async () => {
    const { h, deps, appFor, post } = setup();
    const attendance = new Proxy(deps.attendance, {
      get: (target, prop): unknown =>
        prop === 'mutate' ? () => Promise.reject(new Error('graph down')) : Reflect.get(target, prop),
    });
    const res = await post(PUNCH, { app: appFor({ ...deps, attendance }) });
    expect(res.status).toBe(500);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    const raw = await res.text();
    expect(JSON.parse(raw)).toEqual({ error: 'Bot encountered an error processing your action. Please try again in a few minutes.' });
    expect(raw).not.toContain('graph down');
    expect(raw).not.toContain('at ');
    expect(h.logger.lines.some((l) => l.includes('Lỗi xử lý thao tác') && l.includes('TNM001') && l.includes('graph down'))).toBe(true);
  });
});

describe('POST /api/actions: logwork (#58)', () => {
  test('addLogwork gửi JSON: trả màn Check-out chiều liệt kê dòng, không kèm người và ngày của dòng', async () => {
    const { h, post } = setup('17:40');
    await h.repos.logworkProjects.add('HR Portal', { description: 'Việc trên sản phẩm HR Portal' });
    await h.repos.logworkProjects.add('Internal');
    const res = await post({
      verb: 'addLogwork',
      personnelId: 'TNM001',
      workDate: DAY,
      project: 'HR Portal',
      content: '  Viết API logwork  ',
      links: 'https://github.com/tenomad/hr-portal/pull/1118',
      extra: 5,
    });
    expect(res.status).toBe(200);
    expect(viewOf((await res.json()) as ActionResultDto)).toEqual({
      kind: 'checkOut',
      view: {
        personnelId: 'TNM001',
        workDate: DAY,
        shift: 'AFTERNOON',
        logworkEditor: {
          required: true,
          projects: [
            { name: 'HR Portal', description: 'Việc trên sản phẩm HR Portal' },
            { name: 'Internal', description: null },
          ],
          entries: [
            {
              lineId: expect.any(String) as string,
              addedAt: h.clock.now().toISOString(),
              project: 'HR Portal',
              content: 'Viết API logwork',
              links: ['https://github.com/tenomad/hr-portal/pull/1118'],
              detail: null,
            },
          ],
        },
        state: { kind: 'open' },
      },
    });
    expect((await h.repos.logworkEntries.listDay('TNM001', D)).map((e) => e.content)).toEqual(['Viết API logwork']);
  });

  test('Chi tiết qua JSON (#291): thêm giữ xuống dòng; sửa không có khóa detail (tab cũ) giữ Chi tiết; detail rỗng thì xóa', async () => {
    const { h, post } = setup('17:40');
    await h.repos.logworkProjects.add('HR Portal');
    const line = { personnelId: 'TNM001', workDate: DAY, project: 'HR Portal', content: 'Viết API', links: '' };
    expect((await post({ verb: 'addLogwork', ...line, detail: ' Bước 1\nBước 2 ' })).status).toBe(200);
    const [added] = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(added!.detail).toBe('Bước 1\nBước 2');

    const edit = { verb: 'editLogwork', ...line, lineId: added!.lineId };
    expect((await post({ ...edit, content: 'Sửa từ tab cũ' })).status).toBe(200);
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([{ ...added, content: 'Sửa từ tab cũ' }]);

    expect((await post({ ...edit, detail: '' })).status).toBe(200);
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([{ ...added, detail: null }]);
  });

  test('nội dung rỗng sau khi cắt khoảng trắng, thiếu, hoặc dài 501 ký tự: thẻ không hợp lệ, không ghi; 500 ký tự kèm khoảng trắng hai đầu thì nhận', async () => {
    const { h, post } = setup('17:40');
    await h.repos.logworkProjects.add('HR Portal');
    const add = { verb: 'addLogwork', personnelId: 'TNM001', workDate: DAY, project: 'HR Portal' };
    for (const body of [{ ...add, content: '   ' }, add, { ...add, content: 'x'.repeat(501) }]) {
      expect(await (await post(body)).json()).toEqual({ kind: 'message', text: 'Content must be 1 to 500 characters.' });
    }
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);
    expect(viewOf((await (await post({ ...add, content: `  ${'x'.repeat(500)}  ` })).json()) as ActionResultDto).kind).toBe('checkOut');
    expect((await h.repos.logworkEntries.listDay('TNM001', D)).map((e) => e.content)).toEqual(['x'.repeat(500)]);
  });

  test('addLogwork, editLogwork chỉ gửi trường cũ category (tab web cũ, #301): thẻ không hợp lệ, không ghi gì', async () => {
    const { h, post } = setup('17:40');
    await h.repos.logworkProjects.add('HR Portal');
    const old = { personnelId: 'TNM001', workDate: DAY, category: 'HR Portal', content: 'Từ tab cũ', links: '' };
    const invalid = { kind: 'message', text: 'This card is invalid or no longer usable.' };
    expect(await (await post({ verb: 'addLogwork', ...old })).json()).toEqual(invalid);
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);

    await h.repos.logworkEntries.add({ personnelId: 'TNM001', workDate: D, addedAt: h.clock.now(), project: 'HR Portal', content: 'Gốc', links: [], detail: null });
    const before = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(await (await post({ verb: 'editLogwork', ...old, lineId: before[0]!.lineId })).json()).toEqual(invalid);
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual(before);
  });

  test('Check-out kèm dòng đang gõ chỉ có trường cũ category (tab web cũ, #301): báo lỗi, không lưu dòng, không ghi Out; gửi project thì lưu dòng và ghi Out', async () => {
    const { h, post, recordOf } = setup('17:40');
    await h.repos.logworkProjects.add('HR Portal');
    const checkOut = { ...PUNCH, card: 'CHECK_OUT', shift: 'AFTERNOON', content: 'Viết API', links: '' };
    expect(await (await post({ ...checkOut, category: 'HR Portal' })).json()).toEqual({
      kind: 'message',
      text: 'Not checked out. Your logwork line was not saved: Choose a project from the list.',
    });
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);
    expect((await recordOf('TNM001'))?.outAfternoon ?? null).toBeNull();

    expect(viewOf((await (await post({ ...checkOut, project: 'HR Portal' })).json()) as ActionResultDto)).toMatchObject({
      kind: 'checkOut',
      view: { state: { kind: 'done' }, logworkEditor: { entries: [{ project: 'HR Portal', content: 'Viết API' }] } },
    });
    expect((await recordOf('TNM001'))?.outAfternoon).toEqual(vn(DAY, '17:40'));
  });
});

describe('POST /api/actions: logwork của người khác (#60)', () => {
  // Thành viên khác Unit, Head cùng Unit, Admin, CEO: không ai ghi được logwork của TNM001.
  test.each(['tnm003@tenomad.test', 'tnm010@tenomad.test', ADMIN, 'tnm030@tenomad.test'])(
    '%s thêm, sửa, xóa dòng của TNM001: từ chối, dòng không đổi',
    async (upn) => {
      const { h, post } = setup('17:40');
      await h.repos.logworkProjects.add('HR Portal');
      await h.repos.logworkEntries.add({ personnelId: 'TNM001', workDate: D, addedAt: h.clock.now(), project: 'HR Portal', content: 'Gốc', links: [], detail: null });
      const before = await h.repos.logworkEntries.listDay('TNM001', D);
      const line = { personnelId: 'TNM001', workDate: DAY, lineId: before[0]!.lineId };
      const fields = { project: 'HR Portal', content: 'Ghi đè' };
      for (const body of [
        { verb: 'addLogwork', personnelId: 'TNM001', workDate: DAY, ...fields },
        { verb: 'editLogwork', ...line, ...fields },
        { verb: 'deleteLogwork', ...line },
      ]) {
        expect(await (await post(body, { upn })).json()).toEqual({ kind: 'message', text: 'This card does not belong to you.' });
      }
      expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual(before);
    },
  );
});

describe('POST /api/admin/export', () => {
  test('Admin, 2026-12: view exportReady với url của file đã tạo', async () => {
    const { h, postTo } = setup();
    const res = await postTo('/api/admin/export', { month: '2026-12' }, { upn: ADMIN });
    expect(res.status).toBe(200);
    const view = viewOf((await res.json()) as ActionResultDto);
    const [name] = [...h.exportStore.files.keys()];
    expect(name).toMatch(/^BangCong_2026-12_/);
    expect(view).toEqual({ kind: 'exportReady', month: '12/2026', url: `memory://HR_Exports/${name}` });
  });

  test('Member: 403, không xuất file', async () => {
    const { h, postTo } = setup();
    const res = await postTo('/api/admin/export', { month: '2026-12' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: expect.any(String) as string });
    expect([...h.exportStore.files.keys()]).toEqual([]);
  });

  test('viewer không nhận ra: 403', async () => {
    const { postTo } = setup();
    expect((await postTo('/api/admin/export', { month: '2026-12' }, { upn: STRANGER })).status).toBe(403);
  });

  test('Origin sai: 403', async () => {
    const { h, postTo } = setup();
    const res = await postTo('/api/admin/export', { month: '2026-12' }, { upn: ADMIN, headers: { Origin: 'https://evil.example.com' } });
    expect(res.status).toBe(403);
    expect([...h.exportStore.files.keys()]).toEqual([]);
  });

  test('month sai định dạng hoặc thiếu, body không phải object: 400, không xuất file', async () => {
    const { h, postTo } = setup();
    const bodies: unknown[] = [{ month: '12/2026' }, { month: '2026-13' }, { month: '2026-00' }, { month: '' }, { month: 202612 }, {}, '[]', 'không phải json'];
    for (const body of bodies) {
      const res = await postTo('/api/admin/export', body, { upn: ADMIN });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) as string });
    }
    expect([...h.exportStore.files.keys()]).toEqual([]);
  });
});

const SANG = 'MORNING';
const MEMBER_C = 'tnm003@tenomad.test';

/** Setup như trên, kèm seed bản ghi chấm công và hàm gửi action bằng tên người dùng. */
function setupVerbs(at: string) {
  const ctx = setup(at);
  const { h } = ctx;
  const seed = (id: string, patch: Partial<AttendanceRecord>) => {
    const base = emptyRecord(h.people.find((p) => p.personnelId === id)!, D);
    return h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
  };
  const as = (upn: string) => (body: unknown) => ctx.post(body, { upn });
  const requests = () => h.repos.requests.listInRange(D, D);
  const json = async (res: Response) => (await res.json()) as ActionResultDto;
  return { ...ctx, seed, as, requests, json };
}

describe('POST /api/actions: chấm công', () => {
  test('mở trang 11:59, bấm 12:01: hết hạn và không ghi mốc In', async () => {
    const { h, post, recordOf, json } = setupVerbs('11:59');
    h.clock.set(vn(DAY, '12:01'));
    const res = await post(PUNCH);
    expect(res.status).toBe(200);
    expect(viewOf(await json(res))).toMatchObject({ kind: 'checkIn', view: { state: { kind: 'expired' } } });
    expect(await recordOf('TNM001')).toBeNull();
  });

  test('08:20 muộn: view hỏi lý do; gửi lateReason tạo đơn LATE_GRACE chờ duyệt', async () => {
    const { h, post, requests, json } = setupVerbs('08:20');
    const punch = viewOf(await json(await post(PUNCH)));
    expect(punch).toMatchObject({ kind: 'checkIn', view: { state: { kind: 'done', late: { kind: 'askReason' } } } });
    const sent = await post({ verb: 'lateReason', personnelId: 'TNM001', workDate: DAY, shift: SANG, reason: 'Kẹt xe' });
    expect(sent.status).toBe(200);
    expect(await requests()).toHaveLength(1);
    expect((await requests())[0]).toMatchObject({ type: 'LATE_GRACE', status: 'OPEN', personnelId: 'TNM001' });
    expect(h.recorder.sent.length).toBeGreaterThan(0);
  });

  for (const [shift, time, opens] of [
    ['MORNING', '11:59', '12:00'],
    ['AFTERNOON', '17:29', '17:30'],
  ] as const) {
    test(`Check-out ${shift} lúc ${time} không ghi chú: bị từ chối, cần ghi chú để Out trước ${opens}, không ghi Out`, async () => {
      const { post, seed, recordOf } = setupVerbs(time);
      await seed(
        'TNM001',
        shift === 'MORNING'
          ? { inMorning: vn(DAY, '08:00') }
          : { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30') },
      );
      const before = await recordOf('TNM001');
      const res = await post({ ...PUNCH, card: 'CHECK_OUT', shift });
      expect(res.status).toBe(200);
      expect(JSON.stringify(await res.json())).toContain(`Enter a note to check out before ${opens}.`);
      expect(await recordOf('TNM001')).toEqual(before);
    });
  }

  test('lựa chọn tan ca sớm (early) đã gỡ: thẻ không hợp lệ, không ghi Out', async () => {
    const { h, post, recordOf } = setupVerbs('08:05');
    await post(PUNCH);
    h.clock.set(vn(DAY, '10:30'));
    const res = await post({ ...PUNCH, choice: 'early' });
    expect(JSON.stringify(await res.json())).toContain('This card is invalid or no longer usable.');
    expect((await recordOf('TNM001'))?.outMorning).toBeNull();
  });

  test('view check-in đã bấm không có lựa chọn tan ca sớm', async () => {
    const { post, json } = setupVerbs('08:05');
    const view = viewOf(await json(await post(PUNCH)));
    expect(view).toMatchObject({ kind: 'checkIn', view: { state: { kind: 'done' } } });
    expect(JSON.stringify(view)).not.toContain('canLeaveEarly');
  });

  test('In sáng 08:02, không Out sáng, In chiều 13:35: không tự điền Out sáng 12:00, không log', async () => {
    const { h, post, recordOf } = setupVerbs('08:02');
    await post(PUNCH);
    h.clock.set(vn(DAY, '13:35'));
    expect((await post({ ...PUNCH, shift: 'AFTERNOON' })).status).toBe(200);
    expect(await recordOf('TNM001')).toMatchObject({ outMorning: null, inAfternoon: vn(DAY, '13:35'), flags: [] });
    expect(await h.repos.logs.listInRange(D, D)).toEqual([]);
  });
});

describe('POST /api/actions: duyệt đơn', () => {
  test('Member decide đơn đã quyết của đồng nghiệp: chỉ nhận từ chối, không lộ chi tiết đơn', async () => {
    const { h, as } = setupVerbs('09:00');
    const decided = await h.repos.requests.create({
      type: 'LATE_GRACE', personnelId: 'TNM001', workDate: D, shift: 'MORNING', reason: 'Lý do riêng tư XYZ', note: 'Ghi chú kín ABC',
      status: 'ACCEPTED', approver: 'TNM020', decidedBy: 'TNM020', decidedAt: vn(DAY, '09:00'),
      submitDeadline: null,
    });
    const res = await as(MEMBER_C)({ verb: 'decide', requestId: decided.requestId, decision: 'approve', from: 'approval', note: '', version: '0' });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('You do not have permission to decide on this request.');
    expect(text).not.toContain('Lý do riêng tư XYZ');
    expect(text).not.toContain('Ghi chú kín ABC');
    expect(text).not.toContain('Nguyễn Văn A');
  });

  test('tuần đã dùng ân hạn: duyệt LATE_GRACE bị từ chối, đơn vẫn Chờ duyệt', async () => {
    const { h, as } = setupVerbs('09:00');
    const make = (workDate: string, status: 'ACCEPTED' | 'OPEN') =>
      h.repos.requests.create({
        type: 'LATE_GRACE', personnelId: 'TNM001', workDate: parseLocalDate(workDate), shift: 'MORNING', reason: 'x', note: null,
        status, approver: 'TNM020', decidedBy: status === 'ACCEPTED' ? 'TNM020' : null,
        decidedAt: status === 'ACCEPTED' ? vn(workDate, '09:00') : null, submitDeadline: null,
      });
    await make('2026-12-08', 'ACCEPTED');
    const pending = await make(DAY, 'OPEN');
    const res = await as(ADMIN)({ verb: 'decide', requestId: pending.requestId, decision: 'approve', from: 'approval', note: '', version: '0' });
    // Từ chối bằng cách trả lại view còn chờ, nút Duyệt bị khóa; FE dựng cảnh báo từ `approveBlocked`.
    expect(viewOf(await res.json() as ActionResultDto)).toMatchObject({
      kind: 'approval',
      view: { state: { kind: 'pending', approveBlocked: 'WEEK_USED' } },
    });
    expect((await h.repos.requests.get(pending.requestId))?.status).toBe('OPEN');
  });
});

/** Bản ghi ngày `D` của một người. */
const personRecord = async (h: ReturnType<typeof setup>['h'], id: string) =>
  (await h.repos.attendance.listInRange(D, D)).find((r) => r.personnelId === id);

/** Chấm hộ một người: In sáng 08:00 ngày `DAY` cho TNM001. */
const proxy = (patch: Record<string, string> = {}) => ({
  verb: 'proxy', mode: 'one', personnelId: 'TNM001', slot: 'inMorning', workDate: DAY, time: '08:00', reason: 'lỗi mạng sáng nay', ...patch,
});

describe('POST /api/actions: chấm hộ', () => {

  test('one: ghi đè mốc đã có và tạo log ADMIN_PROXY', async () => {
    const { h, as, seed, json } = setupVerbs('15:00');
    await seed('TNM001', { inMorning: vn(DAY, '08:40'), sourceAudit: ['SELF'] });
    const res = await as(ADMIN)(proxy());
    expect(res.status).toBe(200);
    expect(viewOf(await json(res))).toEqual({
      kind: 'notice',
      title: 'Proxy punch',
      lines: ['Recorded Morning In at 08:00 on 07/12/2026 for Nguyễn Văn A (TNM001).'],
    });
    const r = await personRecord(h, 'TNM001');
    expect(r?.inMorning).toEqual(vn(DAY, '08:00'));
    expect(r?.sourceAudit).toEqual(['SELF', 'ADMIN_PROXY']);
    const rows = await h.repos.logs.listInRange(D, D);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor: 'TNM020', subject: 'TNM001', source: 'ADMIN_PROXY', field: 'InMorning' });
  });

  test('all: chỉ điền mốc còn trống', async () => {
    const { h, as, seed, json } = setupVerbs('15:00');
    for (const id of ['TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']) {
      h.repos.employees.update(h.people.find((p) => p.personnelId === id)!.id, { attendanceRequired: false });
    }
    await h.cache.refresh();
    await seed('TNM001', { inMorning: vn(DAY, '08:10') });
    const res = await as(ADMIN)(proxy({ mode: 'all', personnelId: '' }));
    expect(JSON.stringify(viewOf(await json(res)))).toContain('Recorded: 2 people.');
    expect((await personRecord(h, 'TNM001'))?.inMorning).toEqual(vn(DAY, '08:10'));
    expect((await personRecord(h, 'TNM002'))?.inMorning).toEqual(vn(DAY, '08:00'));
    expect((await h.repos.logs.listInRange(D, D)).map((l) => l.subject).sort()).toEqual(['TNM002', 'TNM003']);
  });

  test('reason rỗng: Reason is required., không ghi', async () => {
    const { h, as } = setupVerbs('15:00');
    expect(await (await as(ADMIN)(proxy({ reason: '' }))).text()).toContain('Reason is required.');
    expect(await personRecord(h, 'TNM001')).toBeUndefined();
  });

  test('Member bấm proxy: bị từ chối, không ghi', async () => {
    const { h, post } = setupVerbs('15:00');
    expect(await (await post(proxy())).text()).toContain('Only Admin and CEO can access the Proxy punch page.');
    expect(await personRecord(h, 'TNM001')).toBeUndefined();
  });
});

describe('POST /api/actions: Xóa mốc', () => {
  const removal = { verb: 'removePunch', personnelId: 'TNM001', slot: 'inMorning', workDate: DAY, reason: 'chấm nhầm người' };

  test('Admin xóa mốc chấm hộ: slot trống, 1 dòng log giá trị mới null', async () => {
    const { h, as, json } = setupVerbs('15:00');
    await as(ADMIN)(proxy());
    const res = await as(ADMIN)(removal);
    expect(res.status).toBe(200);
    expect(viewOf(await json(res))).toEqual({
      kind: 'notice',
      title: 'Remove punch',
      lines: ['Removed Morning In (08:00) on 07/12/2026 for Nguyễn Văn A (TNM001).'],
    });
    expect((await personRecord(h, 'TNM001'))?.inMorning).toBeNull();
    const rows = await h.repos.logs.listInRange(D, D);
    expect(rows.at(-1)).toMatchObject({ source: 'ADMIN_PROXY', field: 'InMorning', newValue: null, reason: 'chấm nhầm người' });
  });

  test('xóa In chấm hộ làm phát sinh ca vắng: Attendance detail nhận tín hiệu sau khi ca vắng đổi', async () => {
    const { h, as } = setupVerbs('15:00');
    await as(ADMIN)(proxy());
    const signals: Signal[] = [];
    const detach = h.siteDeps.events.connect('TNM020', [APPROVALS_TOPIC, ATTENDANCE_TOPIC], {
      send: (signal) => signals.push(signal),
      close: () => undefined,
    });
    onTestFinished(detach);
    await as(ADMIN)(removal);
    expect(signals).toContain('approvals');
    expect(signals.lastIndexOf('attendance')).toBeGreaterThan(signals.indexOf('approvals'));
  });

  test('Member gửi removePunch: bị từ chối, mốc giữ nguyên', async () => {
    const { h, as, post } = setupVerbs('15:00');
    await as(ADMIN)(proxy());
    expect(await (await post(removal)).text()).toContain('Only Admin and CEO can access the Proxy punch page.');
    expect((await personRecord(h, 'TNM001'))?.inMorning).toEqual(vn(DAY, '08:00'));
    expect(await h.repos.logs.listInRange(D, D)).toHaveLength(1);
  });
});

describe('POST /api/admin/export: đồng thời', () => {
  test('hai lượt cùng tháng song song: 2 file khác tên', async () => {
    const { h, deps, postTo } = setup();
    // Đồng hồ giả đứng yên; mỗi lượt xuất sang giây mới như đồng hồ thật.
    const rescan = deps.rescanLeaves;
    deps.rescanLeaves = async () => {
      h.clock.set(new Date(h.clock.now().getTime() + 1000));
      await rescan();
    };
    const [a, b] = await Promise.all([
      postTo('/api/admin/export', { month: '2026-12' }, { upn: ADMIN }),
      postTo('/api/admin/export', { month: '2026-12' }, { upn: ADMIN }),
    ]);
    const urls = (await Promise.all([a, b].map((r) => r.json()))).map((d) => viewOf(d as ActionResultDto));
    expect(urls[0]).toMatchObject({ kind: 'exportReady' });
    expect(urls[0]).not.toEqual(urls[1]);
    expect(h.exportStore.files.size).toBe(2);
  });
});

describe('POST /api/actions: Out trước giờ hết ca kèm Ghi chú mốc', () => {
  const OUT = { ...PUNCH, card: 'CHECK_OUT' };
  /** Ngày của TNM001 như báo cáo và bảng công tính từ bản ghi lúc này: trạng thái và vi phạm từng ca. */
  const dayFact = async (h: Harness) =>
    buildFacts({
      dataset: await h.loader.load(D, D),
      dates: [D],
      ctx: { now: h.clock.now(), goLiveDate: h.config.goLiveDate },
      rules: h.rules,
      shifts: h.config.shifts,
    }).find((f) => f.personnelId === 'TNM001')!;

  test('In sáng 08:00, Out 10:00 kèm ghi chú: lưu Out 10:00 và ghi chú, về sớm 120 phút, ngày có EARLY_LEAVE', async () => {
    const { h, post, recordOf, json } = setupVerbs('08:00');
    await post(PUNCH);
    h.clock.set(vn(DAY, '10:00'));
    const view = viewOf(await json(await post({ ...OUT, note: '  đi khám bệnh  ' })));
    expect(view).toMatchObject({
      kind: 'checkOut',
      view: { state: { kind: 'done', outAt: vn(DAY, '10:00').toISOString(), note: 'đi khám bệnh' } },
    });
    const r = await recordOf('TNM001');
    expect(r).toMatchObject({ outMorning: vn(DAY, '10:00'), earlyMinutes: 120, punchNotes: { outMorning: 'đi khám bệnh' } });
    expect(r?.punchOrigins.outMorning?.trigger).toBe('self');
    expect((await dayFact(h)).shifts[0].violations).toEqual(['EARLY_LEAVE']);
  });

  test('Out 10:00 không ghi chú hoặc ghi chú toàn khoảng trắng: báo cần ghi chú, không ghi gì', async () => {
    const { h, post, recordOf, json } = setupVerbs('08:00');
    await post(PUNCH);
    const before = await recordOf('TNM001');
    h.clock.set(vn(DAY, '10:00'));
    for (const body of [OUT, { ...OUT, note: '' }, { ...OUT, note: ' \n\t ' }]) {
      expect(await json(await post(body))).toEqual({ kind: 'message', text: 'Enter a note to check out before 12:00.' });
    }
    expect(await recordOf('TNM001')).toEqual(before);
  });

  test('Out 10:00 khi ca chưa có In: trả thẻ notOpen mở lúc 12:00, không ghi gì, kể cả có ghi chú', async () => {
    const { post, recordOf, json } = setupVerbs('10:00');
    for (const body of [OUT, { ...OUT, note: 'đi khám bệnh' }]) {
      expect(await json(await post(body))).toMatchObject({
        kind: 'view',
        view: { kind: 'checkOut', view: { shift: 'MORNING', state: { kind: 'notOpen', opensAt: vn(DAY, '12:00').toISOString() } } },
      });
    }
    expect(await recordOf('TNM001')).toBeNull();
  });

  test('ca chưa có In nhưng đã có Out chấm hộ: bấm Out trước giờ hết ca trả thẻ đã ghi, không báo giờ mở, không ghi gì', async () => {
    const { h, post, recordOf, json } = setupVerbs('10:00');
    const e = h.people.find((p) => p.personnelId === 'TNM001')!;
    await h.repos.attendance.mutate(recordIdOf(D, 'TNM001'), () => ({ ...emptyRecord(e, D), outMorning: vn(DAY, '09:30') }));
    const before = await recordOf('TNM001');
    for (const body of [OUT, { ...OUT, note: 'đi khám bệnh' }]) {
      expect(viewOf(await json(await post(body)))).toMatchObject({
        kind: 'checkOut',
        view: { state: { kind: 'done', outAt: vn(DAY, '09:30').toISOString(), note: null } },
      });
    }
    expect(await recordOf('TNM001')).toEqual(before);
  });

  test('bấm Out lần nữa sau Out sớm (trước và sau giờ hết ca): giữ Out và ghi chú đầu', async () => {
    const { h, post, recordOf, json } = setupVerbs('08:00');
    await post(PUNCH);
    h.clock.set(vn(DAY, '10:00'));
    await post({ ...OUT, note: 'đi khám bệnh' });
    const first = await recordOf('TNM001');
    const done = { kind: 'done', outAt: vn(DAY, '10:00').toISOString(), note: 'đi khám bệnh' };
    for (const [at, body] of [['10:30', { ...OUT, note: 'lý do khác' }], ['12:05', OUT]] as const) {
      h.clock.set(vn(DAY, at));
      expect(viewOf(await json(await post(body)))).toMatchObject({ kind: 'checkOut', view: { state: done } });
    }
    expect(await recordOf('TNM001')).toEqual(first);
  });

  test('In chiều 13:30, Out 16:00 kèm ghi chú: đặt LogworkStatus như Out chiều thường; dòng logwork thêm sau vẫn tính lại', async () => {
    const { h, post, recordOf, json } = setupVerbs('13:30');
    await h.repos.logworkProjects.add('HR Portal');
    await post({ ...PUNCH, shift: 'AFTERNOON' });
    h.clock.set(vn(DAY, '16:00'));
    const view = viewOf(await json(await post({ ...OUT, shift: 'AFTERNOON', note: 'đón con' })));
    expect(view).toMatchObject({ kind: 'checkOut', view: { state: { kind: 'done', note: 'đón con' }, logworkEditor: { entries: [] } } });
    expect(await recordOf('TNM001')).toMatchObject({
      outAfternoon: vn(DAY, '16:00'),
      earlyMinutes: 90,
      logworkStatus: 'MISSING',
      punchNotes: { outAfternoon: 'đón con' },
    });
    h.clock.set(vn(DAY, '16:05'));
    await post({ verb: 'addLogwork', personnelId: 'TNM001', workDate: DAY, project: 'HR Portal', content: 'Viết API' });
    expect(await recordOf('TNM001')).toMatchObject({ logworkStatus: 'LOGGED', clickUpTasks: '[16:05] HR Portal — Viết API' });
  });

  test('Out từ 12:00 không cần ghi chú, như trước; ghi chú gửi kèm không được lưu', async () => {
    const { h, post, recordOf, json } = setupVerbs('08:00');
    await post(PUNCH);
    h.clock.set(vn(DAY, '12:00'));
    expect(viewOf(await json(await post({ ...OUT, note: 'không cần' })))).toMatchObject({
      kind: 'checkOut',
      view: { state: { kind: 'done', outAt: vn(DAY, '12:00').toISOString(), note: null } },
    });
    expect(await recordOf('TNM001')).toMatchObject({ outMorning: vn(DAY, '12:00'), earlyMinutes: 0, punchNotes: {} });
  });

  test('ca có Out sớm không thành Ro sau khi khung Out đóng', async () => {
    const { h, post, recordOf } = setupVerbs('08:00');
    await post(PUNCH);
    h.clock.set(vn(DAY, '10:00'));
    await post({ ...OUT, note: 'đi khám bệnh' });
    await h.jobs.bootstrap();
    await runClock(h, vn(DAY, '23:59'));
    expect((await recordOf('TNM001'))?.shift1Status).toBe('ON_TIME');
    expect((await dayFact(h)).shifts[0]).toMatchObject({ status: 'ON_TIME', violations: ['EARLY_LEAVE'] });
  });
});

describe('POST /api/actions: Ghi chú mốc cho In muộn không được ân hạn', () => {
  const LATE = { verb: 'lateReason', personnelId: 'TNM001', workDate: DAY, shift: SANG };

  test('In 08:40 (TOO_LATE), lý do "kẹt xe": lưu thành ghi chú của In, không tạo đơn', async () => {
    const { post, recordOf, requests, json } = setupVerbs('08:40');
    const punch = viewOf(await json(await post(PUNCH)));
    expect(punch).toMatchObject({ view: { state: { kind: 'done', late: { kind: 'ineligible', why: 'TOO_LATE' }, note: null } } });
    const view = viewOf(await json(await post({ ...LATE, reason: '  kẹt xe  ' })));
    expect(view).toMatchObject({
      kind: 'checkIn',
      view: { state: { kind: 'done', late: { kind: 'ineligible', why: 'TOO_LATE' }, note: 'kẹt xe' } },
    });
    expect((await recordOf('TNM001'))?.punchNotes).toEqual({ inMorning: 'kẹt xe' });
    expect(await requests()).toEqual([]);
  });

  test('tuần đã dùng ân hạn (WEEK_USED), In 08:20: lý do lưu thành ghi chú của In, không tạo thêm đơn', async () => {
    const { h, post, recordOf, requests, json } = setupVerbs('08:20');
    await h.repos.requests.create({
      type: 'LATE_GRACE', personnelId: 'TNM001', workDate: parseLocalDate('2026-12-08'), shift: 'MORNING', reason: 'x', note: null,
      status: 'ACCEPTED', approver: 'TNM020', decidedBy: 'TNM020', decidedAt: vn('2026-12-08', '09:00'), submitDeadline: null,
    });
    const punch = viewOf(await json(await post(PUNCH)));
    expect(punch).toMatchObject({ view: { state: { late: { kind: 'ineligible', why: 'WEEK_USED' } } } });
    const view = viewOf(await json(await post({ ...LATE, reason: 'mưa to' })));
    expect(view).toMatchObject({ view: { state: { kind: 'done', note: 'mưa to' } } });
    expect((await recordOf('TNM001'))?.punchNotes).toEqual({ inMorning: 'mưa to' });
    expect(await requests()).toEqual([]);
  });

  test('lý do rỗng hoặc toàn khoảng trắng: không lưu gì, view vẫn done', async () => {
    const { post, recordOf, requests, json } = setupVerbs('08:40');
    await post(PUNCH);
    const before = await recordOf('TNM001');
    for (const reason of ['', '   ']) {
      const view = viewOf(await json(await post({ ...LATE, reason })));
      expect(view).toMatchObject({ view: { state: { kind: 'done', late: { kind: 'ineligible' }, note: null } } });
    }
    expect(await recordOf('TNM001')).toEqual(before);
    expect(await requests()).toEqual([]);
  });

  test('In 08:20 còn được ân hạn: lý do vẫn tạo đơn ân hạn, không lưu ghi chú mốc', async () => {
    const { post, recordOf, requests, json } = setupVerbs('08:20');
    await post(PUNCH);
    const view = viewOf(await json(await post({ ...LATE, reason: 'kẹt xe' })));
    expect(view).toMatchObject({ view: { state: { kind: 'done', late: { kind: 'graceRequested' }, note: null } } });
    expect((await recordOf('TNM001'))?.punchNotes).toEqual({});
    expect(await requests()).toMatchObject([{ type: 'LATE_GRACE', reason: 'kẹt xe' }]);
  });

  test('khung Check-in đã đóng: trả thẻ đã ghi không có ghi chú, không lưu gì', async () => {
    const { h, post, recordOf, json } = setupVerbs('08:40');
    await post(PUNCH);
    const before = await recordOf('TNM001');
    h.clock.set(vn(DAY, '12:01'));
    const view = viewOf(await json(await post({ ...LATE, reason: 'kẹt xe' })));
    expect(view).toMatchObject({ kind: 'checkIn', view: { state: { kind: 'done', note: null } } });
    expect(await recordOf('TNM001')).toEqual(before);
  });

  test('ghi chú chỉ ghi một lần: gửi lý do lần hai không ghi đè', async () => {
    const { post, recordOf, json } = setupVerbs('08:40');
    await post(PUNCH);
    await post({ ...LATE, reason: 'kẹt xe' });
    const view = viewOf(await json(await post({ ...LATE, reason: 'thủng lốp' })));
    expect(view).toMatchObject({ view: { state: { kind: 'done', note: 'kẹt xe' } } });
    expect((await recordOf('TNM001'))?.punchNotes).toEqual({ inMorning: 'kẹt xe' });
  });
});
