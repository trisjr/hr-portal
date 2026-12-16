import { describe, expect, test } from 'vitest';
import { attendanceRules } from '../../domain/index.js';
import { requestIdOf } from '../../shared/model/request.js';
import { parseLocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { D, makeTestDeps, newRequest, recordOf, recordsOn, seedRecord, vn, type TestDeps } from '../testing/fixtures.js';
import { expectView } from '../testing/views.js';
import { submitRemovePunch } from './remove-punch.js';

type RemovePunch = Extract<ActionData, { verb: 'removePunch' }>;
const NOW = vn('2026-12-07', '15:00');
const at = (t: string) => vn('2026-12-07', t);
const PROXY = { trigger: 'proxy', device: null } as const;
const SELF = { trigger: 'self', device: { ip: '10.0.0.1', userAgent: 'Chrome' } } as const;

/** Quy tắc tính công thật: Xóa mốc phải tính lại ca như thể mốc chưa từng được ghi. */
function setup(now: Date): TestDeps {
  const t = makeTestDeps(now);
  t.deps.rules = attendanceRules;
  return t;
}

const removal = (patch: Partial<RemovePunch> = {}): RemovePunch => ({
  verb: 'removePunch',
  personnelId: 'TNM001',
  slot: 'outMorning',
  workDate: D,
  reason: 'chấm nhầm slot',
  ...patch,
});

const submit = (t: TestDeps, a: RemovePunch, who = 'TNM020') => submitRemovePunch(t.deps, t.employee(who), a);
const logs = (t: TestDeps, date = D) => t.repos.logs.listInRange(date, date);

/** Sáng đủ hai mốc: In tự bấm, Out chấm hộ. */
const seedProxyOut = (t: TestDeps) =>
  seedRecord(t, 'TNM001', {
    inMorning: at('08:00'),
    outMorning: at('12:00'),
    sourceAudit: ['SELF', 'ADMIN_PROXY'],
    punchOrigins: { inMorning: SELF, outMorning: PROXY },
  });

describe('Xóa mốc', () => {
  for (const who of ['TNM001', 'TNM010']) {
    test(`${who === 'TNM001' ? 'Member' : 'Head'} bị từ chối như chấm hộ, không ghi gì`, async () => {
      const t = setup(NOW);
      const before = await seedProxyOut(t);
      expect(await submit(t, removal(), who)).toEqual({
        kind: 'message',
        text: 'Only Admin and CEO can access the Proxy punch page.',
      });
      expect(await recordOf(t, 'TNM001')).toEqual(before);
      expect(await logs(t)).toEqual([]);
    });
  }

  test('lý do rỗng hoặc chỉ có khoảng trắng bị từ chối', async () => {
    const t = setup(NOW);
    const before = await seedProxyOut(t);
    for (const reason of ['', '   ']) {
      expect(await submit(t, removal({ reason }))).toEqual({ kind: 'message', text: 'Reason is required.' });
    }
    expect(await recordOf(t, 'TNM001')).toEqual(before);
    expect(await logs(t)).toEqual([]);
  });

  test('slot trống bị từ chối, không tạo bản ghi, không có dòng log', async () => {
    const t = setup(NOW);
    expect((await submit(t, removal())).kind).toBe('message');
    expect(await recordsOn(t)).toEqual([]);
    await seedRecord(t, 'TNM001', { inMorning: at('08:00'), punchOrigins: { inMorning: PROXY } });
    expect((await submit(t, removal({ slot: 'outMorning' }))).kind).toBe('message');
    expect(await logs(t)).toEqual([]);
  });

  test('mốc tự bấm bị từ chối; mốc không có nguồn (trước Thiết bị bấm) cũng bị từ chối', async () => {
    const t = setup(NOW);
    const before = await seedRecord(t, 'TNM001', {
      inMorning: at('08:00'),
      outMorning: at('12:00'),
      punchOrigins: { inMorning: SELF },
    });
    expect((await submit(t, removal({ slot: 'inMorning' }))).kind).toBe('message');
    expect((await submit(t, removal({ slot: 'outMorning' }))).kind).toBe('message');
    expect(await recordOf(t, 'TNM001')).toEqual(before);
    expect(await logs(t)).toEqual([]);
  });

  test('ngày thuộc tháng đã chốt bị từ chối; tháng chưa chốt thì xóa được', async () => {
    const nov = parseLocalDate('2026-11-30');
    const seedNov = (t: TestDeps) =>
      seedRecord(t, 'TNM001', { outMorning: vn('2026-11-30', '12:00'), punchOrigins: { outMorning: PROXY } }, nov);

    const closed = setup(vn('2026-12-01', '10:30'));
    const before = await seedNov(closed);
    expect((await submit(closed, removal({ workDate: nov }))).kind).toBe('message');
    expect(await recordOf(closed, 'TNM001', nov)).toEqual(before);
    expect(await logs(closed, nov)).toEqual([]);

    const open = setup(vn('2026-12-01', '10:29'));
    await seedNov(open);
    expect((await submit(open, removal({ workDate: nov }))).kind).toBe('view');
    expect((await recordOf(open, 'TNM001', nov))?.outMorning).toBeNull();
  });

  test('xóa Out chấm hộ khi khung bấm đã đóng: slot trống, nguồn mất, Nguồn mốc giữ nguyên, ca thành Ro', async () => {
    const t = setup(NOW);
    await seedProxyOut(t);
    const result = await submit(t, removal());
    const r = await recordOf(t, 'TNM001');
    expect(r?.outMorning).toBeNull();
    expect(r?.punchOrigins).toEqual({ inMorning: SELF });
    expect(r?.sourceAudit).toEqual(['SELF', 'ADMIN_PROXY']);
    expect(r?.shift1Status).toBe('Ro');
    expect(expectView(result, 'notice')).toEqual({
      kind: 'notice',
      title: 'Remove punch',
      lines: ['Removed Morning Out (12:00) on 07/12/2026 for Nguyễn Văn A (TNM001).'],
    });
  });

  test('xóa Out chấm hộ khi khung bấm còn mở: ca quay về ca đang mở', async () => {
    const t = setup(NOW);
    await seedRecord(t, 'TNM001', {
      inAfternoon: at('13:30'),
      outAfternoon: at('14:50'),
      shift2Status: 'ON_TIME',
      punchOrigins: { inAfternoon: SELF, outAfternoon: PROXY },
    });
    await submit(t, removal({ slot: 'outAfternoon' }));
    const r = await recordOf(t, 'TNM001');
    expect(r?.outAfternoon).toBeNull();
    expect(r?.shift2Status).toBeNull();
  });

  test('mỗi lần xóa ghi đúng một dòng Adjustment Log: giờ cũ, giá trị mới null, kèm lý do', async () => {
    const t = setup(NOW);
    await seedProxyOut(t);
    await submit(t, removal({ reason: '  chấm nhầm slot ' }));
    const rows = await logs(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor: 'TNM020',
      subject: 'TNM001',
      source: 'ADMIN_PROXY',
      field: 'OutMorning',
      oldValue: at('12:00').toISOString(),
      newValue: null,
      reason: 'chấm nhầm slot',
      at: NOW,
    });
  });

  test('Ghi chú mốc của slot mất theo mốc, ghi chú slot khác giữ nguyên', async () => {
    const t = setup(NOW);
    await seedRecord(t, 'TNM001', {
      inMorning: at('08:40'),
      outMorning: at('11:00'),
      punchOrigins: { inMorning: SELF, outMorning: PROXY },
      punchNotes: { inMorning: 'kẹt xe', outMorning: 'về sớm khám bệnh' },
    });
    await submit(t, removal());
    expect((await recordOf(t, 'TNM001'))?.punchNotes).toEqual({ inMorning: 'kẹt xe' });
  });

  test('mốc chấm hộ đã đè mốc tự bấm: xóa thì slot trống, không khôi phục mốc tự bấm', async () => {
    const t = setup(NOW);
    await seedRecord(t, 'TNM001', {
      inMorning: at('08:00'),
      outMorning: at('12:00'),
      sourceAudit: ['SELF', 'ADMIN_PROXY'],
      punchOrigins: { inMorning: SELF, outMorning: PROXY },
    });
    await submit(t, removal());
    const r = await recordOf(t, 'TNM001');
    expect(r?.outMorning).toBeNull();
    expect(r?.punchOrigins.outMorning).toBeUndefined();
  });
});

