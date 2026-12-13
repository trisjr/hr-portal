import { describe, expect, test } from 'vitest';
import { requestIdOf } from '../shared/model/request.js';
import { parseLocalDate } from '../shared/time.js';
import { notice } from './deps.js';
import { routeAction } from './router.js';
import {
  D,
  messageOf,
  makeTestDeps,
  newRequest,
  recordOf,
  recordsOn,
  seedRecord,
  vn,
  type TestDeps,
} from './testing/fixtures.js';

const at = (t: string) => vn('2026-12-07', t);

const route = (t: TestDeps, who: string, verb: string, data: Record<string, unknown>) =>
  routeAction(t.deps, { actor: t.employee(who), verb, data });

const checkIn = { personnelId: 'TNM001', workDate: '2026-12-07', card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' };

describe('routeAction', () => {
  test('routeAction: data của người khác thì từ chối, không ghi', async () => {
    const t = makeTestDeps(at('08:05'));
    expect(await route(t, 'TNM002', 'punch', checkIn)).toEqual(notice('This card does not belong to you.'));
    expect(await recordsOn(t)).toEqual([]);
    expect(await t.repos.attendance.listInRange(parseLocalDate('2026-12-01'), parseLocalDate('2026-12-31'))).toEqual([]);
  });

  test('routeAction: data sai schema trả Thẻ không hợp lệ', async () => {
    const t = makeTestDeps(at('08:05'));
    expect(messageOf(await route(t, 'TNM001', 'punch', { ...checkIn, workDate: '07/12/2026' }))).toContain('This card is invalid');
    expect(await recordsOn(t)).toEqual([]);
  });

  describe('routeAction chuyển đúng handler cho mỗi verb', () => {
    test('punch', async () => {
      const t = makeTestDeps(at('08:05'));
      await route(t, 'TNM001', 'punch', checkIn);
      expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:05'));
    });

    test('lateReason', async () => {
      const t = makeTestDeps(at('08:25'));
      t.rules.lateMinutes = () => 20;
      await seedRecord(t, 'TNM001', { inMorning: at('08:20') });
      await route(t, 'TNM001', 'lateReason', { personnelId: 'TNM001', workDate: '2026-12-07', shift: 'MORNING', reason: 'kẹt xe' });
      expect(await t.repos.requests.get(requestIdOf('LATE_GRACE', D, 'TNM001', 'MORNING'))).not.toBeNull();
    });

    test('decide', async () => {
      const t = makeTestDeps(at('19:00'));
      const req = await t.repos.requests.create(newRequest({ type: 'NO_LOGWORK', personnelId: 'TNM001', approver: 'TNM010' }));
      await route(t, 'TNM020', 'decide', { requestId: req.requestId, decision: 'reject', from: 'approval', version: '0' });
      expect((await t.repos.requests.get(req.requestId))?.status).toBe('REJECTED');
    });

    test('proxy: personnelId là người được chấm hộ, không phải người bấm', async () => {
      const t = makeTestDeps(at('15:00'));
      await route(t, 'TNM020', 'proxy', {
        mode: 'one',
        personnelId: 'TNM001',
        slot: 'inMorning',
        workDate: '2026-12-07',
        time: '08:00',
        reason: 'lỗi mạng',
      });
      expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:00'));
    });
  });
});

describe('routeAction: người không có quyền', () => {
  test('Member bấm Duyệt: bị từ chối riêng, đơn không đổi', async () => {
    const t = makeTestDeps(at('18:30'));
    const req = await t.repos.requests.create(newRequest({ type: 'MISSING_PUNCH', personnelId: 'TNM001', shift: 'AFTERNOON', approver: 'TNM010' }));
    const data = { requestId: req.requestId, decision: 'approve', from: 'approval', version: '0' };
    const member = await route(t, 'TNM002', 'decide', data);
    expect(messageOf(member)).toBe('You do not have permission to decide on this request.');
    expect((await t.repos.requests.get(req.requestId))?.status).toBe('OPEN');
  });

  test('Member bấm /chamcongho: kết quả message, không ghi', async () => {
    const t = makeTestDeps(at('15:00'));
    const res = await route(t, 'TNM001', 'proxy', {
      mode: 'one',
      personnelId: 'TNM001',
      slot: 'inMorning',
      workDate: '2026-12-07',
      time: '08:00',
      reason: 'x',
    });
    expect(messageOf(res)).toBe('Only Admin and CEO can access the Proxy punch page.');
    expect(await recordsOn(t)).toEqual([]);
  });
});
