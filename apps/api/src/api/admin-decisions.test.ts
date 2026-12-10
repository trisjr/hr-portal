import type { ActionResultDto, ApprovalListDto, TodayDto, ViewDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { createApi } from './app.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);
const MEMBER = 'tnm001@tenomad.test';
const HEAD = 'tnm010@tenomad.test';
const ADMIN_1 = 'tnm020@tenomad.test';
const ADMIN_2 = 'tnm021@tenomad.test';
const CEO = 'tnm030@tenomad.test';

/** Hệ thống trên bộ nhớ, điều khiển qua HTTP như site. */
function setup() {
  const h = createHarness({ now: vn(DAY, '08:20'), employees: FIXTURE_EMPLOYEES, ownerEmail: OWNER_EMAIL });
  const app = createApi(h.siteDeps);
  const headers = async (upn: string) => ({ Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) });
  const get = async (path: string, upn: string) => app.request(path, { headers: await headers(upn) });
  const act = async (upn: string, body: Record<string, string>) =>
    (await (await app.request('/api/actions', { method: 'POST', headers: await headers(upn), body: JSON.stringify(body) })).json()) as ActionResultDto;

  /** Người `upn` bấm In sáng lúc 08:20 (muộn 20 phút) và gửi lý do: tạo đơn ân hạn. */
  const lateGrace = async (upn: string, personnelId: string) => {
    const common = { personnelId, workDate: DAY, shift: 'MORNING' };
    await act(upn, { verb: 'punch', ...common, card: 'CHECK_IN', choice: 'confirm' });
    await act(upn, { verb: 'lateReason', ...common, reason: 'Kẹt xe' });
    const request = (await h.repos.requests.listInRange(D, D)).find((r) => r.personnelId === personnelId && r.type === 'LATE_GRACE');
    if (request === undefined) throw new Error(`không tạo được đơn ân hạn cho ${personnelId}`);
    return request.requestId;
  };

  const detail = async (requestId: string, upn: string) => {
    const res = await get(`/api/approvals/${encodeURIComponent(requestId)}`, upn);
    return res.status === 404 ? null : ((await res.json()) as ViewDto);
  };
  /** Phiên bản đơn như trang chi tiết đang hiện cho người xem. */
  const versionSeenBy = async (requestId: string, upn: string) => {
    const view = await detail(requestId, upn);
    if (view?.kind !== 'approval') throw new Error(`${upn} không xem được đơn ${requestId}`);
    return String(view.view.request.version);
  };
  const decide = async (upn: string, requestId: string, decision: 'approve' | 'pending' | 'reject', version?: string) =>
    act(upn, { verb: 'decide', requestId, decision, note: '', from: 'approval', version: version ?? (await versionSeenBy(requestId, ADMIN_1 === upn ? ADMIN_2 : ADMIN_1)) });
  const reopen = async (upn: string, requestId: string, reason: string) =>
    act(upn, { verb: 'reopen', requestId, reason, version: await versionSeenBy(requestId, upn) });
  const statusOf = async (requestId: string) => (await h.repos.requests.get(requestId))?.status;
  const json = async <T>(path: string, upn: string) => (await (await get(path, upn)).json()) as T;
  return { h, app, headers, get, json, act, lateGrace, detail, versionSeenBy, decide, reopen, statusOf };
}

const message = (r: ActionResultDto) => (r.kind === 'message' ? r.text : r.view.kind === 'notice' ? r.view.lines.join(' ') : null);

describe('Admin và CEO quyết mọi đơn ân hạn', () => {
  test('đơn của Head: cả hai Admin và CEO quyết được, chính Head thì không', async () => {
    const { lateGrace, detail, decide, statusOf } = setup();
    const id = await lateGrace(HEAD, 'TNM010');

    for (const upn of [ADMIN_1, ADMIN_2, CEO]) {
      expect(await detail(id, upn)).toMatchObject({ kind: 'approval', view: { state: { kind: 'pending' } } });
    }
    expect(await detail(id, HEAD)).toMatchObject({ kind: 'approval', view: { state: { kind: 'forbidden' } } });

    expect(message(await decide(HEAD, id, 'approve'))).toBe('You do not have permission to decide on this request.');
    expect(await statusOf(id)).toBe('Chờ duyệt');

    const res = await decide(ADMIN_2, id, 'approve');
    expect(res).toMatchObject({ kind: 'view', view: { kind: 'approval', view: { state: { kind: 'decided', status: 'Đã duyệt', decidedByName: 'Bùi Admin 2' } } } });
    expect(await statusOf(id)).toBe('Đã duyệt');
  });

  test('CEO duyệt được đơn của Member', async () => {
    const { lateGrace, decide, statusOf } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    const res = await decide(CEO, id, 'approve');
    expect(res).toMatchObject({ kind: 'view', view: { kind: 'approval', view: { state: { kind: 'decided', status: 'Đã duyệt' } } } });
    expect(await statusOf(id)).toBe('Đã duyệt');
  });

  test('đơn của Admin: chính Admin đó không quyết được, Admin kia và CEO thì được', async () => {
    const { lateGrace, detail, decide, statusOf } = setup();
    const id = await lateGrace(ADMIN_1, 'TNM020');

    expect(await detail(id, ADMIN_1)).toMatchObject({ kind: 'approval', view: { state: { kind: 'forbidden' } } });
    expect(await detail(id, CEO)).toMatchObject({ kind: 'approval', view: { state: { kind: 'pending' } } });
    expect(message(await decide(ADMIN_1, id, 'approve'))).toBe('You do not have permission to decide on this request.');
    expect(await statusOf(id)).toBe('Chờ duyệt');

    await decide(ADMIN_2, id, 'reject');
    expect(await statusOf(id)).toBe('Từ chối');
  });
});

