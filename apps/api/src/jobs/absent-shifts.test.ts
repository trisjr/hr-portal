// Ca vắng lúc 08:30 và 14:00 (issue #36): thẻ vào Nhóm Admin, tin gộp cho Head, quyết định của Admin.
import type { ActionResultDto, TodayDto, ViewDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { createApi } from '../api/app.js';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { punch, runClock } from './testing/day.js';
import { createHarness, type Harness } from './testing/harness.js';

const DAY = '2026-12-07';
const D = parseLocalDate(DAY);

/** Thẻ ca vắng đã gửi vào Nhóm Admin: `[giờ VN, PersonnelID, ca]`. */
const absentCards = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ABSENT_SHIFT' && s.target.kind === 'adminChat'
      ? [[vnTime(s.at), s.intent.personnelId, s.intent.shift] as const]
      : [],
  );
const vnTime = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(11, 16);

describe('ca vắng 08:30', () => {
  test('mỗi người phải chấm công chưa có In sáng nhận một thẻ; bỏ người nghỉ P/KL và CEO', async () => {
    const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D });
    h.repos.leaves.seed([
      { personnelId: 'TNM002', date: D, type: 'P', half: 'MORNING' },
      { personnelId: 'TNM021', date: D, type: 'KL', half: 'FULL_DAY' },
    ]);
    await runClock(h, vn(DAY, '09:00'), [
      { at: vn(DAY, '08:02'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'MORNING') },
      { at: vn(DAY, '08:10'), run: () => punch(h, 'TNM010', 'CHECK_IN', 'MORNING') },
    ]);
    expect(absentCards(h)).toEqual([
      ['08:30', 'TNM003', 'MORNING'],
      ['08:30', 'TNM011', 'MORNING'],
      ['08:30', 'TNM012', 'MORNING'],
      ['08:30', 'TNM020', 'MORNING'],
    ]);
  });

  test('ngày lễ: không có thẻ ca vắng nào', async () => {
    const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D });
    h.repos.holidays.seed([{ date: D, name: 'Lễ' }]);
    await runClock(h, vn(DAY, '15:00'));
    expect(absentCards(h)).toEqual([]);
  });
});

/** Tin gộp đã gửi cho Head: `[giờ VN, Head, ca, tên]`. */
const digests = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ABSENT_DIGEST' && s.target.kind === 'person'
      ? [[vnTime(s.at), s.target.personnelId, s.intent.shift, s.intent.names] as const]
      : [],
  );

const ADMIN_1 = 'tnm020@tenomad.test';
const ADMIN_2 = 'tnm021@tenomad.test';

/** Harness điều khiển qua HTTP như site, bắt đầu 07:55 Thứ 2. */
function setup() {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D, ownerEmail: OWNER_EMAIL });
  const app = createApi(h.siteDeps);
  const headers = async (upn: string) => ({ Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(h.siteDeps, upn) });
  const act = async (upn: string, body: Record<string, string>) =>
    (await (await app.request('/api/actions', { method: 'POST', headers: await headers(upn), body: JSON.stringify(body) })).json()) as ActionResultDto;
  const detail = async (requestId: string, upn: string) => {
    const res = await app.request(`/api/approvals/${encodeURIComponent(requestId)}`, { headers: await headers(upn) });
    return res.status === 404 ? null : ((await res.json()) as ViewDto);
  };
  /** Mã ca vắng của `personnelId` ở ca `shift` hôm nay. */
  const absentId = async (personnelId: string, shift: 'MORNING' | 'AFTERNOON') => {
    const r = (await h.repos.requests.listInRange(D, D)).find((q) => q.type === 'ABSENT_SHIFT' && q.personnelId === personnelId && q.shift === shift);
    if (!r) throw new Error(`không có ca vắng ${personnelId} ${shift}`);
    return r.requestId;
  };
  const decideAbsence = async (
    upn: string,
    requestId: string,
    decision: 'P' | 'KL' | 'Ro' | 'pending',
    o: { fullDay?: boolean; ruleBreach?: boolean } = {},
  ) => {
    const version = String((await h.repos.requests.get(requestId))!.version);
    return act(upn, {
      verb: 'decideAbsence',
      requestId,
      decision,
      fullDay: String(o.fullDay ?? false),
      ruleBreach: String(o.ruleBreach ?? false),
      version,
    });
  };
  return { h, app, headers, act, detail, absentId, decideAbsence };
}

