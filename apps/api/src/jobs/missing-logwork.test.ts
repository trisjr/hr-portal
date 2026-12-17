// Ngày thiếu logwork từ job cuối ngày (issue #61): thẻ vào Nhóm Admin, dòng logwork trước khi quyết thì xong việc,
// Reject là một vi phạm.
import type { ActionResultDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { createApi } from '../api/app.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { workCalendar } from '../shared/calendar.js';
import { parseLocalDate } from '../shared/time.js';
import { SiteSim } from '../../tests/uat/support.js';
import { punch, runClock, vnClock, type ClockEvent } from './testing/day.js';
import { createHarness, type Harness } from './testing/harness.js';

/** Thứ 2, cũng là GoLiveDate. */
const DAY = '2026-12-07';
const D = parseLocalDate(DAY);
const NEXT = '2026-12-08';
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };

async function setup(employees = FIXTURE_EMPLOYEES) {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D, employees });
  await h.repos.logworkCategories.add('HR Portal');
  return { h, sim: new SiteSim(h) };
}

/** Bốn mốc tự bấm đúng giờ của mỗi người trong `people`. */
const fullDays = (h: Harness, people: string[]): ClockEvent[] =>
  people.flatMap((p) => [
    { at: vn(DAY, '08:00'), run: () => punch(h, p, 'CHECK_IN', 'MORNING') },
    { at: vn(DAY, '12:00'), run: () => punch(h, p, 'CHECK_OUT', 'MORNING') },
    { at: vn(DAY, '13:30'), run: () => punch(h, p, 'CHECK_IN', 'AFTERNOON') },
    { at: vn(DAY, '17:30'), run: () => punch(h, p, 'CHECK_OUT', 'AFTERNOON') },
  ]);

/** Thẻ ngày thiếu logwork đã gửi vào Nhóm Admin: `[giờ VN, PersonnelID]`. */
async function missingCards(h: Harness) {
  const out: [string, string][] = [];
  for (const s of h.recorder.sent) {
    if (s.target.kind !== 'adminChat' || s.intent.kind !== 'APPROVAL') continue;
    const r = await h.repos.requests.get(s.intent.requestId);
    if (r?.type === 'NO_LOGWORK') out.push([vnClock(s.at).slice(0, 5), r.personnelId]);
  }
  return out.sort((a, b) => a[1].localeCompare(b[1]));
}

/** Chạy cả ngày: TNM003 bấm đủ 4 mốc, không có dòng logwork; tới 00:05 hôm sau đã có thẻ. Trả mã việc của TNM003. */
async function missedDay(h: Harness, people = ['TNM003']) {
  await runClock(h, vn(NEXT, '00:05'), fullDays(h, people));
  const r = (await h.repos.requests.listInRange(D, D)).find((q) => q.type === 'NO_LOGWORK' && q.personnelId === people[0]);
  if (!r) throw new Error('không có ngày thiếu logwork');
  return r.requestId;
}

/** Kết quả trên thẻ của việc `requestId` sau các lần cập nhật. */
const outcomesOf = (h: Harness, requestId: string) =>
  h.recorder.updates.flatMap((u) => (u.intent.kind === 'APPROVAL' && u.intent.requestId === requestId ? [u.intent.outcome] : []));