describe('ai ghi trước thắng', () => {
  test('hai Admin quyết cùng lúc: đúng một người thắng, người kia nhận "Already decided by X at hh:mm"', async () => {
    const { h, lateGrace, versionSeenBy, decide, statusOf } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    h.clock.set(vn(DAY, '09:12'));
    const [v1, v2] = [await versionSeenBy(id, ADMIN_1), await versionSeenBy(id, ADMIN_2)];
    const [r1, r2] = await Promise.all([decide(ADMIN_1, id, 'approve', v1), decide(ADMIN_2, id, 'reject', v2)]);

    const request = await h.repos.requests.get(id);
    const winner = request?.decidedBy === 'TNM020' ? { name: 'Hoàng Admin 1', label: 'Accepted', loser: r2 } : { name: 'Bùi Admin 2', label: 'Rejected', loser: r1 };
    expect([r1, r2].filter((r) => r.kind === 'view')).toHaveLength(1);
    expect(message(winner.loser)).toBe(`Already decided by ${winner.name} at 09:12 (${winner.label}).`);
    expect(await statusOf(id)).toBe(winner.label === 'Accepted' ? 'Đã duyệt' : 'Từ chối');
    expect((await h.repos.logs.listInRange(D, D)).filter((l) => l.recordId === id)).toHaveLength(1);
  });

  test('Admin mở trang trước khi Admin kia quyết, bấm sau: bị từ chối, đơn giữ quyết định đầu', async () => {
    const { lateGrace, versionSeenBy, decide, statusOf } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    const stale = await versionSeenBy(id, ADMIN_2);
    await decide(ADMIN_1, id, 'reject');
    expect(message(await decide(ADMIN_2, id, 'approve', stale))).toBe('Already decided by Hoàng Admin 1 at 08:20 (Rejected).');
    expect(await statusOf(id)).toBe('Từ chối');
  });

  test('Pending giữ đơn mở và hiện cho Admin kia; Admin kia Accept được sau khi thấy', async () => {
    const { h, lateGrace, detail, decide, json, statusOf } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    h.clock.set(vn(DAY, '09:05'));
    await decide(ADMIN_1, id, 'pending');
    expect(await statusOf(id)).toBe('Tạm hoãn');
    expect((await json<ApprovalListDto>('/api/approvals', ADMIN_2)).items.map((i) => i.requestId)).toEqual([id]);
    expect(await detail(id, ADMIN_2)).toMatchObject({
      kind: 'approval',
      view: { state: { kind: 'pending', heldBy: { name: 'Hoàng Admin 1', at: vn(DAY, '09:05').toISOString() } } },
    });
    await decide(ADMIN_2, id, 'approve');
    expect(await h.repos.requests.get(id)).toMatchObject({ status: 'Đã duyệt', decidedBy: 'TNM021' });
  });
});

