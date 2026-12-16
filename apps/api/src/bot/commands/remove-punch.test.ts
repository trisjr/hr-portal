import { describe, expect, test } from 'vitest';
import { attendanceRules } from '../../domain/index.js';
import { parseLocalDate } from '../../shared/time.js';
import type { ActionData } from '../action-data.js';
import { D, makeTestDeps, recordOf, recordsOn, seedRecord, vn, type TestDeps } from '../testing/fixtures.js';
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
