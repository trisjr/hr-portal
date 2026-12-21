import { describe, expect, test } from 'vitest';
import { recordIdOf } from '../../shared/model/attendance.js';
import { requestIdOf } from '../../shared/model/request.js';
import { parseLocalDate, parseLocalTime } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { D, makeTestDeps, newRequest, recordOf, recordsOn, seedRecord, vn, type TestDeps } from '../testing/fixtures.js';
import { expectView } from '../testing/views.js';
import { submitProxy } from './proxy.js';

type Proxy = Extract<ActionData, { verb: 'proxy' }>;
const NOW = vn('2026-12-07', '15:00');
const at = (t: string) => vn('2026-12-07', t);

const proxy = (patch: Partial<Proxy> = {}): Proxy => ({
  verb: 'proxy',
  mode: 'one',
  personnelId: 'TNM001',
  slot: 'inMorning',
  workDate: D,
  time: parseLocalTime('08:00'),
  reason: 'lỗi mạng sáng nay',
  ...patch,
});

const submit = (t: TestDeps, a: Proxy, who = 'TNM020') => submitProxy(t.deps, t.employee(who), a);
const logs = (t: TestDeps) => t.repos.logs.listInRange(D, D);

/** Toàn bộ chữ của view `notice` (tiêu đề và các dòng). */
const noticeText = (result: Awaited<ReturnType<typeof submit>>) => {
  const n = expectView(result, 'notice');
  return [n.title, ...n.lines].join('\n');
};

/** Chỉ giữ 3 người phải chấm công: TNM001, TNM002, TNM003, để đếm dễ. */
function onlyThreeMembers(t: TestDeps) {
  for (const id of ['TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']) {
    t.repos.employees.update(t.employee(id).id, { attendanceRequired: false });
  }
}

