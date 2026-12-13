import { describe, expect, test } from 'vitest';
import { D, makeTestDeps, newRequest, seedRecord, vn } from './testing/fixtures.js';
import { expectView } from './testing/views.js';
import { viewOfIntent, type ViewIntent } from './views.js';

const at = (t: string) => vn('2026-12-07', t);

describe('viewOfIntent', () => {
  test('viewOfIntent dựng được cả 3 loại intent có view', async () => {
    const t = makeTestDeps(at('08:00'));
    const mp = await t.repos.requests.create(newRequest({ type: 'MISSING_PUNCH', personnelId: 'TNM001', shift: 'AFTERNOON', approver: 'TNM010' }));
    const cases: [ViewIntent, string, Date, object][] = [
      [
        { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' },
        'TNM001',
        at('08:00'),
        { kind: 'checkIn', view: { personnelId: 'TNM001', workDate: D, shift: 'MORNING', state: { kind: 'open' } } },
      ],
      [
        { kind: 'CHECK_OUT', workDate: D, shift: 'AFTERNOON' },
        'TNM001',
        at('17:30'),
        { kind: 'checkOut', view: { shift: 'AFTERNOON', state: { kind: 'open' } } },
      ],
      [
        { kind: 'APPROVAL', workDate: D, requestId: mp.requestId, outcome: null },
        'TNM010',
        at('18:30'),
        {
          kind: 'approval',
          view: { request: { type: 'MISSING_PUNCH', shift: 'AFTERNOON' }, requester: { personnelId: 'TNM001' }, state: { kind: 'pending' } },
        },
      ],
    ];
    for (const [intent, pid, now, expected] of cases) {
      expect(await viewOfIntent(t.deps, pid, intent, now), intent.kind).toMatchObject(expected);
    }
  });

  test('viewOfIntent CHECK_IN đã bấm muộn: view đã check-in hỏi lý do, không tạo đơn', async () => {
    const t = makeTestDeps(at('08:30'));
    t.rules.lateMinutes = () => 20;
    await seedRecord(t, 'TNM001', { inMorning: at('08:20') });
    const v = await viewOfIntent(t.deps, 'TNM001', { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' }, at('08:30'));
    expect(expectView(v, 'checkIn').view.state).toMatchObject({
      kind: 'done',
      inAt: at('08:20'),
      late: { kind: 'askReason', lateMinutes: 20 },
    });
    expect(await t.repos.requests.listInRange(D, D)).toEqual([]);
  });

  test('viewOfIntent APPROVAL đã quyết: hiện người quyết', async () => {
    const t = makeTestDeps(at('19:00'));
    const req = await t.repos.requests.create(
      newRequest({ type: 'MISSING_PUNCH', personnelId: 'TNM001', shift: 'AFTERNOON', status: 'ACCEPTED', approver: 'TNM010', decidedBy: 'TNM021', decidedAt: at('18:50') }),
    );
    const v = await viewOfIntent(t.deps, 'TNM010', { kind: 'APPROVAL', workDate: D, requestId: req.requestId, outcome: null }, at('19:00'));
    expect(expectView(v, 'approval').view.state).toMatchObject({
      kind: 'decided',
      status: 'ACCEPTED',
      decidedByName: 'Bùi Admin 2',
      decidedAt: at('18:50'),
    });
  });
});
