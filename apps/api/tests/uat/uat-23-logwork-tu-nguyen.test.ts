/**
 * Logwork tự nguyện (issue #198, ADR 0013). Người Active có chấm công mà không có `LogworkRequired` ghi logwork như người
 * phải logwork, trên trang Logwork và màn Check-out chiều, nhưng không có nghĩa vụ: không cảnh báo chưa có logwork, không
 * ngày thiếu logwork, không thẻ Nhóm Admin, không vi phạm.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { unitOf } from '../../src/reports/testing/fixtures.js';
import { workCalendar } from '../../src/shared/calendar.js';
import type { Employee } from '../../src/shared/model/employee.js';
import { loadReport } from '../../src/site/reports.js';
import { checkOutOf, d, messageIn, metricsOf, sectionOf, SiteSim, viewIn } from './support.js';

/** Thứ 2. */
const DAY = '2026-12-07';
const CATEGORIES = ['HR Portal', 'Internal'];
/** Hạng mục `CATEGORIES` trong ô chọn của form logwork: chưa có mô tả. */
const CATEGORY_OPTIONS = [
  { name: 'HR Portal', description: null },
  { name: 'Internal', description: null },
];
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };
const FULL_DAY = { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' };

/** TNM002 (không Unit) và TNM003 (Pixel) ghi tự nguyện; TNM001 (Ocean) vẫn phải logwork. */
const VOLUNTARY = ['TNM002', 'TNM003'];
const EMPLOYEES = FIXTURE_EMPLOYEES.map((e) => (VOLUNTARY.includes(e.personnelId) ? { ...e, logworkRequired: false } : e));

async function setup(date = DAY) {
  const h = createHarness({ now: vn(date, '07:55'), employees: EMPLOYEES });
  for (const name of CATEGORIES) await h.repos.logworkCategories.add(name);
  return { h, sim: new SiteSim(h) };
}

type H = Awaited<ReturnType<typeof setup>>['h'];

/** HR đổi hồ sơ `personnelId` (như `import:hr`); service thấy sau lần làm mới cache. */
async function updateEmployee(h: H, personnelId: string, patch: Partial<Employee>) {
  const e = (await h.repos.employees.list()).find((x) => x.personnelId === personnelId)!;
  h.repos.employees.update(e.id, patch);
  await h.cache.refresh();
}

/** Sáng đủ, vào ca chiều đúng giờ; trả màn Check-out chiều nhận lúc 17:30. */
async function untilCheckOut(sim: SiteSim, personnelId: string) {
  await sim.punch(personnelId, DAY, 'CHECK_IN', 'MORNING', '08:00');
  await sim.punch(personnelId, DAY, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch(personnelId, DAY, 'CHECK_IN', 'AFTERNOON', '13:30');
  return sim.punchView(personnelId, DAY, 'CHECK_OUT', 'AFTERNOON');
}

const noLogworkRequests = async (h: H, date: string) =>
  (await h.repos.requests.listInRange(d(date), d(date))).filter((r) => r.type === 'NO_LOGWORK');

const entriesOf = (v: Parameters<typeof checkOutOf>[0]) =>
  checkOutOf(v).logworkEditor?.entries.map(({ category, content }) => ({ category, content }));

describe('Màn Check-out chiều của người ghi tự nguyện', () => {
  it('có form, không cảnh báo (required false); thêm, sửa, xóa dòng như mọi người; người phải logwork có required true', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim, 'TNM002');
    expect(checkOutOf(shown).logworkEditor).toEqual({ required: false, categories: CATEGORY_OPTIONS, entries: [] });
    expect(checkOutOf(await untilCheckOut(sim, 'TNM001')).logworkEditor).toEqual({
      required: true,
      categories: CATEGORY_OPTIONS,
      entries: [],
    });

    sim.at(DAY, '17:32');
    const added = viewIn(await sim.pressAddLogwork('TNM002', shown, LINE));
    expect(entriesOf(added)).toEqual([LINE]);
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    const edited = viewIn(await sim.pressEditLogwork('TNM002', added, lineId, { ...LINE, content: 'Xong API logwork' }));
    expect(entriesOf(edited)).toEqual([{ ...LINE, content: 'Xong API logwork' }]);
    expect(messageIn(await sim.pressAddLogwork('TNM002', edited, { ...LINE, category: 'Không có' }))).toBe(
      'Choose a category from the list.',
    );
    const deleted = viewIn(await sim.pressDeleteLogwork('TNM002', edited, lineId));
    expect(checkOutOf(deleted).logworkEditor).toEqual({ required: false, categories: CATEGORY_OPTIONS, entries: [] });
    expect(await h.repos.logworkEntries.listDay('TNM002', d(DAY))).toEqual([]);
  });
});