const message = (r: ActionResultDto) => (r.kind === 'message' ? r.text : null);

describe('tin gộp cho Head', () => {
  test('mỗi Head nhận đúng một tin mỗi lần kiểm, chỉ người trong Unit mình', async () => {
    const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D });
    const inAt = (p: string, t: string, shift: 'MORNING' | 'AFTERNOON') => ({ at: vn(DAY, t), run: () => punch(h, p, 'CHECK_IN', shift) });
    await runClock(h, vn(DAY, '15:00'), [
      inAt('TNM010', '08:01', 'MORNING'),
      inAt('TNM011', '08:01', 'MORNING'),
      inAt('TNM012', '08:01', 'MORNING'),
      inAt('TNM001', '13:31', 'AFTERNOON'),
      inAt('TNM003', '13:31', 'AFTERNOON'),
      inAt('TNM010', '13:31', 'AFTERNOON'),
      inAt('TNM011', '13:31', 'AFTERNOON'),
    ]);
    expect(digests(h)).toEqual([
      ['08:30', 'TNM010', 'MORNING', ['Nguyễn Văn A']],
      ['08:30', 'TNM011', 'MORNING', ['Lê Văn C']],
      ['08:30', 'TNM012', 'MORNING', ['Lê Văn C']],
      ['14:00', 'TNM011', 'AFTERNOON', ['Đỗ Head Pixel 2']],
      ['14:00', 'TNM012', 'AFTERNOON', ['Đỗ Head Pixel 2']],
    ]);
  });
});

describe('Full day', () => {
  test('P "Full day" lúc sáng: không có thẻ 14:00 và không có trong tin gộp 14:00', async () => {
    const { h, absentId, decideAbsence } = setup();
    await runClock(h, vn(DAY, '09:00'));
    expect(await decideAbsence(ADMIN_1, await absentId('TNM001', 'MORNING'), 'P', { fullDay: true })).toMatchObject({ kind: 'view' });
    await runClock(h, vn(DAY, '14:30'));
    const pm = absentCards(h).filter(([, , shift]) => shift === 'AFTERNOON').map(([, who]) => who);
    expect(pm).not.toContain('TNM001');
    expect(pm).toContain('TNM003');
    expect(digests(h).filter(([t]) => t === '14:00').flatMap(([, , , names]) => names)).not.toContain('Nguyễn Văn A');
    const pmCheckIn = h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN' && s.intent.shift === 'AFTERNOON');
    expect(pmCheckIn.map((s) => s.target)).not.toContainEqual({ kind: 'person', personnelId: 'TNM001' });
    expect(pmCheckIn.map((s) => s.target)).toContainEqual({ kind: 'person', personnelId: 'TNM003' });
  });
});

describe('mốc In tự bấm thắng ca vắng', () => {
  test('bấm In 08:40 sau thẻ: thẻ thành "Checked in at 08:40", hết nút quyết, P trước đó bị hủy và ghi log', async () => {
    const { h, absentId, decideAbsence, detail } = setup();
    await runClock(h, vn(DAY, '08:35'));
    const id = await absentId('TNM001', 'MORNING');
    await decideAbsence(ADMIN_1, id, 'P');
    h.clock.set(vn(DAY, '08:40'));
    await punch(h, 'TNM001', 'CHECK_IN', 'MORNING');

    const updates = h.recorder.updates.flatMap((u) => (u.intent.kind === 'ABSENT_SHIFT' && u.intent.requestId === id ? [u.intent.outcome] : []));
    expect(updates.at(-1)).toEqual({ status: 'Checked in', by: null, at: vn(DAY, '08:40') });
    expect(await detail(id, ADMIN_2)).toMatchObject({ kind: 'approval', view: { state: { kind: 'decided', status: 'CANCELLED', canReopen: false } } });
    expect(message(await decideAbsence(ADMIN_2, id, 'KL'))).toBe('Nguyễn Văn A checked in at 08:40; this absent shift is closed.');
    const logs = (await h.repos.logs.listInRange(D, D)).filter((l) => l.recordId === id);
    expect(logs.at(-1)).toMatchObject({ actor: 'TNM001', subject: 'TNM001', source: 'ABSENCE_CANCELLED', oldValue: 'ACCEPTED (P)', newValue: 'CANCELLED' });
  });
});