describe('Xóa mốc In và ca vắng', () => {
  const AM = requestIdOf('ABSENT_SHIFT', D, 'TNM001', 'MORNING');
  /** In sáng chấm hộ lúc 08:40, sau giờ thành ca vắng: ca vắng (Admin đã quyết P) bị mốc In đó hủy. */
  async function seedCancelledAbsence(t: TestDeps) {
    await seedRecord(t, 'TNM001', { inMorning: at('08:40'), sourceAudit: ['ADMIN_PROXY'], punchOrigins: { inMorning: PROXY } });
    await t.repos.requests.create(
      newRequest({
        type: 'ABSENT_SHIFT',
        personnelId: 'TNM001',
        shift: 'MORNING',
        reason: '',
        status: 'CANCELLED',
        decidedBy: 'TNM001',
        decidedAt: at('08:40'),
        absence: { code: 'P', fullDay: false, ruleBreach: false },
      }),
    );
  }

  test('xóa In chấm hộ đã hủy ca vắng: ca vắng về Chờ, quyết định cũ mất, một dòng log, thẻ Nhóm Admin về chờ', async () => {
    const t = setup(NOW);
    await seedCancelledAbsence(t);
    await submit(t, removal({ slot: 'inMorning' }));
    expect(await t.repos.requests.get(AM)).toMatchObject({ status: 'OPEN', absence: null, decidedBy: null, decidedAt: null });
    const statusLines = (await logs(t)).filter((l) => l.recordId === AM);
    expect(statusLines).toEqual([
      expect.objectContaining({ actor: 'TNM020', subject: 'TNM001', source: 'REOPENED', field: 'Status', oldValue: 'CANCELLED', newValue: 'OPEN', reason: 'chấm nhầm slot' }),
    ]);
    expect(t.cards.updates).toMatchObject([
      { target: { kind: 'adminChat' }, intent: { kind: 'ABSENT_SHIFT', requestId: AM, outcome: null } },
    ]);
  });

  /** In sáng chấm hộ lúc 08:00, trước giờ thành ca vắng: job 08:30 không tạo ca vắng. */
  const seedEarlyProxyIn = (t: TestDeps, personnelId = 'TNM001', date = D) =>
    seedRecord(t, personnelId, { inMorning: vn(date, '08:00'), sourceAudit: ['ADMIN_PROXY'], punchOrigins: { inMorning: PROXY } }, date);
  const adminCards = (t: TestDeps) => t.cards.sent.filter((s) => s.target.kind === 'adminChat');

  test('xóa In chấm hộ ghi trước giờ thành ca vắng, giờ đã qua và chưa có ca vắng: tạo ca vắng Chờ và đăng thẻ', async () => {
    const t = setup(NOW);
    await seedEarlyProxyIn(t);
    await submit(t, removal({ slot: 'inMorning' }));
    expect(await t.repos.requests.get(AM)).toMatchObject({
      type: 'ABSENT_SHIFT',
      personnelId: 'TNM001',
      workDate: D,
      shift: 'MORNING',
      status: 'OPEN',
      absence: null,
    });
    expect(adminCards(t)).toMatchObject([
      { intent: { kind: 'ABSENT_SHIFT', requestId: AM, personnelId: 'TNM001', shift: 'MORNING', outcome: null } },
    ]);
  });

  test('xóa In trước giờ thành ca vắng: không tạo ca vắng nào', async () => {
    const t = setup(at('08:20'));
    await seedEarlyProxyIn(t);
    await submit(t, removal({ slot: 'inMorning' }));
    await seedRecord(t, 'TNM002', { inAfternoon: at('13:20'), punchOrigins: { inAfternoon: PROXY } });
    t.clock.set(at('13:50'));
    await submit(t, removal({ personnelId: 'TNM002', slot: 'inAfternoon' }));
    expect(await t.repos.requests.listInRange(D, D)).toEqual([]);
    expect(adminCards(t)).toEqual([]);
  });

  test('không tạo ca vắng ngày không phải ngày làm việc, người không thuộc diện chấm công, hoặc nghỉ phép ca đó', async () => {
    const t = setup(NOW);
    const sat = parseLocalDate('2026-12-05');
    await seedEarlyProxyIn(t, 'TNM001', sat);
    await submit(t, removal({ slot: 'inMorning', workDate: sat }));
    await seedEarlyProxyIn(t, 'TNM030');
    await submit(t, removal({ personnelId: 'TNM030', slot: 'inMorning' }));
    t.repos.leaves.seed([
      { personnelId: 'TNM002', date: D, type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM003', date: D, type: 'KL', half: 'MORNING' },
    ]);
    for (const personnelId of ['TNM002', 'TNM003']) {
      await seedEarlyProxyIn(t, personnelId);
      await submit(t, removal({ personnelId, slot: 'inMorning' }));
    }
    expect(await t.repos.requests.listInRange(sat, D)).toEqual([]);
    expect(adminCards(t)).toEqual([]);
    expect((await recordOf(t, 'TNM003'))?.inMorning).toBeNull();
  });

  test('xóa mốc Out không đụng tới ca vắng', async () => {
    const t = setup(NOW);
    await seedCancelledAbsence(t);
    await seedRecord(t, 'TNM001', {
      inMorning: at('08:40'),
      outMorning: at('12:00'),
      punchOrigins: { inMorning: PROXY, outMorning: PROXY },
    });
    const before = await t.repos.requests.get(AM);
    await submit(t, removal({ slot: 'outMorning' }));
    expect(await t.repos.requests.get(AM)).toEqual(before);
    expect(t.cards.updates).toEqual([]);
  });

  test('ngày đã qua: mở lại ca vắng rồi tính lại công ngày đó', async () => {
    const t = setup(vn('2026-12-08', '09:00'));
    await seedCancelledAbsence(t);
    await seedRecord(t, 'TNM001', {
      inMorning: at('08:40'),
      inAfternoon: at('13:30'),
      outAfternoon: at('17:30'),
      punchOrigins: { inMorning: PROXY, inAfternoon: SELF, outAfternoon: SELF },
    });
    await submit(t, removal({ slot: 'inMorning' }));
    expect(await t.repos.requests.get(AM)).toMatchObject({ status: 'OPEN' });
    expect(await recordOf(t, 'TNM001')).toMatchObject({
      inMorning: null,
      shift1Status: 'Ro',
      shift2Status: 'ON_TIME',
      dailyCode: '0.5X+0.5Ro',
    });
  });

  test('ngày đã qua: tạo ca vắng rồi tính lại công ngày đó', async () => {
    const t = setup(vn('2026-12-08', '09:00'));
    await seedRecord(t, 'TNM001', {
      inMorning: at('08:00'),
      inAfternoon: at('13:30'),
      outAfternoon: at('17:30'),
      punchOrigins: { inMorning: PROXY, inAfternoon: SELF, outAfternoon: SELF },
    });
    await submit(t, removal({ slot: 'inMorning' }));
    expect(await t.repos.requests.get(AM)).toMatchObject({ status: 'OPEN' });
    expect(await recordOf(t, 'TNM001')).toMatchObject({
      inMorning: null,
      shift1Status: 'Ro',
      shift2Status: 'ON_TIME',
      dailyCode: '0.5X+0.5Ro',
    });
  });

  test('tạo được ca vắng nhưng đăng thẻ lỗi: báo Admin là thẻ lỗi, ca vắng vẫn Chờ, mốc vẫn bị xóa', async () => {
    const t = setup(NOW);
    await seedEarlyProxyIn(t);
    const send = t.deps.cards.send.bind(t.deps.cards);
    t.deps.cards.send = (target, intent) =>
      target.kind === 'adminChat' ? Promise.reject(new Error('Teams sập')) : send(target, intent);
    expect((await submit(t, removal({ slot: 'inMorning' }))).kind).toBe('view');
    expect((await recordOf(t, 'TNM001'))?.inMorning).toBeNull();
    expect(await t.repos.requests.get(AM)).toMatchObject({ status: 'OPEN' });
    const messages = t.cards.sent.flatMap((s) => (s.intent.kind === 'ADMIN_ALERT' ? [s.intent.message] : []));
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]).toContain(`absent shift ${AM} was created, but posting its card to the Admin group chat failed: Error: Teams sập`);
    expect(messages[0]).not.toContain('back to pending');
  });

  test('mở lại hoặc tạo ca vắng lỗi: báo Admin, mốc vẫn bị xóa', async () => {
    const t = setup(NOW);
    await seedEarlyProxyIn(t);
    t.deps.requests.create = () => Promise.reject(new Error('SharePoint sập'));
    expect((await submit(t, removal({ slot: 'inMorning' }))).kind).toBe('view');
    expect((await recordOf(t, 'TNM001'))?.inMorning).toBeNull();
    const alerts = t.cards.sent.filter((s) => s.intent.kind === 'ADMIN_ALERT');
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0]?.intent.kind === 'ADMIN_ALERT' && alerts[0].intent.message).toContain('SharePoint sập');
  });
});
