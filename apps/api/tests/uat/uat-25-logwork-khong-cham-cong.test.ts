/**
 * Logwork của người không chấm công (issue #200, ADR 0013). Ngày nhập logwork không còn đòi `AttendanceRequired`: người
 * Active không chấm công ghi logwork vào ngày làm việc, không phải ngày lễ, từ go-live và ngày vào làm tới hôm nay, như
 * mọi người. Họ vẫn không có bản ghi chấm công, ngày thiếu logwork hay thẻ Nhóm Admin.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { d, messageIn, SiteSim, viewIn } from './support.js';

/** TNM030 (CEO): `AttendanceRequired = Không`, `LogworkRequired = Không`; vào làm từ Thứ 4 09/12/2026. */
const CEO = 'TNM030';
const START = '2026-12-09';
const CATEGORIES = ['HR Portal', 'Internal'];
/** Hạng mục `CATEGORIES` trong ô chọn của form logwork: chưa có mô tả. */
const CATEGORY_OPTIONS = [
  { name: 'HR Portal', description: null },
  { name: 'Internal', description: null },
];
const LINE = { category: 'HR Portal', content: 'Duyệt kế hoạch quý' };
const EMPLOYEES = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === CEO ? { ...e, startDate: d(START) } : e));

/** Thứ 2 14/12/2026 10:00; Thứ 6 11/12 là ngày lễ. */
async function setup() {
  const h = createHarness({ now: vn('2026-12-14', '10:00'), employees: EMPLOYEES });
  for (const name of CATEGORIES) await h.repos.logworkCategories.add(name);
  h.repos.holidays.seed([{ date: d('2026-12-11'), name: 'Nghỉ bù' }]);
  await h.cache.refresh();
  const sim = new SiteSim(h);
  sim.at('2026-12-14', '10:00');
  return { h, sim };
}

describe('Người không chấm công ghi logwork', () => {
  it('thêm, sửa, xóa dòng vào ngày làm việc', async () => {
    const { h, sim } = await setup();
    viewIn(await sim.addLogworkOn(CEO, '2026-12-10', LINE));
    const [line] = (await sim.logworkPage(CEO, '2026-12')).days.find((x) => x.date === '2026-12-10')!.entries;
    expect(line).toMatchObject(LINE);

    viewIn(await sim.editLogworkOn(CEO, '2026-12-10', line!.lineId, { ...LINE, content: 'Họp Unit' }));
    expect((await h.repos.logworkEntries.listDay(CEO, d('2026-12-10'))).map((e) => e.content)).toEqual(['Họp Unit']);

    viewIn(await sim.deleteLogworkOn(CEO, '2026-12-10', line!.lineId));
    expect(await h.repos.logworkEntries.listDay(CEO, d('2026-12-10'))).toEqual([]);
  });

  it('cuối tuần, ngày lễ, ngày sau hôm nay, ngày trước ngày vào làm, tháng đã chốt bị từ chối, không ghi gì', async () => {
    const { h, sim } = await setup();
    expect(messageIn(await sim.addLogworkOn(CEO, '2026-12-15', LINE))).toBe('You cannot log work for a future day.');
    for (const day of ['2026-12-12', '2026-12-11', '2026-12-08']) {
      expect(messageIn(await sim.addLogworkOn(CEO, day, LINE))).toBe('This is not a working day for you.');
    }
    sim.at('2027-01-01', '10:30');
    expect(messageIn(await sim.addLogworkOn(CEO, '2026-12-31', LINE))).toBe(
      'This month is closed. Logwork can no longer be changed.',
    );
    expect(await h.repos.logworkEntries.listRange(CEO, d('2026-12-01'), d('2026-12-31'))).toEqual([]);
  });

  it('trang Logwork liệt kê ngày nhập logwork mới nhất trước, required false; tháng chưa có ngày nhập logwork thì rỗng', async () => {
    const { sim } = await setup();
    viewIn(await sim.addLogworkOn(CEO, '2026-12-09', LINE));
    const page = await sim.logworkPage(CEO, '2026-12');
    expect(page).toMatchObject({ required: false, closed: false, categories: CATEGORY_OPTIONS });
    expect(page.days.map((x) => x.date)).toEqual(['2026-12-14', '2026-12-10', '2026-12-09']);
    expect(page.days.find((x) => x.date === '2026-12-09')?.entries.map((e) => e.content)).toEqual([LINE.content]);

    expect((await sim.logworkPage(CEO, '2027-01')).days).toEqual([]);
    expect((await sim.logworkPage(CEO, '2026-11')).days).toEqual([]);
  });

  it('có LogworkRequired mà không chấm công thì không phải logwork: trang có required false', async () => {
    const { h, sim } = await setup();
    const ceo = (await h.repos.employees.list()).find((e) => e.personnelId === CEO)!;
    h.repos.employees.update(ceo.id, { logworkRequired: true });
    await h.cache.refresh();
    expect((await sim.logworkPage(CEO, '2026-12')).required).toBe(false);
  });

  it('có dòng vẫn không có bản ghi chấm công, ngày thiếu logwork hay thẻ Nhóm Admin', async () => {
    const { h, sim } = await setup();
    await h.jobs.bootstrap();
    viewIn(await sim.addLogworkOn(CEO, '2026-12-14', LINE));
    h.clock.set(vn('2026-12-14', '23:59'));
    await h.jobs.tick();
    h.clock.set(vn('2026-12-15', '00:05'));
    await h.jobs.tick();

    expect(await sim.record(CEO, '2026-12-14')).toBeNull();
    const requests = await h.repos.requests.listInRange(d('2026-12-14'), d('2026-12-14'));
    expect(requests.filter((r) => r.personnelId === CEO)).toEqual([]);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'APPROVAL' && JSON.stringify(s).includes(CEO))).toEqual([]);
  });
});