describe('xuất công nháp', () => {
  test('ca vắng chưa quyết hiện Pending, ca vắng đã quyết P hiện P', async () => {
    const { h, app, headers, absentId, decideAbsence } = setup();
    const inAt = (p: string, t: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: 'MORNING' | 'AFTERNOON') => ({ at: vn(DAY, t), run: () => punch(h, p, card, shift) });
    await runClock(h, vn(DAY, '09:00'));
    await decideAbsence(ADMIN_1, await absentId('TNM011', 'MORNING'), 'P');
    await runClock(h, vn(DAY, '18:10'), [
      ...(['TNM003', 'TNM011'] as const).flatMap((p) => [inAt(p, '13:31', 'CHECK_IN', 'AFTERNOON'), inAt(p, '17:35', 'CHECK_OUT', 'AFTERNOON')]),
    ]);
    const res = await app.request('/api/admin/export', { method: 'POST', headers: await headers(ADMIN_2), body: JSON.stringify({ month: '2026-12' }) });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from([...h.exportStore.files.values()].at(-1)!) as unknown as ExcelJS.Buffer);
    const codesOf = (personnelId: string) => {
      const sheet = wb.getWorksheet('Monthly_Detail')!;
      let codes: string[] = [];
      sheet.eachRow((row) => {
        if (row.getCell(1).text !== personnelId) return;
        codes = Array.from({ length: row.cellCount - 3 }, (_, i) => row.getCell(i + 4).text).filter((c) => c !== '' && c !== '—');
      });
      return codes;
    };
    expect(codesOf('TNM003')).toEqual(['Pending', 'X']);
    expect(codesOf('TNM011')).toEqual(['P', 'X']);
  });
});

describe('HTTP: tự quyết', () => {
  test('Admin không quyết được ca vắng của chính mình; Admin kia thì được', async () => {
    const { h, absentId, decideAbsence } = setup();
    await runClock(h, vn(DAY, '08:35'));
    const id = await absentId('TNM020', 'MORNING');
    expect(message(await decideAbsence(ADMIN_1, id, 'P'))).toBe('You do not have permission to decide on this request.');
    expect((await h.repos.requests.get(id))?.status).toBe('OPEN');
    expect(await decideAbsence(ADMIN_2, id, 'P')).toMatchObject({ kind: 'view' });
    expect((await h.repos.requests.get(id))?.status).toBe('ACCEPTED');
  });
});

describe('Today sau khi Admin quyết ca vắng', () => {
  test('P "Full day" là nghỉ cả ngày, KL ca sáng là nghỉ ca sáng; Vắng không phép vẫn có khối chấm công', async () => {
    const { h, app, headers, absentId, decideAbsence } = setup();
    await runClock(h, vn(DAY, '09:00'));
    await decideAbsence(ADMIN_1, await absentId('TNM001', 'MORNING'), 'P', { fullDay: true });
    await decideAbsence(ADMIN_1, await absentId('TNM003', 'MORNING'), 'KL');
    await decideAbsence(ADMIN_1, await absentId('TNM011', 'MORNING'), 'Ro');
    const today = async (personnelId: string) =>
      (await (await app.request('/api/today', { headers: await headers(`${personnelId.toLowerCase()}@tenomad.test`) })).json()) as TodayDto;
    const shiftsOf = (t: TodayDto) => t.punches.map((p) => (p.view.kind === 'checkIn' || p.view.kind === 'checkOut' ? `${p.view.kind} ${p.view.view.shift}` : p.view.kind));

    const fullDay = await today('TNM001');
    expect(fullDay).toMatchObject({ dayOff: { kind: 'leave', type: 'P' }, shiftsOnLeave: [], punches: [] });

    const morningKl = await today('TNM003');
    expect(morningKl).toMatchObject({ dayOff: null, shiftsOnLeave: [{ shift: 'MORNING', type: 'KL' }] });
    expect(shiftsOf(morningKl)).toEqual(['checkIn AFTERNOON', 'checkOut AFTERNOON']);

    const ro = await today('TNM011');
    expect(ro).toMatchObject({ dayOff: null, shiftsOnLeave: [] });
    expect(shiftsOf(ro)).toEqual(['checkIn MORNING', 'checkOut MORNING', 'checkIn AFTERNOON', 'checkOut AFTERNOON']);
  });
});