describe('Trang Logwork của người ghi tự nguyện', () => {
  it('liệt kê ngày nhập logwork kèm dòng với required false; ghi ngày trước được, ngày sau hôm nay, cuối tuần, ngày lễ, tháng đã chốt bị từ chối', async () => {
    const { h, sim } = await setup('2026-12-14');
    h.repos.holidays.seed([{ date: d('2026-12-11'), name: 'Nghỉ bù' }]);
    await h.cache.refresh();
    sim.at('2026-12-14', '10:00');
    viewIn(await sim.addLogworkOn('TNM002', '2026-12-08', LINE));

    const page = await sim.logworkPage('TNM002', '2026-12');
    expect(page).toMatchObject({ required: false, closed: false, categories: CATEGORY_OPTIONS });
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
    expect(page.days.find((x) => x.date === '2026-12-08')?.entries.map((e) => e.content)).toEqual([LINE.content]);

    expect(messageIn(await sim.addLogworkOn('TNM002', '2026-12-15', LINE))).toBe('You cannot log work for a future day.');
    for (const day of ['2026-12-12', '2026-12-11']) {
      expect(messageIn(await sim.addLogworkOn('TNM002', day, LINE))).toBe('This is not a working day for you.');
    }
    sim.at('2027-01-01', '10:30');
    expect(messageIn(await sim.addLogworkOn('TNM002', '2026-12-31', LINE))).toBe(
      'This month is closed. Logwork can no longer be changed.',
    );
    expect((await h.repos.logworkEntries.listRange('TNM002', d('2026-12-01'), d('2026-12-31'))).map((e) => e.workDate)).toEqual([
      d('2026-12-08'),
    ]);
  });

  it('người không còn Active: ghi bị từ chối, không có dòng; trang vẫn theo nghĩa vụ của người đó', async () => {
    const { h, sim } = await setup();
    await updateEmployee(h, 'TNM002', { active: false, endDate: d('2026-12-31') });
    await updateEmployee(h, 'TNM001', { active: false, endDate: d('2026-12-31') });
    sim.at(DAY, '10:00');
    expect(messageIn(await sim.addLogworkOn('TNM002', DAY, LINE))).toBe('Your account is no longer active.');
    expect(await h.repos.logworkEntries.listDay('TNM002', d(DAY))).toEqual([]);
    expect((await sim.logworkPage('TNM001', '2026-12', 'TNM020')).required).toBe(true);
    expect((await sim.logworkPage('TNM002', '2026-12', 'TNM020')).required).toBe(false);
  });
});