describe('job cuối ngày', () => {
  test('một thẻ cho mỗi người có ca X mà không có dòng nào; bỏ người có dòng, nghỉ P cả ngày, không phải logwork; 18:00 không gửi gì', async () => {
    const { h, sim } = await setup();
    h.repos.leaves.seed([{ personnelId: 'TNM002', date: D, type: 'P', half: 'FULL_DAY' }]);
    await runClock(h, vn(DAY, '18:30'), [
      ...fullDays(h, ['TNM001', 'TNM003', 'TNM010', 'TNM020']),
      { at: vn(DAY, '17:40'), run: () => sim.addLogworkOn('TNM001', DAY, LINE) },
    ]);
    expect(await missingCards(h)).toEqual([]);
    expect((await h.repos.requests.listInRange(D, D)).filter((r) => r.type === 'NO_LOGWORK')).toEqual([]);

    await runClock(h, vn(NEXT, '00:05'));
    // TNM011, TNM012 không bấm mốc nào: không có ca X.
    expect(await missingCards(h)).toEqual([
      ['23:59', 'TNM003'],
      ['23:59', 'TNM010'],
    ]);
  });

  test('ngày chỉ có bản nháp logwork, không có dòng: job cuối ngày vẫn tạo ngày thiếu logwork (ADR 0011)', async () => {
    const { h } = await setup();
    for (const e of fullDays(h, ['TNM003'])) {
      h.clock.set(e.at);
      await e.run();
    }
    await h.repos.logworkDrafts.add({
      personnelId: 'TNM003', createdAt: vn(DAY, '21:00'), category: LINE.category, content: LINE.content,
      links: [], detail: null, tokenId: 'token-1', requestId: 'req-1',
    });
    // Nhảy tới ngay trước slot 23:59 rồi mới tua qua slot.
    h.clock.set(vn(DAY, '23:58'));
    await runClock(h, vn(DAY, '23:59'));

    expect(await missingCards(h)).toEqual([['23:59', 'TNM003']]);
    expect((await h.repos.requests.listInRange(D, D)).filter((r) => r.type === 'NO_LOGWORK').map((r) => r.personnelId)).toEqual(['TNM003']);
  });

  test('không tự Check-out chiều, không có dòng: job cuối ngày đặt LogworkStatus Không và gửi một thẻ', async () => {
    const { h, sim } = await setup();
    await runClock(h, vn(DAY, '23:58'), fullDays(h, ['TNM003']).slice(0, 3));
    expect(await sim.record('TNM003', DAY)).toMatchObject({ outAfternoon: null, shift1Status: 'ON_TIME', logworkStatus: null });

    await runClock(h, vn(NEXT, '00:05'));
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('MISSING');
    expect(await missingCards(h)).toEqual([['23:59', 'TNM003']]);
  });

  test('ngày mọi người đều có logwork: không có thẻ nào', async () => {
    const { h, sim } = await setup();
    const people = ['TNM001', 'TNM003'];
    await runClock(h, vn(NEXT, '00:05'), [
      ...fullDays(h, people),
      ...people.map((p) => ({ at: vn(DAY, '18:40'), run: () => sim.addLogworkOn(p, DAY, LINE) })),
    ]);
    expect(await missingCards(h)).toEqual([]);
  });
});

describe('dòng logwork trước khi Admin quyết', () => {
  test('việc xong là "has logwork", thẻ cập nhật, LogworkStatus Có; Admin quyết sau đó bị báo đã xong', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:10');
    await sim.addLogworkOn('TNM003', DAY, LINE);

    expect((await h.repos.requests.get(id))?.status).toBe('HAS_LOGWORK');
    expect(outcomesOf(h, id)).toEqual([{ status: 'Has logwork', by: null, at: vn(NEXT, '09:10') }]);
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('LOGGED');
    const logs = (await h.repos.logs.listInRange(D, parseLocalDate(NEXT))).filter((l) => l.recordId === id);
    expect(logs.map((l) => [l.actor, l.source, l.oldValue, l.newValue])).toEqual([['TNM003', 'HAS_LOGWORK', 'OPEN', 'HAS_LOGWORK']]);
    const late = await sim.pressDecision('TNM020', id, 'reject');
    expect(late).toMatchObject({ kind: 'message' });
    expect((await h.repos.requests.get(id))?.status).toBe('HAS_LOGWORK');
  });
});

/** Vi phạm cả ngày của `personnelId` ngày DAY, tính trên bản ghi và đơn hiện tại bằng domain thật. */
async function dayViolations(h: Harness, personnelId: string) {
  const sim = new SiteSim(h);
  return h.rules.describeDay({
    employee: h.people.find((p) => p.personnelId === personnelId)!,
    workDate: D,
    record: await sim.record(personnelId, DAY),
    leaves: [],
    calendar: workCalendar([]),
    requests: (await h.repos.requests.listInRange(D, D)).filter((r) => r.personnelId === personnelId),
    shifts: h.config.shifts,
    goLiveDate: h.config.goLiveDate,
    now: h.clock.now(),
  }).dayViolations;
}

describe('Admin quyết', () => {
  test('Reject: một vi phạm; dòng thêm sau Reject được lưu nhưng giữ vi phạm và LogworkStatus Không', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:00');
    await sim.pressDecision('TNM020', id, 'reject');
    expect(await dayViolations(h, 'TNM003')).toEqual(['NO_LOGWORK']);

    sim.at(NEXT, '09:30');
    await sim.addLogworkOn('TNM003', DAY, LINE);
    await runClock(h, vn('2026-12-09', '00:05'));
    expect((await h.repos.logworkEntries.listDay('TNM003', D)).map((e) => e.content)).toEqual([LINE.content]);
    expect((await h.repos.requests.get(id))?.status).toBe('REJECTED');
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('MISSING');
    expect(await dayViolations(h, 'TNM003')).toEqual(['NO_LOGWORK']);
  });

  test('Accept: không có vi phạm, dòng thêm sau đó giữ trạng thái đã quyết', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:00');
    await sim.pressDecision('TNM020', id, 'approve');
    await sim.addLogworkOn('TNM003', DAY, LINE);
    expect((await h.repos.requests.get(id))?.status).toBe('ACCEPTED');
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('EXPLAINED');
    expect(await dayViolations(h, 'TNM003')).toEqual([]);
  });
});

