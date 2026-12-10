import { afterEach, describe, expect, test, vi } from 'vitest';
import { realtimeSetup, REALTIME_DAY, upnOf } from '../realtime/testing.js';
import { sessionCookie } from '../site/testing.js';

const PUNCH = (personnelId: string) => ({
  verb: 'punch',
  personnelId,
  workDate: REALTIME_DAY,
  card: 'CHECK_IN',
  shift: 'MORNING',
  choice: 'confirm',
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/events: ai mở được', () => {
  test('không phiên: 401', async () => {
    const { open } = await realtimeSetup();
    expect((await open(null)).status).toBe(401);
  });

  test('người xem không phải nhân viên (owner không có hồ sơ): 403', async () => {
    const { app, service } = await realtimeSetup();
    const res = await app.request('/api/events', { headers: { Cookie: await sessionCookie(service.siteDeps, 'owner@tenomad.com') } });
    expect(res.status).toBe(403);
  });
});

describe('GET /api/events: tín hiệu today', () => {
  test('X chấm công: stream của X nhận today, stream của Y không nhận gì', async () => {
    const { open, act } = await realtimeSetup();
    const x = await open('TNM001');
    const y = await open('TNM002');
    expect(x.status).toBe(200);
    expect((await act('TNM001', PUNCH('TNM001'))).status).toBe(200);
    await x.waitFor();
    expect(x.signals).toEqual(['today']);
    // Y tự chấm công: tín hiệu đầu tiên Y nhận là của chính Y.
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });

  test('X gửi lý do đi muộn: stream của X nhận today, Y không', async () => {
    const { open, act } = await realtimeSetup('08:20');
    const x = await open('TNM001');
    const y = await open('TNM002');
    await act('TNM001', PUNCH('TNM001'));
    await x.waitFor(1);
    const sent = await act('TNM001', { verb: 'lateReason', personnelId: 'TNM001', workDate: REALTIME_DAY, shift: 'MORNING', reason: 'Kẹt xe' });
    expect(sent.status).toBe(200);
    await x.waitFor(2);
    expect(x.signals).toEqual(['today', 'today']);
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });

  test('Admin chấm hộ X: stream của X nhận today, Y không', async () => {
    const { open, act, service } = await realtimeSetup('09:00');
    const x = await open('TNM001');
    const y = await open('TNM002');
    const proxy = { verb: 'proxy', mode: 'one', personnelId: 'TNM001', slot: 'inMorning', workDate: REALTIME_DAY, time: '08:00', reason: 'lỗi mạng sáng nay' };
    expect((await act('TNM020', proxy)).status).toBe(200);
    await x.waitFor();
    expect(x.signals).toEqual(['today']);
    expect((await service.deps.attendance.listInRange(REALTIME_DAY, REALTIME_DAY)).map((r) => r.personnelId)).toEqual(['TNM001']);
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });

  test('ghi cho người không mở stream nào: vẫn thành công, không lỗi', async () => {
    const { act, service } = await realtimeSetup();
    const res = await act('TNM001', PUNCH('TNM001'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ kind: 'view', view: { kind: 'checkIn', view: { state: { kind: 'done' } } } });
    expect(await service.deps.attendance.listInRange(REALTIME_DAY, REALTIME_DAY)).toHaveLength(1);
  });
});

describe('GET /api/events: tín hiệu attendance (Admin, CEO, Head)', () => {
  test('X chấm công: Admin, CEO và Head nhận attendance; Member khác không nhận', async () => {
    const { open, act } = await realtimeSetup();
    const admin = await open('TNM020');
    const ceo = await open('TNM030');
    const head = await open('TNM010');
    const member = await open('TNM002');
    expect((await act('TNM001', PUNCH('TNM001'))).status).toBe(200);
    await Promise.all([admin, ceo, head].map((s) => s.waitFor()));
    for (const s of [admin, ceo, head]) expect(s.signals).toEqual(['attendance']);
    // Member tự chấm công: tín hiệu đầu tiên Member nhận là today của chính mình, không có attendance.
    await act('TNM002', PUNCH('TNM002'));
    await member.waitFor();
    expect(member.signals).toEqual(['today']);
    await Promise.all([admin, ceo, head, member].map((s) => s.close()));
  });
});