describe('Nghĩa vụ không đổi', () => {
  it('cuối ngày: người tự nguyện không có ngày thiếu logwork, không thẻ, LogworkStatus Không áp dụng dù có dòng hay không; người phải logwork không dòng vẫn có', async () => {
    const { h, sim } = await setup();
    await h.jobs.bootstrap();
    for (const p of ['TNM001', 'TNM002', 'TNM003']) await sim.fullDay(p, DAY, FULL_DAY);
    sim.at(DAY, '17:40');
    viewIn(await sim.addLogworkOn('TNM003', DAY, LINE));
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('NOT_REQUIRED');

    h.clock.set(vn(DAY, '23:59'));
    await h.jobs.tick();
    h.clock.set(vn('2026-12-08', '00:05'));
    await h.jobs.tick();

    expect((await noLogworkRequests(h, DAY)).map((r) => r.personnelId)).toEqual(['TNM001']);
    const cards = h.recorder.sent.filter((s) => s.intent.kind === 'APPROVAL');
    expect(cards).toHaveLength(1);
    expect((await sim.record('TNM002', DAY))?.logworkStatus).toBe('NOT_REQUIRED');
    expect((await sim.record('TNM003', DAY))?.logworkStatus).toBe('NOT_REQUIRED');
    expect((await sim.record('TNM001', DAY))?.logworkStatus).toBe('MISSING');
  });

  it('thôi phải logwork: dòng cũ còn, vẫn ghi được, ngày thiếu logwork đã tạo vẫn mở và Admin quyết được', async () => {
    const { h, sim } = await setup();
    await h.jobs.bootstrap();
    await sim.fullDay('TNM001', DAY, FULL_DAY);
    h.clock.set(vn(DAY, '23:59'));
    await h.jobs.tick();
    const [request] = await noLogworkRequests(h, DAY);
    expect(request?.status).toBe('OPEN');

    sim.at('2026-12-08', '10:00');
    viewIn(await sim.addLogworkOn('TNM001', '2026-12-08', LINE));
    await updateEmployee(h, 'TNM001', { logworkRequired: false });

    sim.at('2026-12-08', '10:05');
    viewIn(await sim.addLogworkOn('TNM001', '2026-12-08', { ...LINE, content: 'Họp' }));
    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(page.required).toBe(false);
    expect(page.days.find((x) => x.date === '2026-12-08')?.entries.map((e) => e.content)).toEqual([LINE.content, 'Họp']);
    expect((await h.repos.requests.get(request!.requestId))?.status).toBe('OPEN');

    await sim.pressDecision('TNM020', request!.requestId, 'reject');
    expect((await h.repos.requests.get(request!.requestId))?.status).toBe('REJECTED');
    const employee = (await h.repos.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    const day = h.rules.describeDay({
      employee,
      workDate: d(DAY),
      record: await sim.record('TNM001', DAY),
      leaves: [],
      calendar: workCalendar([]),
      requests: (await h.repos.requests.listInRange(d(DAY), d(DAY))).filter((r) => r.personnelId === 'TNM001'),
      shifts: h.config.shifts,
      goLiveDate: h.config.goLiveDate,
      now: h.clock.now(),
    });
    expect(day.dayViolations).toEqual(['NO_LOGWORK']);
  });
});

describe('Bộ chọn người của trang Logwork', () => {
  it('Head thấy người tự nguyện cùng Unit; Admin, CEO thấy mọi người Active; Member chỉ thấy chính mình', async () => {
    const { h, sim } = await setup();
    await updateEmployee(h, 'TNM012', { active: false, endDate: d('2026-12-01') });
    expect(await sim.logworkPeople('TNM011')).toEqual(['TNM003', 'TNM011']);
    expect(await sim.logworkPeople('TNM010')).toEqual(['TNM001', 'TNM010']);
    const everyone = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM020', 'TNM021', 'TNM030'];
    expect(await sim.logworkPeople('TNM020')).toEqual(everyone);
    expect(await sim.logworkPeople('TNM030')).toEqual(everyone);
    expect(await sim.logworkPeople('TNM002')).toEqual(['TNM002']);
  });
});

describe('Báo cáo tuần đếm dòng tự nguyện', () => {
  it('Head Pixel và cột Logwork của Pixel trong xếp hạng CEO đếm dòng của người tự nguyện; tuần không có dòng là 0', async () => {
    const { h, sim } = await setup();
    for (const p of ['TNM001', 'TNM003', 'TNM011']) await sim.fullDay(p, DAY, FULL_DAY);
    sim.at(DAY, '17:40');
    viewIn(await sim.addLogworkOn('TNM003', DAY, LINE));
    viewIn(await sim.addLogworkOn('TNM003', DAY, { ...LINE, content: 'Họp' }));

    h.clock.set(vn('2026-12-11', '18:15'));
    const pixel = await loadReport(h.siteDeps, { period: 'WEEKLY', audience: { role: 'Head', unit: unitOf('Pixel') }, date: d('2026-12-11') });
    expect(metricsOf(pixel, 'Logwork')).toEqual({ 'Logwork Lines': '2' });
    const ceo = await loadReport(h.siteDeps, { period: 'WEEKLY', audience: { role: 'CEO' }, date: d('2026-12-11') });
    const ranking = sectionOf(ceo, 'Unit Ranking');
    expect(ranking.kind === 'table' && ranking.rows.map((r) => [r[1], r[4]])).toEqual(
      expect.arrayContaining([
        ['Pixel', '2'],
        ['Ocean', '0'],
      ]),
    );

    const before = await loadReport(h.siteDeps, { period: 'WEEKLY', audience: { role: 'Head', unit: unitOf('Pixel') }, date: d('2026-12-04') });
    expect(metricsOf(before, 'Logwork')).toEqual({ 'Logwork Lines': '0' });
  });
});
