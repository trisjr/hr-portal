import type { ViewDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { realtimeSetup, REALTIME_DAY, upnOf } from '../realtime/testing.js';
import type { Leave } from '../shared/model/leave.js';
import { addDays } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';

const ADMIN = 'TNM020';

const PUNCH = (personnelId: string) => ({
  verb: 'punch',
  personnelId,
  workDate: REALTIME_DAY,
  card: 'CHECK_IN',
  shift: 'MORNING',
  choice: 'confirm',
});

/** Service thật như `realtimeSetup`, thêm các bước Admin làm qua HTTP. */
async function setup(at = '08:20') {
  const s = await realtimeSetup(at);
  const cookie = (personnelId: string) => sessionCookie(s.service.siteDeps, upnOf(personnelId));
  /** X bấm In sáng muộn và gửi lý do: tạo đơn ân hạn, trả mã đơn. */
  const lateGrace = async (personnelId: string) => {
    const common = { personnelId, workDate: REALTIME_DAY, shift: 'MORNING' };
    await s.act(personnelId, { verb: 'punch', ...common, card: 'CHECK_IN', choice: 'confirm' });
    await s.act(personnelId, { verb: 'lateReason', ...common, reason: 'Kẹt xe' });
    const request = (await s.service.deps.requests.listInRange(REALTIME_DAY, REALTIME_DAY)).find((r) => r.personnelId === personnelId);
    if (request === undefined) throw new Error(`không tạo được đơn ân hạn cho ${personnelId}`);
    return request.requestId;
  };
  /** Admin quyết đơn `requestId` với phiên bản đang hiện trên trang chi tiết. */
  const decide = async (requestId: string, decision: 'approve' | 'pending' | 'reject') => {
    const res = await s.app.request(`/api/approvals/${encodeURIComponent(requestId)}`, { headers: { Cookie: await cookie(ADMIN) } });
    const view = (await res.json()) as ViewDto;
    if (view.kind !== 'approval') throw new Error(`Admin không xem được đơn ${requestId}`);
    const version = String(view.view.request.version);
    return s.act(ADMIN, { verb: 'decide', requestId, decision, note: '', from: 'approval', version });
  };
  /** `POST /api/actions` của `personnelId` với body có mảng (`links`), trả JSON. */
  const actJson = async (personnelId: string, body: Record<string, unknown>) =>
    s.app.request('/api/actions', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await cookie(personnelId) },
      body: JSON.stringify(body),
    });
  /** Ghi `/api/holidays` bằng phiên của Admin. */
  const holidays = async (method: 'POST' | 'PUT' | 'DELETE', body: Record<string, unknown>) =>
    s.app.request('/api/holidays', {
      method,
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await cookie(ADMIN) },
      body: JSON.stringify(body),
    });
  return { ...s, cookie, lateGrace, decide, actJson, holidays };
}

describe('GET /api/events: today khi Admin quyết đơn của người đó', () => {
  test('Admin tạm hoãn đơn ân hạn của X: stream của X nhận today, Y không', async () => {
    const { open, act, lateGrace, decide } = await setup();
    const requestId = await lateGrace('TNM001');
    const x = await open('TNM001');
    const y = await open('TNM002');
    expect((await decide(requestId, 'pending')).status).toBe(200);
    await x.waitFor();
    expect(x.signals).toContain('today');
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });

  test('Admin mở lại đơn đã quyết của X: stream của X nhận today', async () => {
    const { open, act, lateGrace, decide } = await setup();
    const requestId = await lateGrace('TNM001');
    await decide(requestId, 'reject');
    const x = await open('TNM001');
    await act(ADMIN, { verb: 'reopen', requestId, reason: 'Xem lại', version: '1' });
    await x.waitFor();
    expect(x.signals).toContain('today');
    await x.close();
  });
});

describe('GET /api/events: today khi dòng Logwork đổi', () => {
  test('X thêm, sửa, xóa dòng Logwork: mỗi lần stream của X nhận today, Y không', async () => {
    const { open, act, actJson, pg, service } = await setup('08:05');
    await pg.repos.logworkProjects.add('Phát triển');
    const x = await open('TNM001');
    const y = await open('TNM002');
    const line = { personnelId: 'TNM001', workDate: REALTIME_DAY, project: 'Phát triển', content: 'Làm trang Today', links: [] };
    const step = async (body: Record<string, unknown>) => {
      const before = x.signals.length;
      expect((await actJson('TNM001', body)).status).toBe(200);
      await x.waitFor(before + 1);
    };
    await step({ verb: 'addLogwork', ...line });
    const [added] = await service.deps.logworkEntries.listDay('TNM001', REALTIME_DAY);
    await step({ verb: 'editLogwork', ...line, lineId: added!.lineId, content: 'Sửa trang Today' });
    await step({ verb: 'deleteLogwork', personnelId: 'TNM001', workDate: REALTIME_DAY, lineId: added!.lineId });
    expect(new Set(x.signals)).toEqual(new Set(['today']));
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });
});

