// Gửi Mail nhắc đi muộn cho một người (#337): `POST /api/admin/late-reminders/:month/:personnelId/send`.
import type { LateReminderMonthDto, LateReminderPreviewDto, LateReminderSendDto, LateReminderSendRequestDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { newRequest, vn } from '../bot/testing/fixtures.js';
import { createHarness, type HarnessOptions } from '../jobs/testing/harness.js';
import { newEmployee, unitOf } from '../shared/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const ocean = unitOf('Ocean');
const DAY = parseLocalDate('2026-12-08');
const NOW = vn('2026-12-30', '10:00');

/** TNM101 thuộc Unit Ocean (Head là TNM110), TNM102 không có Unit. */
const PEOPLE = [
  newEmployee({ personnelId: 'TNM020', role: 'Admin', attendanceRequired: false }),
  newEmployee({ personnelId: 'TNM030', role: 'CEO', attendanceRequired: false }),
  newEmployee({ personnelId: 'TNM101', unit: ocean, fullName: 'Nguyễn Văn A' }),
  newEmployee({ personnelId: 'TNM102', fullName: 'Trần Thị B' }),
  newEmployee({ personnelId: 'TNM110', role: 'Head', unit: ocean, fullName: 'Trưởng Ocean' }),
];

/** TNM101 và TNM102 đều muộn 22 phút sáng 08/12. */
async function setup(options: Partial<HarnessOptions> = {}) {
  const h = createHarness({ now: NOW, employees: PEOPLE, ...options });
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const { origin } = new URL(h.siteDeps.config.site.baseUrl);
  const get = async (path: string) =>
    app.request(`/api/admin/late-reminders/2026-12${path}`, { headers: { Cookie: await sessionCookie(h.siteDeps, ADMIN) } });
  const post = async (body: unknown, personnelId = 'TNM101', upn = ADMIN, month = '2026-12') =>
    app.request(`/api/admin/late-reminders/${month}/${personnelId}/send`, {
      method: 'POST',
      headers: { Cookie: await sessionCookie(h.siteDeps, upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const late = async (personnelId: string, date: string, inMorning: string) => {
    const base = emptyRecord(h.employee(personnelId), parseLocalDate(date));
    await h.repos.attendance.mutate(base.recordId, () => ({ ...base, inMorning: vn(date, inMorning) }));
  };
  for (const id of ['TNM101', 'TNM102']) if (h.people.some((p) => p.personnelId === id)) await late(id, DAY, '08:22');
  const preview = async (personnelId = 'TNM101') => (await (await get(`/${personnelId}/preview`)).json()) as LateReminderPreviewDto;
  return {
    h,
    get,
    post,
    late,
    preview,
    mails: h.lateReminderMail.mails,
    /** Mọi lượt đã lưu. */
    history: h.repos.lateReminderSends.all,
    /** Body của nút Send trên bản xem trước đang mở. */
    seen: async (personnelId = 'TNM101'): Promise<LateReminderSendRequestDto> => {
      const { version, lastSend } = await preview(personnelId);
      return { version, lastSendId: lastSend?.id ?? null };
    },
    person: async (personnelId = 'TNM101') =>
      ((await (await get('')).json()) as LateReminderMonthDto).people.find((p) => p.personnelId === personnelId),
  };
}

const sendOf = async (res: Response) => (await res.json()) as LateReminderSendDto;

describe('gửi', () => {
  test('flow nhận đúng mail đã xem trước, một lần; trả SENT kèm giờ bấm; không đi qua hàng đợi thông báo', async () => {
    const s = await setup();
    const { subject, html } = await s.preview();

    const res = await s.post(await s.seen());

    expect(res.status).toBe(200);
    expect(await sendOf(res)).toEqual({ id: expect.any(String) as unknown, at: NOW.toISOString(), result: 'SENT' });
    expect(s.mails).toEqual([{ to: 'tnm101@tenomad.test', cc: ['tnm110@tenomad.test'], subject, html }]);
    expect(html).toContain('Nguyễn Văn A');
    expect(await s.h.repos.notifications.listInRange(parseLocalDate('2026-01-01'), parseLocalDate('2027-12-31'))).toEqual([]);
    expect(s.h.recorder.sent).toEqual([]);
  });

  test('không có CC thì cc là danh sách rỗng', async () => {
    const s = await setup();
    await s.post(await s.seen('TNM102'), 'TNM102');
    expect(s.mails.map((m) => [m.to, m.cc])).toEqual([['tnm102@tenomad.test', []]]);
  });

  test.each(['FAILED', 'UNKNOWN'] as const)('flow trả %s: báo đúng kết quả, không tự gửi lại', async (result) => {
    const s = await setup();
    s.h.lateReminderMail.answer = { result, error: 'Flow trả 502' };

    const res = await s.post(await s.seen());

    expect(res.status).toBe(200);
    expect((await sendOf(res)).result).toBe(result);
    expect(s.mails).toHaveLength(1);
    expect(s.history.map((x) => x.result)).toEqual([result]);
    // Người vận hành tra được lý do trong log; log không có nội dung mail hay địa chỉ.
    const log = s.h.logger.lines.filter((l) => l.includes('Mail nhắc đi muộn')).join('\n');
    expect(log).toContain('Flow trả 502');
    expect(log).toContain('TNM101');
    expect(log).not.toContain('@tenomad.test');
  });

  test('CEO gửi được như Admin', async () => {
    const s = await setup();
    expect((await s.post(await s.seen(), 'TNM101', 'tnm030@tenomad.test')).status).toBe(200);
    expect(s.history.map((x) => x.sentBy)).toEqual(['TNM030']);
  });
});

describe('bị từ chối, không gửi và không lưu gì', () => {
  /** Đổi dữ liệu sau khi HR mở bản xem trước rồi mới bấm Send. */
  async function sendAfter(change: (s: Awaited<ReturnType<typeof setup>>) => Promise<unknown> | void) {
    const s = await setup();
    const seen = await s.seen();
    await change(s);
    await s.h.cache.refresh();
    const res = await s.post(seen);
    expect(s.mails).toEqual([]);
    expect(s.history).toEqual([]);
    return { s, res, error: ((await res.json()) as { error: string }).error };
  }
  const grace = (s: Awaited<ReturnType<typeof setup>>) =>
    s.h.repos.requests.create(newRequest({ type: 'LATE_GRACE', personnelId: 'TNM101', workDate: DAY, shift: 'MORNING', status: 'OPEN' }));
  const edit = (s: Awaited<ReturnType<typeof setup>>, personnelId: string, patch: Parameters<typeof s.h.repos.employees.update>[1]) =>
    s.h.repos.employees.update(s.h.employee(personnelId).id, patch);

  test.each<[string, Parameters<typeof sendAfter>[0]]>([
    ['thêm một lần đi muộn', (s) => s.late('TNM101', '2026-12-09', '08:05')],
    ['sửa giờ In', (s) => s.late('TNM101', DAY, '08:23')],
    ['có đơn ân hạn mới', grace],
    ['đổi email người nhận', (s) => edit(s, 'TNM101', { email: 'moi@tenomad.test' })],
    ['đổi tên người nhận', (s) => edit(s, 'TNM101', { fullName: 'Nguyễn Văn An' })],
    ['đổi email Head', (s) => edit(s, 'TNM110', { email: 'head-moi@tenomad.test' })],
    ['Head nghỉ việc', (s) => edit(s, 'TNM110', { active: false })],
    ['chuyển khỏi Unit', (s) => edit(s, 'TNM101', { unit: null })],
  ])('%s: 409, mời xem lại; xem lại rồi gửi được', async (_name, change) => {
    const { s, res, error } = await sendAfter(change);
    expect(res.status).toBe(409);
    expect(error).toMatch(/changed after you opened this page, so nothing was sent\. Review the mail again/);
    expect((await s.post(await s.seen())).status).toBe(200);
    expect(s.mails).toHaveLength(1);
  });

  test('đơn ân hạn được duyệt sau khi HR xem: 409', async () => {
    const s = await setup();
    const request = await grace(s);
    const seen = await s.seen();
    await s.h.repos.requests.mutate(request.requestId, (r) => ({ ...r, status: 'ACCEPTED' }));
    expect((await s.post(seen)).status).toBe(409);
    expect(s.mails).toEqual([]);
  });

  test('không còn đủ điều kiện: 404 kèm lý do', async () => {
    const { res, error } = await sendAfter((s) => s.late('TNM101', DAY, '08:10'));
    expect(res.status).toBe(404);
    expect(error).toBe('Nguyễn Văn A has no shift more than 15 minutes late in 12/2026.');
  });

  test('đã nghỉ việc: 404 kèm lý do', async () => {
    const { res, error } = await sendAfter((s) => edit(s, 'TNM101', { active: false }));
    expect(res.status).toBe(404);
    expect(error).toBe('Late reminders only go to active employees who must check in.');
  });

  test.each(['', '  '])('không có email (%j): 404 kèm lý do, cả khi xem trước; vẫn có trong danh sách', async (email) => {
    const s = await setup();
    const seen = await s.seen();
    edit(s, 'TNM101', { email });
    await s.h.cache.refresh();
    for (const res of [await s.post(seen), await s.get('/TNM101/preview')]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Nguyễn Văn A has no email address.' });
    }
    expect(s.mails).toEqual([]);
    expect(await s.person()).toMatchObject({ personnelId: 'TNM101', lastSend: null });
  });

  test('Head không có email thì không CC, mail vẫn gửi được', async () => {
    const s = await setup();
    edit(s, 'TNM110', { email: '' });
    await s.h.cache.refresh();
    await s.post(await s.seen());
    expect(s.mails.map((m) => m.cc)).toEqual([[]]);
  });

  test('chưa cấu hình flow: danh sách và xem trước vẫn dùng được, báo sendingEnabled = false, gửi bị 409', async () => {
    const s = await setup({ lateReminderEnabled: false });
    const page = (await (await s.get('')).json()) as LateReminderMonthDto;
    expect(page.sendingEnabled).toBe(false);
    expect(page.people.map((p) => p.personnelId)).toEqual(['TNM101', 'TNM102']);
    const res = await s.post(await s.seen());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Sending is not set up yet, so nothing was sent.' });
    expect(s.history).toEqual([]);
  });

  test.each(['tnm101@tenomad.test', 'tnm110@tenomad.test', 'khong.quen@example.com'])('Member, Head và người lạ (%s): 403', async (upn) => {
    const s = await setup();
    expect((await s.post(await s.seen(), 'TNM101', upn)).status).toBe(403);
    expect(s.mails).toEqual([]);
    expect(s.history).toEqual([]);
  });

  test('body thiếu hoặc sai kiểu, tháng sai dạng: 400', async () => {
    const s = await setup();
    const seen = await s.seen();
    for (const body of [{}, [], { version: seen.version }, { lastSendId: null }, { ...seen, lastSendId: 1 }, { ...seen, version: null }]) {
      expect((await s.post(body)).status).toBe(400);
    }
    expect((await s.post(seen, 'TNM101', ADMIN, '2026-13')).status).toBe(400);
    expect(s.mails).toEqual([]);
  });
});

test('chỉ đổi ngày gửi thì không phải số liệu đổi: xem hôm trước, hôm sau vẫn gửi được, hạn phản hồi tính lại', async () => {
  const s = await setup();
  const seen = await s.seen();
  expect((await s.preview()).html).toContain('17:00 ngày 31/12/2026');

  // Qua cả tháng mới: `(tính đến ...)` mất, hạn phản hồi đổi.
  s.h.clock.set(vn('2027-01-04', '09:00'));
  expect((await s.post(seen)).status).toBe(200);
  expect(s.mails[0]!.html).toContain('17:00 ngày 05/01/2027');
  expect(s.mails[0]!.html).not.toContain('tính đến');
});

test('version trên danh sách khớp với bản xem trước, khác nhau giữa hai người', async () => {
  const s = await setup();
  const [a, b] = [await s.person('TNM101'), await s.person('TNM102')];
  expect(a!.version).toBe((await s.preview('TNM101')).version);
  expect(a!.version).not.toBe(b!.version);
});

describe('lịch sử', () => {
  test('lưu trước khi gọi flow: người, tháng, người nhận, CC, tiêu đề, nguyên văn, người bấm, giờ, kết quả', async () => {
    const s = await setup();
    let whileSending: unknown;
    s.h.lateReminderMail.beforeAnswer = () => {
      whileSending = structuredClone(s.history);
      return Promise.resolve();
    };
    await s.post(await s.seen());

    const stored = { id: '1', personnelId: 'TNM101', month: '2026-12', message: s.mails[0]!, sentBy: 'TNM020', at: NOW };
    expect(whileSending).toEqual([{ ...stored, result: 'SENDING' }]);
    expect(s.history).toEqual([{ ...stored, result: 'SENT' }]);
  });

  test('danh sách và xem trước có kết quả, giờ của lượt mới nhất trong tháng; người chưa gửi thì null', async () => {
    const s = await setup();
    s.h.lateReminderMail.answer = { result: 'FAILED', error: 'Flow trả 502' };
    await s.post(await s.seen());
    s.h.lateReminderMail.answer = { result: 'SENT' };
    s.h.clock.advance(60_000);
    const last = await sendOf(await s.post(await s.seen()));

    expect(last).toMatchObject({ result: 'SENT', at: new Date(NOW.getTime() + 60_000).toISOString() });
    expect((await s.person())!.lastSend).toEqual(last);
    expect((await s.preview()).lastSend).toEqual(last);
    expect((await s.person('TNM102'))!.lastSend).toBeNull();
  });

  test('gửi lại có chủ ý là một lượt mới; lượt cũ giữ nguyên nội dung đã gửi dù số liệu đã đổi', async () => {
    const s = await setup();
    await s.post(await s.seen());
    const [first] = structuredClone(s.history);
    await s.late('TNM101', '2026-12-09', '08:40');

    expect((await s.post(await s.seen())).status).toBe(200);

    expect(s.mails).toHaveLength(2);
    expect(s.history).toHaveLength(2);
    expect(s.history[0]).toEqual(first);
    expect(first!.message.html).not.toContain('09/12/2026');
    expect(s.history[1]!.message.html).toContain('09/12/2026');
  });
});

describe('hai lượt gửi', () => {
  test('cùng lúc cho một người: một mail, lượt sau bị 409; người khác vẫn gửi được', async () => {
    const s = await setup();
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    s.h.lateReminderMail.beforeAnswer = () => answered;
    const [seen, seenB] = [await s.seen(), await s.seen('TNM102')];

    const both = [s.post(seen), s.post(seen)];
    const refused = await Promise.race(both);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toMatch(/being sent right now/);
    expect((await s.person())!.lastSend!.result).toBe('SENDING');
    const other = s.post(seenB, 'TNM102');
    release();

    expect((await Promise.all(both)).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await other).status).toBe(200);
    expect(s.mails.map((m) => m.to).sort()).toEqual(['tnm101@tenomad.test', 'tnm102@tenomad.test']);
  });

  test('Admin thứ hai chưa thấy lượt vừa xong của Admin thứ nhất: 409, không gửi trùng', async () => {
    const s = await setup();
    const seen = await s.seen();
    await s.post(seen);

    const res = await s.post(seen, 'TNM101', 'tnm030@tenomad.test');

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/already pressed Send/);
    expect(s.mails).toHaveLength(1);
  });

  test('service dừng khi đang chờ flow: sau 2 phút là UNKNOWN, gửi lại được', async () => {
    const s = await setup();
    s.h.lateReminderMail.beforeAnswer = () => new Promise(() => undefined);
    void s.post(await s.seen());
    await expect.poll(() => s.mails.length).toBe(1);
    s.h.lateReminderMail.beforeAnswer = null;

    s.h.clock.advance(119_000);
    expect((await s.post(await s.seen())).status).toBe(409);
    s.h.clock.advance(1_000);
    expect((await s.person())!.lastSend!.result).toBe('UNKNOWN');
    expect((await s.post(await s.seen())).status).toBe(200);
    expect(s.history.map((x) => x.result)).toEqual(['UNKNOWN', 'SENT']);
  });
});
