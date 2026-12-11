/**
 * Trang Logwork (issue #59, ADR 0003). Người phải logwork xem các ngày làm việc của một tháng kèm dòng logwork, và
 * thêm, sửa, xóa dòng của mọi ngày trong tháng chưa chốt. Từ giờ chốt công (10:30 ngày 1 tháng sau) tháng đó chỉ xem.
 */
import type { LogworkMonthDto } from '@hr-portal/contract';
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, d, messageIn, SiteSim, viewIn } from './support.js';

/** Thứ 2. */
const MONDAY = '2026-12-07';
const CATEGORIES = ['HR Portal', 'Internal'];
/** Hạng mục `CATEGORIES` trong ô chọn của form logwork: chưa có mô tả. */
const CATEGORY_OPTIONS = [
  { name: 'HR Portal', description: null },
  { name: 'Internal', description: null },
];
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };
const FULL_DAY = { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' };

/** Hạng mục `CATEGORIES` do Admin thêm sẵn (#67). */
async function setup(date: string) {
  const h = createHarness({ now: vn(date, '07:55'), employees: FIXTURE_EMPLOYEES });
  for (const name of CATEGORIES) await h.repos.logworkCategories.add(name);
  return { h, sim: new SiteSim(h) };
}

/** Các dòng của ngày `date` trên trang Logwork, bỏ `lineId`. */
function entriesOn(page: LogworkMonthDto, date: string) {
  const day = page.days.find((x) => x.date === date);
  if (day === undefined) throw new Error(`Trang Logwork không có ngày ${date}; có: ${page.days.map((x) => x.date).join(', ')}`);
  return day.entries.map(({ category, content }) => ({ category, content }));
}

/** Chạy các job theo lịch tới `time` của ngày `date`. */
async function runJobsAt(h: Awaited<ReturnType<typeof setup>>['h'], date: string, time: string) {
  h.clock.set(vn(date, time));
  await h.jobs.tick();
}

describe('Sửa logwork của ngày trước trong tháng chưa chốt (#59)', () => {
  it('thêm dòng cho ngày trước: LogworkStatus và ClickUpTasks của ngày đó cập nhật; xóa dòng cuối về Không', async () => {
    const { h, sim } = await setup(MONDAY);
    await sim.fullDay('TNM001', MONDAY, FULL_DAY);
    await runJobsAt(h, MONDAY, '23:59');
    expect((await sim.record('TNM001', MONDAY))?.logworkStatus).toBe('MISSING');

    sim.at('2026-12-09', '10:00');
    const added = viewIn(await sim.addLogworkOn('TNM001', MONDAY, LINE));
    expect(await sim.record('TNM001', MONDAY)).toMatchObject({
      logworkStatus: 'LOGGED',
      clickUpTasks: '[09/12 10:00] HR Portal — Viết API logwork',
    });

    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    viewIn(await sim.deleteLogworkOn('TNM001', MONDAY, lineId));
    expect(await sim.record('TNM001', MONDAY)).toMatchObject({ logworkStatus: 'MISSING', clickUpTasks: null });
  });

  it('tháng đã chốt (từ 10:30 ngày 1 tháng sau): thêm, sửa, xóa đều bị từ chối, bản ghi giữ nguyên; 10:29 vẫn ghi được', async () => {
    const DAY = '2026-12-31';
    const { sim } = await setup(DAY);
    await sim.fullDay('TNM001', DAY, FULL_DAY);

    sim.at('2027-01-01', '10:29');
    const added = viewIn(await sim.addLogworkOn('TNM001', DAY, LINE));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    const before = await sim.record('TNM001', DAY);
    expect(before?.logworkStatus).toBe('LOGGED');

    sim.at('2027-01-01', '10:30');
    const closed = 'This month is closed. Logwork can no longer be changed.';
    expect(messageIn(await sim.addLogworkOn('TNM001', DAY, { ...LINE, content: 'Dòng mới' }))).toBe(closed);
    expect(messageIn(await sim.editLogworkOn('TNM001', DAY, lineId, { ...LINE, content: 'Sửa' }))).toBe(closed);
    expect(messageIn(await sim.deleteLogworkOn('TNM001', DAY, lineId))).toBe(closed);
    expect(await sim.record('TNM001', DAY)).toEqual(before);

    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(page.closed).toBe(true);
    expect(entriesOn(page, DAY)).toEqual([LINE]);
  });

  it('ngày sau hôm nay, cuối tuần và ngày lễ bị từ chối, không tạo bản ghi', async () => {
    const { h, sim } = await setup('2026-12-14');
    h.repos.holidays.seed([{ date: d('2026-12-11'), name: 'Nghỉ bù' }]);
    await h.cache.refresh();
    sim.at('2026-12-14', '10:00');

    expect(messageIn(await sim.addLogworkOn('TNM001', '2026-12-15', LINE))).toBe('You cannot log work for a future day.');
    for (const day of ['2026-12-12', '2026-12-13', '2026-12-11']) {
      expect(messageIn(await sim.addLogworkOn('TNM001', day, LINE))).toBe('This is not a working day for you.');
    }
    for (const day of ['2026-12-15', '2026-12-12', '2026-12-13', '2026-12-11']) {
      expect(await sim.record('TNM001', day)).toBeNull();
    }
  });
});

describe('Trang Logwork: các ngày làm việc của một tháng (#59)', () => {
  it('liệt kê ngày làm việc từ GoLiveDate tới hôm nay, mới nhất trước, cả ngày có và chưa có logwork; bỏ cuối tuần, ngày lễ', async () => {
    const { h, sim } = await setup('2026-12-14');
    h.repos.holidays.seed([{ date: d('2026-12-11'), name: 'Nghỉ bù' }]);
    await h.cache.refresh();
    sim.at('2026-12-14', '10:00');
    const meeting = { category: 'Internal', content: 'Họp' };
    viewIn(await sim.addLogworkOn('TNM001', '2026-12-08', LINE));
    viewIn(await sim.addLogworkOn('TNM001', '2026-12-08', meeting));

    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(page).toMatchObject({
      month: '2026-12',
      required: true,
      closesAt: vn('2027-01-01', '10:30').toISOString(),
      closed: false,
      categories: CATEGORY_OPTIONS,
    });
    expect(page.days.map((x) => x.date)).toEqual([
      '2026-12-14',
      '2026-12-10',
      '2026-12-09',
      '2026-12-08',
      '2026-12-07',
      '2026-12-04',
      '2026-12-03',
      '2026-12-02',
      '2026-12-01',
    ]);
    expect(entriesOn(page, '2026-12-08')).toEqual([LINE, meeting]);
    expect(entriesOn(page, '2026-12-09')).toEqual([]);
    expect((await sim.logworkPage('TNM001', '2026-11')).days).toEqual([]);
  });

  it('nghỉ phép cả ngày: ngày vẫn hiện và đánh dấu nghỉ; nghỉ nửa ngày thì không', async () => {
    const { h, sim } = await setup('2026-12-10');
    h.repos.leaves.seed([
      { personnelId: 'TNM001', date: d('2026-12-08'), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: d('2026-12-09'), type: 'P', half: 'MORNING' },
    ]);
    await h.cache.refresh();
    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(page.days.map((x) => [x.date, x.onLeave])).toEqual([
      ['2026-12-10', false],
      ['2026-12-09', false],
      ['2026-12-08', true],
      ['2026-12-07', false],
      ['2026-12-04', false],
      ['2026-12-03', false],
      ['2026-12-02', false],
      ['2026-12-01', false],
    ]);

    // Ngày nghỉ phép vẫn ghi được logwork.
    viewIn(await sim.addLogworkOn('TNM001', '2026-12-08', LINE));
    const after = await sim.logworkPage('TNM001', '2026-12');
    expect(entriesOn(after, '2026-12-08')).toEqual([LINE]);
    expect(after.days.find((x) => x.date === '2026-12-08')?.onLeave).toBe(true);
  });
});