describe('mở lại đơn đã quyết', () => {
  test('không có lý do thì bị từ chối; có lý do thì đơn về mở và ghi đúng một dòng log', async () => {
    const { h, lateGrace, decide, reopen, detail, statusOf } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    await decide(ADMIN_1, id, 'approve');
    expect(await detail(id, ADMIN_2)).toMatchObject({ view: { state: { kind: 'decided', canReopen: true } } });
    expect(await detail(id, MEMBER)).toMatchObject({ view: { state: { kind: 'decided', canReopen: false } } });
    const logsOf = async () => (await h.repos.logs.listInRange(D, D)).filter((l) => l.recordId === id);
    const before = (await logsOf()).length;

    expect(message(await reopen(ADMIN_2, id, '   '))).toBe('Enter a reason to reopen this request.');
    expect(await statusOf(id)).toBe('Đã duyệt');
    expect(await logsOf()).toHaveLength(before);

    h.clock.set(vn(DAY, '10:00'));
    const res = await reopen(ADMIN_2, id, 'Nhân viên gửi thêm bằng chứng');
    expect(res).toMatchObject({ kind: 'view', view: { kind: 'approval', view: { state: { kind: 'pending', heldBy: null } } } });
    expect(await h.repos.requests.get(id)).toMatchObject({ status: 'Chờ duyệt', decidedBy: null, decidedAt: null });
    const added = (await logsOf()).slice(before);
    expect(added).toEqual([
      expect.objectContaining({
        actor: 'TNM021', subject: 'TNM001', source: 'REOPENED', field: 'Status',
        oldValue: 'Đã duyệt', newValue: 'Chờ duyệt', reason: 'Nhân viên gửi thêm bằng chứng', at: vn(DAY, '10:00'),
      }),
    ]);
  });

  test('không ai mở lại được đơn của chính mình; Head không mở lại được, CEO thì được', async () => {
    const { lateGrace, decide, reopen, statusOf, act, versionSeenBy } = setup();
    const id = await lateGrace(ADMIN_1, 'TNM020');
    await decide(ADMIN_2, id, 'reject');
    const version = await versionSeenBy(id, ADMIN_2);
    for (const upn of [ADMIN_1, HEAD]) {
      expect(message(await act(upn, { verb: 'reopen', requestId: id, reason: 'xem lại', version }))).toBe('You do not have permission to decide on this request.');
    }
    expect(await statusOf(id)).toBe('Từ chối');
    expect(message(await reopen(CEO, id, 'xem lại'))).toBeNull();
    expect(await statusOf(id)).toBe('Chờ duyệt');
  });

  test('mở lại đơn đã Accept: công tính lại, phần làm bù không còn được tính', async () => {
    const { h, lateGrace, decide, reopen, act } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    const punch = async (time: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') => {
      h.clock.set(vn(DAY, time));
      await act(MEMBER, { verb: 'punch', personnelId: 'TNM001', workDate: DAY, card, shift, choice: 'confirm' });
    };
    await punch('12:00', 'CHECK_OUT', 'MORNING');
    await punch('13:30', 'CHECK_IN', 'AFTERNOON');
    await punch('17:50', 'CHECK_OUT', 'AFTERNOON');
    await decide(ADMIN_1, id, 'approve');
    const recordOf = async () => (await h.repos.attendance.listInRange(D, D)).find((r) => r.personnelId === 'TNM001');
    expect(await recordOf()).toMatchObject({ lateMinutes: 20, shortfallMinutes: 0, isCompensated: true });

    await reopen(ADMIN_2, id, 'xem lại');
    expect(await recordOf()).toMatchObject({ lateMinutes: 20, isCompensated: false });
  });
});

describe('Nhóm Admin', () => {
  const approvalCards = (h: ReturnType<typeof setup>['h'], requestId: string) =>
    h.recorder.sent.filter((s) => s.intent.kind === 'APPROVAL' && s.intent.requestId === requestId);
  const updatesOf = (h: ReturnType<typeof setup>['h'], requestId: string) =>
    h.recorder.updates.flatMap((u) =>
      u.intent.kind === 'APPROVAL' && u.intent.requestId === requestId ? [{ target: u.target, outcome: u.intent.outcome }] : [],
    );

  test('đơn ân hạn: đúng một thẻ vào Nhóm Admin, không gửi 1-1 cho Admin nào', async () => {
    const { h, lateGrace } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    expect(approvalCards(h, id).map((s) => s.target)).toEqual([{ kind: 'adminChat' }]);
    expect(approvalCards(h, id)[0]!.intent).toMatchObject({ outcome: null });
  });

  test('sau Accept, thẻ được cập nhật với tên người xử lý và giờ', async () => {
    const { h, lateGrace, decide } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    h.clock.set(vn(DAY, '09:12'));
    await decide(ADMIN_1, id, 'approve');
    expect(updatesOf(h, id)).toEqual([
      { target: { kind: 'adminChat' }, outcome: { status: 'Accepted', by: 'Hoàng Admin 1', at: vn(DAY, '09:12') } },
    ]);
  });

  test('lượt quyết bị từ chối (đã có người quyết) không cập nhật thẻ', async () => {
    const { h, lateGrace, decide, versionSeenBy } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    const stale = await versionSeenBy(id, ADMIN_2);
    await decide(ADMIN_1, id, 'reject');
    await decide(ADMIN_2, id, 'approve', stale);
    expect(updatesOf(h, id).map((u) => u.outcome?.status)).toEqual(['Rejected']);
  });

  test('Pending, mở lại rồi quyết lại: mỗi lần là một bản cập nhật mới', async () => {
    const { h, lateGrace, decide, reopen } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    h.clock.set(vn(DAY, '09:00'));
    await decide(ADMIN_1, id, 'pending');
    h.clock.set(vn(DAY, '09:05'));
    await decide(ADMIN_2, id, 'approve');
    h.clock.set(vn(DAY, '10:00'));
    await reopen(ADMIN_2, id, 'Nhân viên gửi thêm bằng chứng');
    h.clock.set(vn(DAY, '10:30'));
    await decide(ADMIN_1, id, 'reject');
    expect(updatesOf(h, id).map((u) => u.outcome)).toEqual([
      { status: 'Pending', by: 'Hoàng Admin 1', at: vn(DAY, '09:00') },
      { status: 'Accepted', by: 'Bùi Admin 2', at: vn(DAY, '09:05') },
      { status: 'Reopened', by: 'Bùi Admin 2', at: vn(DAY, '10:00') },
      { status: 'Rejected', by: 'Hoàng Admin 1', at: vn(DAY, '10:30') },
    ]);
  });
});

