import { expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { RequestStatus } from '../shared/model/request.js';
import { parseLocalDate } from '../shared/time.js';
import { pendingForViewer } from './pending.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);

test('pendingForViewer: Admin và CEO thấy mọi đơn còn mở trừ đơn của mình; Head, Member không thấy gì', async () => {
  const h = createHarness({ now: vn(DAY, '09:00'), employees: FIXTURE_EMPLOYEES });
  const employee = (id: string) => h.people.find((p) => p.personnelId === id)!;
  const make = async (personnelId: string, status: RequestStatus) => {
    const r = await h.repos.requests.create({
      type: 'LATE_GRACE', personnelId, workDate: D, shift: 'MORNING', reason: 'x', note: null,
      status: 'Chờ duyệt', approver: 'TNM010', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    await h.repos.requests.mutate(r.requestId, (c) => ({ ...c, status }));
    return r.requestId;
  };
  const open = await make('TNM001', 'Chờ duyệt');
  const held = await make('TNM010', 'Tạm hoãn');
  await make('TNM002', 'Đã duyệt');
  const own = await make('TNM020', 'Chờ duyệt');
  const ids = async (id: string) => (await pendingForViewer(h.siteDeps, employee(id), D)).map((p) => p.request.requestId).sort();
  expect(await ids('TNM020')).toEqual([open, held].sort());
  expect(await ids('TNM021')).toEqual([open, held, own].sort());
  expect(await ids('TNM030')).toEqual([open, held, own].sort());
  for (const id of ['TNM010', 'TNM001']) expect(await ids(id)).toEqual([]);
});
