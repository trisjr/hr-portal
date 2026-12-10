import { describe, expect, test } from 'vitest';
import { requestIdOf } from '../shared/model/request.js';
import { D, makeTestDeps, OWNER_EMAIL, vn } from './testing/fixtures.js';
import { submitRequest, type RequestDraft } from './requests.js';

const NOW = vn('2026-12-08', '09:00');

const draft = (patch: Partial<RequestDraft> = {}): RequestDraft => ({
  type: 'MISSING_PUNCH',
  workDate: D,
  shift: 'AFTERNOON',
  reason: 'Quên bấm',
  note: null,
  submitDeadline: null,
  ...patch,
});

describe('submitRequest', () => {
  test('đơn mới gửi APPROVAL vào Nhóm Admin, không gửi 1-1 cho Admin hay Head của Unit', async () => {
    const t = makeTestDeps(NOW);
    const { request, created } = await submitRequest(t.deps, { requester: t.employee('TNM001'), draft: draft(), now: NOW });
    expect(created).toBe(true);
    expect(request).toMatchObject({ status: 'Chờ duyệt', approver: 'TNM020', personnelId: 'TNM001', version: 0 });
    expect(t.cards.sent).toHaveLength(1);
    expect(t.cards.sent[0]!.target).toEqual({ kind: 'adminChat' });
    expect(t.cards.sent[0]!.intent).toEqual({ kind: 'APPROVAL', workDate: D, requestId: request.requestId, outcome: null });
  });

  test('đơn trùng mã không gửi lại thẻ', async () => {
    const t = makeTestDeps(NOW);
    await submitRequest(t.deps, { requester: t.employee('TNM001'), draft: draft(), now: NOW });
    const again = await submitRequest(t.deps, { requester: t.employee('TNM001'), draft: draft({ reason: 'khác' }), now: NOW });
    expect(again.created).toBe(false);
    expect(again.request.reason).toBe('Quên bấm');
    expect(t.cards.sent).toHaveLength(1);
  });

  test('không còn Admin lẫn CEO nào quyết được thì tạo đơn approver null, cảnh báo owner và vẫn gửi thẻ vào Nhóm Admin', async () => {
    const t = makeTestDeps(NOW);
    for (const id of ['TNM020', 'TNM021', 'TNM030']) t.repos.employees.update(t.employee(id).id, { active: false });
    const { request } = await submitRequest(t.deps, {
      requester: t.employee('TNM001'),
      draft: draft({ type: 'LATE_GRACE', shift: 'MORNING' }),
      now: NOW,
    });
    expect(request.approver).toBeNull();
    expect(await t.repos.requests.get(request.requestId)).not.toBeNull();
    // Không còn Admin hay CEO Active: cảnh báo chỉ owner nhận; thẻ duyệt vẫn vào Nhóm Admin.
    expect(t.cards.sent.map((s) => [s.target, s.intent.kind])).toEqual([
      [{ kind: 'email', email: OWNER_EMAIL }, 'ADMIN_ALERT'],
      [{ kind: 'adminChat' }, 'APPROVAL'],
    ]);
  });

  test('gửi thẻ duyệt lỗi thì đơn vẫn tạo và cảnh báo Admin', async () => {
    const t = makeTestDeps(NOW);
    t.cards.failFor({ kind: 'adminChat' });
    const { request } = await submitRequest(t.deps, { requester: t.employee('TNM001'), draft: draft(), now: NOW });
    expect(await t.repos.requests.get(requestIdOf('MISSING_PUNCH', D, 'TNM001', 'AFTERNOON'))).not.toBeNull();
    expect(request.approver).toBe('TNM020');
    // Cảnh báo đi 1-1 cho hai Admin, CEO và owner.
    expect(t.cards.sent.map((s) => s.intent.kind)).toEqual(['ADMIN_ALERT', 'ADMIN_ALERT', 'ADMIN_ALERT', 'ADMIN_ALERT']);
    expect(t.logger.lines.some((l) => l.startsWith('ERROR'))).toBe(true);
  });
});