describe('GET /api/events: today khi Ngày lễ đổi, tới mọi kết nối', () => {
  // Ngày lễ trong tương lai: không bản ghi nào đổi, nên tín hiệu chỉ có thể đến từ việc Ngày lễ đổi.
  const AHEAD = addDays(REALTIME_DAY, 3);

  /** Đã quét lần đầu (lần quét đầu tính lại cả khoảng ngày còn mở) rồi mới mở stream của X, Y và Admin. */
  async function opened() {
    const s = await setup('08:05');
    await s.service.siteDeps.rescanLeaves();
    const streams = [await s.open('TNM001'), await s.open('TNM002'), await s.open(ADMIN)];
    const allGetToday = async () => {
      await Promise.all(streams.map((st) => st.waitFor()));
      for (const st of streams) expect(new Set(st.signals)).toEqual(new Set(['today']));
    };
    const closeAll = () => Promise.all(streams.map((st) => st.close()));
    return { ...s, allGetToday, closeAll };
  }

  test('Admin thêm Ngày lễ: mọi stream nhận today', async () => {
    const { holidays, allGetToday, closeAll } = await opened();
    expect((await holidays('POST', { from: AHEAD, to: AHEAD, name: 'Lễ thử' })).status).toBe(200);
    await allGetToday();
    await closeAll();
  });

  test('Admin đổi tên Ngày lễ: mọi stream nhận today', async () => {
    const { holidays, allGetToday, closeAll, pg, service } = await opened();
    await pg.repos.holidays.addDates([AHEAD], 'Lễ thử');
    await service.cache.refresh();
    expect((await holidays('PUT', { dates: [AHEAD], name: 'Lễ đổi tên' })).status).toBe(200);
    await allGetToday();
    await closeAll();
  });

  test('Admin xóa Ngày lễ: mọi stream nhận today', async () => {
    const { holidays, allGetToday, closeAll, pg, service } = await opened();
    await pg.repos.holidays.addDates([AHEAD], 'Lễ thử');
    await service.cache.refresh();
    expect((await holidays('DELETE', { dates: [AHEAD] })).status).toBe(200);
    await allGetToday();
    await closeAll();
  });

  // Thứ 7 của tuần, trong tương lai như `AHEAD`.
  const SATURDAY = addDays(REALTIME_DAY, 5);
  const swapWorkdays = async (s: Awaited<ReturnType<typeof opened>>, method: 'POST' | 'DELETE', body: Record<string, unknown>) =>
    s.app.request('/api/swap-workdays', {
      method,
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await s.cookie(ADMIN) },
      body: JSON.stringify(body),
    });

  test('Admin thêm Ngày làm thay: mọi stream nhận today', async () => {
    const s = await opened();
    expect((await swapWorkdays(s, 'POST', { date: SATURDAY, name: 'Làm bù' })).status).toBe(200);
    await s.allGetToday();
    await s.closeAll();
  });

  test('Admin xóa Ngày làm thay: mọi stream nhận today', async () => {
    const s = await opened();
    await s.pg.repos.swapWorkdays.addDate(SATURDAY, 'Làm bù');
    await s.service.cache.refresh();
    expect((await swapWorkdays(s, 'DELETE', { date: SATURDAY })).status).toBe(200);
    await s.allGetToday();
    await s.closeAll();
  });
});

describe('GET /api/events: today khi Nghỉ phép hôm nay đổi', () => {
  const LEAVE: Omit<Leave, 'id'> = { personnelId: 'TNM001', date: REALTIME_DAY, type: 'P', half: 'FULL_DAY' };

  // HR ghi Nghỉ phép bằng `import:hr` (tiến trình khác): service thấy ở lần làm mới cache kế tiếp (vòng 5 phút).
  test.each([
    ['thêm', async (w: { addLeave: (l: Omit<Leave, 'id'>) => Promise<unknown> }) => w.addLeave(LEAVE)],
    ['xóa', async (w: { removeLeave: (l: Omit<Leave, 'id'>) => Promise<unknown> }) => w.removeLeave(LEAVE)],
  ] as const)('HR %s Nghỉ phép hôm nay của X: làm mới cache thì stream của X nhận today, Y không', async (what, change) => {
    const { open, act, pg, service } = await setup('08:05');
    if (what === 'xóa') {
      await pg.writer.addLeave(LEAVE);
      await service.cache.refresh();
    }
    const x = await open('TNM001');
    const y = await open('TNM002');
    await change(pg.writer);
    await service.cache.refresh();
    await x.waitFor();
    expect(x.signals).toEqual(['today']);
    await act('TNM002', PUNCH('TNM002'));
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });
});