describe('xuất công', () => {
  test('sheet log điều chỉnh có dòng quyết định và dòng mở lại', async () => {
    const { h, app, headers, lateGrace, decide, reopen } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    await decide(ADMIN_1, id, 'approve');
    await reopen(ADMIN_2, id, 'Sai ngày');
    const res = await app.request('/api/admin/export', { method: 'POST', headers: await headers(ADMIN_1), body: JSON.stringify({ month: '2026-12' }) });
    expect(res.status).toBe(200);
    const [bytes] = [...h.exportStore.files.values()];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes!) as unknown as ExcelJS.Buffer);
    const rows: string[][] = [];
    wb.getWorksheet('Adjustment_Log')!.eachRow((row) => {
      rows.push(Array.from({ length: 9 }, (_, i) => row.getCell(i + 1).text));
    });
    // Sheet có cả khối log và khối đơn của tháng; chỉ lấy dòng log (cột Record ID là mã đơn).
    const ofRequest = rows.filter((r) => r[4] === id);
    expect(ofRequest.map((r) => [r[1], r[2], r[3], r[5], r[6], r[7], r[8]])).toEqual([
      ['TNM020', 'TNM001', 'Admin decision', 'Status', 'Chờ duyệt', 'Đã duyệt', ''],
      ['TNM021', 'TNM001', 'Reopened', 'Status', 'Đã duyệt', 'Chờ duyệt', 'Sai ngày'],
    ]);
  });
});

describe('luật ân hạn không đổi', () => {
  /** Đơn ân hạn sáng thứ 2 được xử lý thế nào, rồi thứ 3 TNM001 lại muộn 20 phút: màn check-in hỏi gì. */
  async function tuesdayPrompt(decision: 'reject' | 'pending' | 'approve') {
    const { h, lateGrace, decide, act } = setup();
    const id = await lateGrace(MEMBER, 'TNM001');
    await decide(ADMIN_1, id, decision);
    h.clock.set(vn('2026-12-08', '08:20'));
    const res = await act(MEMBER, { verb: 'punch', personnelId: 'TNM001', workDate: '2026-12-08', card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' });
    return res.kind === 'view' && res.view.kind === 'checkIn' && res.view.view.state.kind === 'done' ? res.view.view.state.late : null;
  }

  test('đơn bị Reject không tính là đã dùng ân hạn tuần', async () => {
    expect(await tuesdayPrompt('reject')).toMatchObject({ kind: 'askReason' });
  });

  test('đơn Accept hoặc còn Pending thì tuần đã dùng ân hạn', async () => {
    expect(await tuesdayPrompt('approve')).toMatchObject({ kind: 'ineligible', why: 'WEEK_USED' });
    expect(await tuesdayPrompt('pending')).toMatchObject({ kind: 'ineligible', why: 'WEEK_USED' });
  });
});

describe('Today: Needs action', () => {
  test('Admin và CEO thấy việc còn mở (trừ việc của mình); Head không có danh sách duyệt', async () => {
    const { lateGrace, json } = setup();
    const member = await lateGrace(MEMBER, 'TNM001');
    const head = await lateGrace(HEAD, 'TNM010');
    const admin = await lateGrace(ADMIN_1, 'TNM020');
    const pendingOf = async (upn: string) => (await json<TodayDto>('/api/today', upn)).pending.map((p) => p.requestId).sort();
    expect(await pendingOf(ADMIN_1)).toEqual([member, head].sort());
    expect(await pendingOf(ADMIN_2)).toEqual([member, head, admin].sort());
    expect(await pendingOf(HEAD)).toEqual([]);
    expect(await pendingOf(CEO)).toEqual([member, head, admin].sort());
  });
});