describe('GET /api/events: vòng đời kết nối', () => {
  test('phiên hết hạn: stream đóng ở heartbeat kế tiếp; phiên còn hạn thì vẫn mở', async () => {
    const { open, openWithCookie, clock, service } = await realtimeSetup();
    vi.useFakeTimers({ toFake: ['setInterval'] });
    const x = await open('TNM001');
    // Phiên của Y lập sau một ngày, nên còn hạn khi phiên 7 ngày của X đã hết.
    const day = 24 * 3600 * 1000;
    const y = await openWithCookie(await sessionCookie(service.siteDeps, upnOf('TNM002'), new Date(clock.now().getTime() + day)));
    clock.set(new Date(clock.now().getTime() + 7 * day + 1000));
    await vi.advanceTimersByTimeAsync(25_000);
    await x.ended;
    expect(x.isEnded()).toBe(true);
    expect(y.isEnded()).toBe(false);
    await y.close();
  });

  test('nhân viên bị tắt: stream đóng ở heartbeat kế tiếp; người khác vẫn mở', async () => {
    const { open, setActive } = await realtimeSetup();
    vi.useFakeTimers({ toFake: ['setInterval'] });
    const x = await open('TNM001');
    const y = await open('TNM002');
    await setActive('TNM001', false);
    await vi.advanceTimersByTimeAsync(25_000);
    await x.ended;
    expect(x.isEnded()).toBe(true);
    expect(y.isEnded()).toBe(false);
    await y.close();
  });

  test('Admin bị hạ xuống Member: stream đóng ở heartbeat kế tiếp để nối lại với chủ đề mới; Admin khác vẫn mở', async () => {
    const { open, pg, service } = await realtimeSetup();
    vi.useFakeTimers({ toFake: ['setInterval'] });
    const demoted = await open('TNM020');
    const other = await open('TNM021');
    const admin = (await service.deps.employees.list()).find((e) => e.personnelId === 'TNM020')!;
    await pg.writer.upsertEmployee({ ...admin, role: 'Member' });
    await service.cache.refresh();
    await vi.advanceTimersByTimeAsync(25_000);
    await demoted.ended;
    expect(demoted.isEnded()).toBe(true);
    expect(other.isEnded()).toBe(false);
    await other.close();
  });

  test('mở kết nối thứ 11: kết nối cũ nhất bị đóng, các kết nối còn lại vẫn nhận tín hiệu', async () => {
    const { open, act } = await realtimeSetup();
    const streams = [];
    for (let i = 0; i < 11; i++) streams.push(await open('TNM001'));
    const [oldest, ...rest] = streams;
    await oldest!.ended;
    expect(rest.some((s) => s.isEnded())).toBe(false);
    await act('TNM001', PUNCH('TNM001'));
    await Promise.all(rest.map((s) => s.waitFor()));
    expect(oldest!.signals).toEqual([]);
    await Promise.all(rest.map((s) => s.close()));
  });
});

describe('GET /api/events: tín hiệu approvals (chỉ Admin)', () => {
  const LATE_REASON = { verb: 'lateReason', personnelId: 'TNM001', workDate: REALTIME_DAY, shift: 'MORNING', reason: 'Kẹt xe' };

  test('Member gửi lý do đi muộn (tạo đơn ân hạn): Admin nhận approvals, Member không', async () => {
    const { open, act } = await realtimeSetup('08:20');
    const admin = await open('TNM020');
    const member = await open('TNM001');
    await act('TNM001', PUNCH('TNM001'));
    await member.waitFor(1);
    expect((await act('TNM001', LATE_REASON)).status).toBe(200);
    await admin.waitForSignal('approvals');
    // Admin nghe cả `attendance` (bản ghi đổi khi chấm công): chỉ xét tín hiệu khác.
    expect(admin.signals.filter((s) => s !== 'attendance')).toEqual(['approvals']);
    await member.waitFor(2);
    expect(member.signals).toEqual(['today', 'today']);
    await Promise.all([admin.close(), member.close()]);
  });

  test('Admin khác quyết đơn: Admin đang mở nhận approvals', async () => {
    const { open, act, service } = await realtimeSetup('08:20');
    await act('TNM001', PUNCH('TNM001'));
    await act('TNM001', LATE_REASON);
    const [request] = await service.deps.requests.listInRange(REALTIME_DAY, REALTIME_DAY);
    const admin = await open('TNM020');
    const decide = { verb: 'decide', requestId: request!.requestId, decision: 'approve', note: '', from: 'approval', version: String(request!.version) };
    expect((await act('TNM021', decide)).status).toBe(200);
    await admin.waitForSignal('approvals');
    expect(admin.signals.filter((s) => s !== 'attendance')).toEqual(['approvals']);
    expect((await service.deps.requests.get(request!.requestId))?.status).toBe('ACCEPTED');
    await admin.close();
  });

  test('job ca vắng 08:30 tạo đơn: Admin nhận approvals, Member chỉ nhận today', async () => {
    const { open, act, clock, service } = await realtimeSetup('08:25');
    const admin = await open('TNM020');
    const member = await open('TNM002');
    clock.set(new Date(clock.now().getTime() + 6 * 60_000));
    await service.jobs.tick();
    await admin.waitForSignal('approvals');
    // Ca vắng của TNM002 báo today cho TNM002; thêm một lần ghi của chính TNM002 để chắc mọi tín hiệu đã về.
    const before = member.signals.length;
    await act('TNM002', PUNCH('TNM002'));
    await member.waitFor(before + 1);
    expect(member.signals.length).toBeGreaterThan(0);
    expect(member.signals.every((s) => s === 'today')).toBe(true);
    await Promise.all([admin.close(), member.close()]);
  });
});
