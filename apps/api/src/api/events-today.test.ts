import type { ViewDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { realtimeSetup, REALTIME_DAY, upnOf } from '../realtime/testing.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';

const ADMIN = 'TNM020';

const PUNCH = (personnelId: string) => ({
  verb: 'punch',
  personnelId,
  workDate: REALTIME_DAY,
  card: 'CHECK_IN',
  shift: 'Sáng',
  choice: 'confirm',
});

/** Service thật như `realtimeSetup`, thêm các bước Admin làm qua HTTP. */
async function setup(at = '08:20') {
  const s = await realtimeSetup(at);
  const cookie = (personnelId: string) => sessionCookie(s.service.siteDeps, upnOf(personnelId));
  /** X bấm In sáng muộn và gửi lý do: tạo đơn ân hạn, trả mã đơn. */
  const lateGrace = async (personnelId: string) => {
    const common = { personnelId, workDate: REALTIME_DAY, shift: 'Sáng' };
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
  return { ...s, cookie, lateGrace, decide, actJson };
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
});

describe('GET /api/events: today khi dòng Logwork đổi', () => {
  test('X thêm, sửa, xóa dòng Logwork: mỗi lần stream của X nhận today, Y không', async () => {
    const { open, act, actJson, pg, service } = await setup('08:05');
    await pg.repos.logworkCategories.add('Phát triển');
    const x = await open('TNM001');
    const y = await open('TNM002');
    const line = { personnelId: 'TNM001', workDate: REALTIME_DAY, category: 'Phát triển', content: 'Làm trang Today', links: [] };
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