describe('/chamcongho', () => {
  for (const who of ['TNM001', 'TNM010']) {
    test(`/chamcongho: ${who === 'TNM001' ? 'Member' : 'Head'} bị từ chối`, async () => {
      const t = makeTestDeps(NOW);
      expect((await submit(t, proxy(), who)).kind).toBe('message');
      expect((await submit(t, proxy({ mode: 'all', personnelId: null }), who)).kind).toBe('message');
      expect(await recordsOn(t)).toEqual([]);
      expect(await logs(t)).toEqual([]);
    });
  }

  test('/chamcongho: thiếu lý do bị từ chối', async () => {
    const t = makeTestDeps(NOW);
    expect(await submit(t, proxy({ reason: '' }))).toMatchObject({ kind: 'message', text: 'Reason is required.' });
    expect(await recordsOn(t)).toEqual([]);
  });

  test('lý do chỉ có khoảng trắng bị từ chối', async () => {
    const t = makeTestDeps(NOW);
    expect((await submit(t, proxy({ reason: '   ' }))).kind).toBe('message');
    expect(await recordsOn(t)).toEqual([]);
  });

  test('ngày tương lai bị từ chối', async () => {
    const t = makeTestDeps(NOW);
    expect((await submit(t, proxy({ workDate: parseLocalDate('2026-12-08') }))).kind).toBe('message');
    expect(await t.repos.attendance.listInRange(D, parseLocalDate('2026-12-31'))).toEqual([]);
  });

  test('tháng đã chốt (10:30 ngày 1 tháng sau): 1 nhân viên bị từ chối, không ghi gì; 10:29 vẫn ghi được', async () => {
    const nov = parseLocalDate('2026-11-30');
    const closed = makeTestDeps(vn('2026-12-01', '10:30'));
    const before = await seedRecord(closed, 'TNM001', { inMorning: vn('2026-11-30', '08:40') }, nov);
    expect(await submit(closed, proxy({ workDate: nov }))).toMatchObject({
      kind: 'message',
      text: 'This month is closed. Proxy punches can no longer be recorded.',
    });
    expect(await recordOf(closed, 'TNM001', nov)).toEqual(before);
    expect(await closed.repos.logs.listInRange(nov, nov)).toEqual([]);

    const open = makeTestDeps(vn('2026-12-01', '10:29'));
    await submit(open, proxy({ workDate: nov }));
    expect((await recordOf(open, 'TNM001', nov))?.inMorning).toEqual(vn('2026-11-30', '08:00'));
  });

  test('tháng đã chốt: toàn bộ công ty bị từ chối, không ai có mốc mới', async () => {
    const nov = parseLocalDate('2026-11-30');
    const t = makeTestDeps(vn('2026-12-01', '10:30'));
    onlyThreeMembers(t);
    expect(await submit(t, proxy({ mode: 'all', personnelId: null, workDate: nov }))).toMatchObject({
      kind: 'message',
      text: 'This month is closed. Proxy punches can no longer be recorded.',
    });
    expect(await recordsOn(t, nov)).toEqual([]);
    expect(await t.repos.logs.listInRange(nov, nov)).toEqual([]);
  });

  test('tháng đã chốt: In chấm hộ bị từ chối thì ca vắng của ca đó giữ nguyên Chờ', async () => {
    const nov = parseLocalDate('2026-11-30');
    const t = makeTestDeps(vn('2026-12-01', '10:30'));
    const id = requestIdOf('ABSENT_SHIFT', nov, 'TNM001', 'MORNING');
    await t.repos.requests.create(newRequest({ type: 'ABSENT_SHIFT', personnelId: 'TNM001', workDate: nov, shift: 'MORNING', reason: '' }));
    await submit(t, proxy({ workDate: nov }));
    expect(await t.repos.requests.get(id)).toMatchObject({ status: 'OPEN', absence: null });
    expect(t.cards.updates).toEqual([]);
  });

  test('1 nhân viên ghi đè mốc đã có', async () => {
    const t = makeTestDeps(NOW);
    await seedRecord(t, 'TNM001', { inMorning: at('08:40'), sourceAudit: ['SELF'] });
    const result = await submit(t, proxy());
    const r = await recordOf(t, 'TNM001');
    expect(r?.inMorning).toEqual(at('08:00'));
    expect(r?.sourceAudit).toEqual(['SELF', 'ADMIN_PROXY']);
    expect(noticeText(result)).toContain('Recorded Morning In at 08:00');
  });

  test('/chamcongho 1 nhân viên: 1 dòng có giá trị cũ', async () => {
    const t = makeTestDeps(NOW);
    await seedRecord(t, 'TNM001', { inMorning: at('08:40') });
    await submit(t, proxy());
    const rows = await logs(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor: 'TNM020',
      subject: 'TNM001',
      source: 'ADMIN_PROXY',
      field: 'InMorning',
      oldValue: at('08:40').toISOString(),
      newValue: at('08:00').toISOString(),
      reason: 'lỗi mạng sáng nay',
      at: NOW,
    });
  });

  test('1 nhân viên dùng được ngày cuối tuần', async () => {
    const t = makeTestDeps(vn('2026-12-13', '10:00'));
    const sat = parseLocalDate('2026-12-12');
    await submit(t, proxy({ workDate: sat, slot: 'outAfternoon', time: parseLocalTime('12:00') }));
    expect((await recordOf(t, 'TNM001', sat))?.outAfternoon).toEqual(vn('2026-12-12', '12:00'));
  });

  test('toàn bộ công ty chỉ điền mốc trống', async () => {
    const t = makeTestDeps(NOW);
    onlyThreeMembers(t);
    await seedRecord(t, 'TNM001', { inMorning: at('08:10') });
    t.repos.leaves.seed([{ personnelId: 'TNM003', date: D, type: 'P', half: 'MORNING' }]);
    const result = await submit(t, proxy({ mode: 'all', personnelId: null }));
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:10'));
    expect((await recordOf(t, 'TNM002'))?.inMorning).toEqual(at('08:00'));
    expect(await recordOf(t, 'TNM003')).toBeNull();
    const rows = await logs(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ subject: 'TNM002', oldValue: null });
    const text = noticeText(result);
    expect(text).toContain('Recorded: 1 people.');
    expect(text).toContain('Skipped (already punched): 1 people.');
    expect(text).toContain('Skipped (on leave): 1 people.');
  });

  test('toàn bộ công ty: 1 người ghi lỗi không chặn người khác, bảng tổng hợp liệt kê người lỗi', async () => {
    const t = makeTestDeps(NOW);
    onlyThreeMembers(t);
    await seedRecord(t, 'TNM003', { inMorning: at('08:10') });
    const inner = t.repos.attendance;
    t.deps.attendance = {
      get: (id) => inner.get(id),
      listInRange: (from, to) => inner.listInRange(from, to),
      mutate: (id, fn) => (id === recordIdOf(D, 'TNM002') ? Promise.reject(new Error('SharePoint 503')) : inner.mutate(id, fn)),
    };
    const result = await submit(t, proxy({ mode: 'all', personnelId: null }));
    expect((await recordOf(t, 'TNM001'))?.inMorning).toEqual(at('08:00'));
    expect(await recordOf(t, 'TNM002')).toBeNull();
    expect((await recordOf(t, 'TNM003'))?.inMorning).toEqual(at('08:10'));
    const text = noticeText(result);
    expect(text).toContain('Recorded: 1 people.');
    expect(text).toContain('Skipped (already punched): 1 people.');
    expect(text).toContain('Failed to record: 1 people: Trần Thị B (TNM002)');
    expect(t.logger.lines.some((l) => l.startsWith('ERROR Chấm công hộ lỗi') && l.includes('TNM002'))).toBe(true);
  });

  test('toàn bộ công ty không lỗi: không có dòng lỗi', async () => {
    const t = makeTestDeps(NOW);
    onlyThreeMembers(t);
    expect(noticeText(await submit(t, proxy({ mode: 'all', personnelId: null })))).not.toContain('Failed to record');
  });

  test('toàn bộ công ty: nghỉ buổi chiều không chặn mốc buổi sáng', async () => {
    const t = makeTestDeps(NOW);
    onlyThreeMembers(t);
    t.repos.leaves.seed([{ personnelId: 'TNM003', date: D, type: 'P', half: 'AFTERNOON' }]);
    await submit(t, proxy({ mode: 'all', personnelId: null }));
    expect((await recordOf(t, 'TNM003'))?.inMorning).toEqual(at('08:00'));
  });

  test('toàn bộ công ty bỏ người không active và CEO', async () => {
    const t = makeTestDeps(NOW);
    t.repos.employees.update(t.employee('TNM002').id, { active: false });
    t.repos.employees.update(t.employee('TNM003').id, { startDate: parseLocalDate('2026-12-08') });
    await submit(t, proxy({ mode: 'all', personnelId: null }));
    const ids = (await recordsOn(t)).map((r) => r.personnelId).sort();
    expect(ids).toEqual(['TNM001', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021']);
  });

  test('toàn bộ công ty ngày Thứ 7: từ chối', async () => {
    const t = makeTestDeps(vn('2026-12-13', '10:00'));
    const sat = parseLocalDate('2026-12-12');
    expect((await submit(t, proxy({ mode: 'all', personnelId: null, workDate: sat }))).kind).toBe('message');
    expect(await recordsOn(t, sat)).toEqual([]);
  });

  test('toàn bộ công ty Ngày làm thay Thứ 7: ghi như ngày thường', async () => {
    const t = makeTestDeps(vn('2026-12-13', '10:00'));
    onlyThreeMembers(t);
    const sat = parseLocalDate('2026-12-12');
    t.repos.swapWorkdays.seed([{ date: sat, name: 'Làm bù' }]);
    const text = noticeText(await submit(t, proxy({ mode: 'all', personnelId: null, workDate: sat })));
    expect(text).toContain('Recorded: 3 people.');
    expect((await recordsOn(t, sat)).map((r) => [r.personnelId, r.inMorning])).toEqual(
      ['TNM001', 'TNM002', 'TNM003'].map((pid) => [pid, vn('2026-12-12', '08:00')]),
    );
  });

  test('toàn bộ công ty ngày lễ: từ chối', async () => {
    const t = makeTestDeps(NOW);
    t.repos.holidays.seed([{ date: D, name: 'lễ' }]);
    expect((await submit(t, proxy({ mode: 'all', personnelId: null }))).kind).toBe('message');
    expect(await recordsOn(t)).toEqual([]);
  });

  test('chấm hộ In chiều không kích hoạt AUTO_OUT_MORNING', async () => {
    const t = makeTestDeps(NOW);
    await seedRecord(t, 'TNM001', { inMorning: at('08:00') });
    await submit(t, proxy({ slot: 'inAfternoon', time: parseLocalTime('13:30') }));
    const r = await recordOf(t, 'TNM001');
    expect(r?.outMorning).toBeNull();
    expect(r?.flags).toEqual([]);
    expect(await logs(t)).toHaveLength(1);
  });
});
