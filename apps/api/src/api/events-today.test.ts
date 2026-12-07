import type { ViewDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { realtimeSetup, REALTIME_DAY, upnOf } from '../realtime/testing.js';
import { sessionCookie } from '../site/testing.js';

const ADMIN = 'TNM020';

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
  return { ...s, cookie, lateGrace, decide };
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
    await act('TNM002', { verb: 'punch', personnelId: 'TNM002', workDate: REALTIME_DAY, card: 'CHECK_IN', shift: 'Sáng', choice: 'confirm' });
    await y.waitFor();
    expect(y.signals).toEqual(['today']);
    await Promise.all([x.close(), y.close()]);
  });
});
