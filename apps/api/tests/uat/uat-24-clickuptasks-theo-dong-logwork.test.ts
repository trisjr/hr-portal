/**
 * Cột `ClickUpTasks` của bản ghi chấm công theo dòng logwork, không theo `LogworkStatus` (issue #199, ADR 0013): ngày có
 * dòng thì cột liệt kê các dòng, kể cả với người ghi tự nguyện (`LogworkStatus = Không áp dụng`); xóa dòng cuối thì cột
 * trống.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, d, SiteSim, viewIn } from './support.js';

/** Thứ 2. */
const DAY = '2026-12-07';
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };
const TASKS = '[17:32] HR Portal — Viết API logwork';

/** TNM002 ghi tự nguyện. */
const EMPLOYEES = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM002' ? { ...e, logworkRequired: false } : e));

async function setup() {
  const h = createHarness({ now: vn(DAY, '07:55'), employees: EMPLOYEES });
  await h.repos.logworkProjects.add(LINE.category);
  return { h, sim: new SiteSim(h) };
}

async function untilAfternoonIn(sim: SiteSim) {
  await sim.punch('TNM002', DAY, 'CHECK_IN', 'MORNING', '08:00');
  await sim.punch('TNM002', DAY, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch('TNM002', DAY, 'CHECK_IN', 'AFTERNOON', '13:30');
}

describe('ClickUpTasks của người ghi tự nguyện', () => {
  it('ghi dòng thì cột liệt kê dòng, xóa dòng cuối thì cột trống; LogworkStatus vẫn Không áp dụng', async () => {
    const { sim } = await setup();
    await untilAfternoonIn(sim);
    sim.at(DAY, '17:32');
    const added = viewIn(await sim.addLogworkOn('TNM002', DAY, LINE));
    expect(await sim.record('TNM002', DAY)).toMatchObject({ logworkStatus: 'NOT_REQUIRED', clickUpTasks: TASKS });

    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    viewIn(await sim.deleteLogworkOn('TNM002', DAY, lineId));
    expect(await sim.record('TNM002', DAY)).toMatchObject({ logworkStatus: 'NOT_REQUIRED', clickUpTasks: null });
  });

  it('Check-out chiều đọc dòng của ngày vào cột', async () => {
    const { h, sim } = await setup();
    await h.repos.logworkEntries.add({ personnelId: 'TNM002', workDate: d(DAY), addedAt: vn(DAY, '17:32'), project: LINE.category, content: LINE.content, links: [], detail: null });
    await untilAfternoonIn(sim);
    await sim.punch('TNM002', DAY, 'CHECK_OUT', 'AFTERNOON', '17:35');
    expect(await sim.record('TNM002', DAY)).toMatchObject({ logworkStatus: 'NOT_REQUIRED', clickUpTasks: TASKS });
  });

  it('ngày không có dòng: Check-out chiều và job cuối ngày để cột trống', async () => {
    const { h, sim } = await setup();
    await h.jobs.bootstrap();
    await untilAfternoonIn(sim);
    await sim.punch('TNM002', DAY, 'CHECK_OUT', 'AFTERNOON', '17:35');
    h.clock.set(vn(DAY, '23:59'));
    await h.jobs.tick();
    expect(await sim.record('TNM002', DAY)).toMatchObject({ logworkStatus: 'NOT_REQUIRED', clickUpTasks: null });
  });

  it('job cuối ngày giữ các dòng trong cột', async () => {
    const { h, sim } = await setup();
    await h.jobs.bootstrap();
    await untilAfternoonIn(sim);
    sim.at(DAY, '17:32');
    viewIn(await sim.addLogworkOn('TNM002', DAY, LINE));
    h.clock.set(vn(DAY, '23:59'));
    await h.jobs.tick();
    expect(await sim.record('TNM002', DAY)).toMatchObject({ logworkStatus: 'NOT_REQUIRED', clickUpTasks: TASKS });
  });
});