describe('HTTP', () => {
  test('Admin không quyết được ngày thiếu logwork của chính mình; Admin kia thì được', async () => {
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM020' ? { ...e, logworkRequired: true } : e));
    const { h } = await setup(employees);
    const id = await missedDay(h, ['TNM020']);
    const app = createApi(h.siteDeps);
    const decide = async (upn: string) => {
      const version = String((await h.repos.requests.get(id))!.version);
      const headers = { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) };
      const body = JSON.stringify({ verb: 'decide', requestId: id, decision: 'reject', from: 'approval', note: '', version });
      return (await (await app.request('/api/actions', { method: 'POST', headers, body })).json()) as ActionResultDto;
    };
    expect(await decide('tnm020@tenomad.test')).toMatchObject({ kind: 'message', text: 'You do not have permission to decide on this request.' });
    expect((await h.repos.requests.get(id))?.status).toBe('OPEN');
    expect(await decide('tnm021@tenomad.test')).toMatchObject({ kind: 'view' });
    expect((await h.repos.requests.get(id))?.status).toBe('REJECTED');
  });
});

describe('mở lại', () => {
  test('mở lại sau Reject: việc về Open, một dòng log, thẻ cập nhật, LogworkStatus theo dòng thật, hết vi phạm', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:00');
    await sim.pressDecision('TNM020', id, 'reject');
    await sim.addLogworkOn('TNM003', DAY, LINE);
    const version = String((await h.repos.requests.get(id))!.version);
    await sim.press('TNM021', 'reopen', { requestId: id, reason: 'Đã có logwork', version });

    expect((await h.repos.requests.get(id))?.status).toBe('OPEN');
    expect(outcomesOf(h, id).map((o) => o?.status)).toEqual(['Rejected', 'Reopened']);
    expect((await h.repos.logs.listInRange(D, parseLocalDate(NEXT))).filter((l) => l.recordId === id).map((l) => [l.source, l.newValue])).toEqual([
      ['ADMIN_DECISION', 'REJECTED'],
      ['REOPENED', 'OPEN'],
    ]);
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('LOGGED');
    expect(await dayViolations(h, 'TNM003')).toEqual([]);
  });
});

describe('sau khi việc đã xong vì có dòng', () => {
  test('xóa hết dòng: việc mở lại để Admin quyết, thẻ cập nhật; Reject khi đó là một vi phạm', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:10');
    await sim.addLogworkOn('TNM003', DAY, LINE);
    const lineId = (await h.repos.logworkEntries.listDay('TNM003', D))[0]!.lineId;
    sim.at(NEXT, '09:20');
    await sim.deleteLogworkOn('TNM003', DAY, lineId);

    expect((await h.repos.requests.get(id))?.status).toBe('OPEN');
    expect(outcomesOf(h, id)).toEqual([
      { status: 'Has logwork', by: null, at: vn(NEXT, '09:10') },
      { status: 'Reopened', by: null, at: vn(NEXT, '09:20') },
    ]);
    await sim.pressDecision('TNM020', id, 'reject');
    expect(await dayViolations(h, 'TNM003')).toEqual(['NO_LOGWORK']);
  });
});

describe('Reject sau khi mở lại', () => {
  test('ngày đã có dòng: Reject vẫn là một vi phạm, LogworkStatus Không', async () => {
    const { h, sim } = await setup();
    const id = await missedDay(h);
    sim.at(NEXT, '09:00');
    await sim.pressDecision('TNM020', id, 'approve');
    await sim.addLogworkOn('TNM003', DAY, LINE);
    const version = String((await h.repos.requests.get(id))!.version);
    await sim.press('TNM021', 'reopen', { requestId: id, reason: 'Xem lại', version });
    await sim.pressDecision('TNM020', id, 'reject');
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('MISSING');
    expect(await dayViolations(h, 'TNM003')).toEqual(['NO_LOGWORK']);
  });
});
