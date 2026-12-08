/**
 * Logwork nhập trên màn Check-out chiều (issue #58, ADR 0003). Người phải logwork thêm, sửa, xóa dòng logwork của hôm
 * nay ngay trên màn Check-out chiều; mỗi lần ghi tính lại `LogworkStatus` và `ClickUpTasks`. `Lỗi đọc` đã lưu giữ
 * nguyên khi không có lần ghi mới.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { punch, runClock } from '../../src/jobs/testing/day.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { recordIdOf } from '../../src/shared/model/attendance.js';
import { checkOutOf, d, detailOf, messageIn, readWorkbook, SiteSim, viewIn } from './support.js';

/** Thứ 2, ngày test. */
const DAY = '2026-12-07';
/** Thứ 6 có `LogworkStatus = Lỗi đọc` đã lưu. */
const READ_ERROR_DAY = '2026-12-04';
const CATEGORIES = ['HR Portal', 'Internal'];

const LINE = { category: 'HR Portal', content: 'Viết API logwork' };

const CHECK_OUT_PM = (date: string) => ({ kind: 'CHECK_OUT', workDate: d(date), shift: 'Chiều' }) as const;

/** TNM002 có `LogworkRequired = No`. */
const EMPLOYEES = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM002' ? { ...e, logworkRequired: false } : e));

/** Hạng mục `categories` do Admin thêm sẵn trong DB (#67). */
async function setup(date = DAY, categories = CATEGORIES) {
  const h = createHarness({ now: vn(date, '07:55'), employees: EMPLOYEES });
  for (const name of categories) await h.repos.logworkCategories.add(name);
  return { h, sim: new SiteSim(h) };
}

/** Admin ngừng dùng hạng mục `name`. */
async function deactivate(h: Awaited<ReturnType<typeof setup>>['h'], name: string) {
  const category = (await h.repos.logworkCategories.list()).find((c) => c.name === name)!;
  await h.repos.logworkCategories.update(category.id, { active: false });
}

/** Sáng đủ, vào ca chiều đúng giờ; trả màn Check-out chiều nhận lúc 17:30. */
async function untilCheckOut(sim: SiteSim, personnelId = 'TNM001', date = DAY) {
  await sim.punch(personnelId, date, 'CHECK_IN', 'Sáng', '08:00');
  await sim.punch(personnelId, date, 'CHECK_OUT', 'Sáng', '12:00');
  await sim.punch(personnelId, date, 'CHECK_IN', 'Chiều', '13:30');
  return sim.punchView(personnelId, date, 'CHECK_OUT', 'Chiều');
}

/** Chạy các job theo lịch tới `time` của ngày `date` (23:59 đọc lại logwork). */
async function runJobsAt(h: Awaited<ReturnType<typeof setup>>['h'], date: string, time: string) {
  h.clock.set(vn(date, time));
  await h.jobs.tick();
}

const entriesOf = (v: Parameters<typeof checkOutOf>[0]) =>
  checkOutOf(v).logworkEditor?.entries.map(({ category, content }) => ({ category, content }));

describe('Logwork trên màn Check-out chiều (#58)', () => {
  it('thêm dòng: LogworkStatus Có, ClickUpTasks là giờ và nội dung dòng, màn trả về liệt kê dòng; sửa cập nhật; xóa dòng cuối về Không', async () => {
    const { sim } = await setup();
    const shown = await untilCheckOut(sim);
    expect(checkOutOf(shown).logworkEditor).toEqual({ categories: CATEGORIES, entries: [] });

    sim.at(DAY, '17:32');
    const added = viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    expect(checkOutOf(added).state).toEqual({ kind: 'open' });
    expect(entriesOf(added)).toEqual([LINE]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      logworkStatus: 'Có',
      clickUpTasks: '[17:32] HR Portal — Viết API logwork',
    });

    sim.at(DAY, '17:33');
    const second = viewIn(await sim.pressAddLogwork('TNM001', added, { category: 'Internal', content: 'Họp' }));
    const [first] = checkOutOf(second).logworkEditor!.entries;
    const edited = viewIn(
      await sim.pressEditLogwork('TNM001', second, first!.lineId, { category: 'HR Portal', content: 'Xong API logwork' }),
    );
    expect(entriesOf(edited)).toEqual([
      { category: 'HR Portal', content: 'Xong API logwork' },
      { category: 'Internal', content: 'Họp' },
    ]);
    expect((await sim.record('TNM001', DAY))?.clickUpTasks).toBe('[17:32] HR Portal — Xong API logwork\n[17:33] Internal — Họp');

    let view = edited;
    for (const line of checkOutOf(edited).logworkEditor!.entries) {
      view = viewIn(await sim.pressDeleteLogwork('TNM001', view, line.lineId));
    }
    expect(checkOutOf(view).logworkEditor).toEqual({ categories: CATEGORIES, entries: [] });
    expect(await sim.record('TNM001', DAY)).toMatchObject({ logworkStatus: 'Không', clickUpTasks: null });
  });

  it('check-out 17:45 khi chưa có logwork vẫn ghi Out, LogworkStatus Không, màn done mang form rỗng (cảnh báo)', async () => {
    const { sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:45');
    const after = checkOutOf(await sim.pressPunch('TNM001', shown));
    expect(after.state).toEqual({ kind: 'done', outAt: vn(DAY, '17:45'), note: null });
    expect(after.logworkEditor).toEqual({ categories: CATEGORIES, entries: [] });
    expect(await sim.record('TNM001', DAY)).toMatchObject({ outAfternoon: vn(DAY, '17:45'), logworkStatus: 'Không' });
  });

  it('có dòng trước khi check-out: check-out đặt Có, màn done liệt kê dòng', async () => {
    const { sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const added = viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    sim.at(DAY, '17:40');
    const after = checkOutOf(await sim.pressPunch('TNM001', added));
    expect(after.state).toEqual({ kind: 'done', outAt: vn(DAY, '17:40'), note: null });
    expect(after.logworkEditor?.entries.map((e) => e.content)).toEqual([LINE.content]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      outAfternoon: vn(DAY, '17:40'),
      logworkStatus: 'Có',
      clickUpTasks: '[17:35] HR Portal — Viết API logwork',
    });
  });

  it('18:40 sau check-out: màn vẫn có form, dòng thêm lúc 18:40 được lưu và tính Có; job 18:00 và 23:59 giữ Có', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:45');
    await sim.pressPunch('TNM001', shown);
    await runJobsAt(h, DAY, '18:00');
    expect((await sim.record('TNM001', DAY))?.logworkStatus).toBe('Không');

    sim.at(DAY, '18:40');
    const late = await sim.viewFor('TNM001', CHECK_OUT_PM(DAY));
    expect(checkOutOf(late).state).toEqual({ kind: 'done', outAt: vn(DAY, '17:45'), note: null });
    expect(checkOutOf(late).logworkEditor).toEqual({ categories: CATEGORIES, entries: [] });
    const added = viewIn(await sim.pressAddLogwork('TNM001', late, LINE));
    expect(entriesOf(added)).toEqual([LINE]);
    expect((await sim.record('TNM001', DAY))?.logworkStatus).toBe('Có');

    await runJobsAt(h, DAY, '23:59');
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      logworkStatus: 'Có',
      clickUpTasks: '[18:40] HR Portal — Viết API logwork',
    });
  });

  // Sửa ngày đã qua (trong tháng chưa chốt) đi qua trang Logwork: UAT 19 (#59).
  it('màn hết hạn (23:59, chưa check-out) vẫn có form và thêm được dòng', async () => {
    const { sim } = await setup();
    await untilCheckOut(sim);
    sim.at(DAY, '23:59');
    const expired = await sim.viewFor('TNM001', CHECK_OUT_PM(DAY));
    expect(checkOutOf(expired).state).toEqual({ kind: 'expired', outAt: null });
    expect(checkOutOf(expired).logworkEditor).toEqual({ categories: CATEGORIES, entries: [] });
    const added = viewIn(await sim.pressAddLogwork('TNM001', expired, LINE));
    expect(checkOutOf(added).state).toEqual({ kind: 'expired', outAt: null });
    expect(entriesOf(added)).toEqual([LINE]);
    expect((await sim.record('TNM001', DAY))?.logworkStatus).toBe('Có');
  });

  it('xóa dòng cuối trong lúc check-out đang ghi: LogworkStatus cuối là Không', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const added = viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;

    // Check-out đọc logwork lúc còn 1 dòng rồi dừng; dòng bị xóa trước khi check-out ghi.
    const source = h.botDeps.logwork;
    const read = source.getDailyLogwork.bind(source);
    let checkOutRead = () => {};
    let release = () => {};
    const readDone = new Promise<void>((r) => (checkOutRead = r));
    const released = new Promise<void>((r) => (release = r));
    source.getDailyLogwork = async (employee, date) => {
      source.getDailyLogwork = read;
      const daily = await read(employee, date);
      checkOutRead();
      await released;
      return daily;
    };
    sim.at(DAY, '17:40');
    const checkOut = sim.pressPunch('TNM001', added);
    await readDone;
    const deleted = sim.pressDeleteLogwork('TNM001', added, lineId);
    await Promise.race([deleted, new Promise((r) => setTimeout(r, 50))]);
    release();
    await Promise.all([checkOut, deleted]);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      outAfternoon: vn(DAY, '17:40'),
      logworkStatus: 'Không',
      clickUpTasks: null,
    });
  });

  it('hạng mục ngoài danh sách bị từ chối: không lưu dòng, bản ghi không đổi', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const before = await sim.record('TNM001', DAY);
    expect(messageIn(await sim.pressAddLogwork('TNM001', shown, { ...LINE, category: 'Không có' }))).toBe(
      'Choose a category from the list.',
    );
    expect(await h.repos.logworkEntries.listDay('TNM001', d(DAY))).toEqual([]);
    expect(await sim.record('TNM001', DAY)).toEqual(before);
  });

  it('LogworkRequired = No: màn không có form, thêm dòng bị từ chối', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim, 'TNM002');
    expect(checkOutOf(shown).logworkEditor).toBeNull();
    sim.at(DAY, '17:35');
    const before = await sim.record('TNM002', DAY);
    expect(messageIn(await sim.pressAddLogwork('TNM002', shown, LINE))).toBe('You do not need to log work.');
    expect(await h.repos.logworkEntries.listDay('TNM002', d(DAY))).toEqual([]);
    expect(await sim.record('TNM002', DAY)).toEqual(before);
  });

  it('dữ liệu mang personnelId của người khác bị từ chối', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const before = await sim.record('TNM001', DAY);
    expect(messageIn(await sim.pressAddLogwork('TNM003', shown, LINE))).toBe('This card does not belong to you.');
    expect(await h.repos.logworkEntries.listDay('TNM001', d(DAY))).toEqual([]);
    expect(await h.repos.logworkEntries.listDay('TNM003', d(DAY))).toEqual([]);
    expect(await sim.record('TNM001', DAY)).toEqual(before);
  });

  it('sửa, xóa dòng không có của người đó ngày đó bị từ chối', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const added = viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    const before = await sim.record('TNM001', DAY);
    const gone = 'This logwork line no longer exists.';
    expect(messageIn(await sim.pressEditLogwork('TNM001', added, '999', LINE))).toBe(gone);
    expect(messageIn(await sim.pressDeleteLogwork('TNM001', added, '999'))).toBe(gone);
    expect((await h.repos.logworkEntries.listDay('TNM001', d(DAY))).map((e) => e.content)).toEqual([LINE.content]);
    expect(await sim.record('TNM001', DAY)).toEqual(before);
  });

  it('LogworkStatus Lỗi đọc đã lưu: job cả ngày (cả job cuối ngày) giữ Lỗi đọc, không tạo ngày thiếu logwork, xuất công có ngày đó', async () => {
    const { h, sim } = await setup(READ_ERROR_DAY);
    await h.jobs.bootstrap();
    await runClock(h, vn(READ_ERROR_DAY, '17:40'), [
      { at: vn(READ_ERROR_DAY, '08:00'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'Sáng') },
      { at: vn(READ_ERROR_DAY, '12:00'), run: () => punch(h, 'TNM001', 'CHECK_OUT', 'Sáng') },
      { at: vn(READ_ERROR_DAY, '13:30'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'Chiều') },
      { at: vn(READ_ERROR_DAY, '17:35'), run: () => punch(h, 'TNM001', 'CHECK_OUT', 'Chiều') },
    ]);
    // Giá trị đã lưu (thời còn đọc ClickUp), sau lần tự bấm Out chiều; từ đó không còn lần tự bấm Out chiều hay ghi dòng
    // logwork nào, và job cuối ngày chỉ đọc lại null, Không.
    await h.repos.attendance.mutate(recordIdOf(d(READ_ERROR_DAY), 'TNM001'), (r) => ({ ...r!, logworkStatus: 'Lỗi đọc' }));

    await runClock(h, vn('2026-12-05', '00:05'));
    expect(await sim.record('TNM001', READ_ERROR_DAY)).toMatchObject({ dailyCode: 'X', logworkStatus: 'Lỗi đọc' });
    expect(
      (await h.repos.requests.listInRange(d(READ_ERROR_DAY), d(READ_ERROR_DAY))).filter((r) => r.type === 'NO_LOGWORK'),
    ).toEqual([]);
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'ADMIN_ALERT' && /logwork/i.test(s.intent.message))).toEqual([]);

    expect((await sim.exportMonth('TNM020', '12/2026')).kind).toBe('view');
    const [file] = [...h.exportStore.files.values()];
    const cells = detailOf(await readWorkbook(file!), 'TNM001', 31);
    expect([cells['04-S'], cells['04-C']]).toEqual(['X', 'X']);
  });
});

describe('Hạng mục logwork do Admin quản lý (#67)', () => {
  it('hạng mục ngừng dùng: biến mất khỏi form thêm, dòng mới với nó bị từ chối, dòng đã có vẫn tính LogworkStatus', async () => {
    const { h, sim } = await setup();
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    await deactivate(h, 'HR Portal');

    const view = await sim.viewFor('TNM001', CHECK_OUT_PM(DAY));
    expect(checkOutOf(view).logworkEditor?.categories).toEqual(['Internal']);
    expect(entriesOf(view)).toEqual([LINE]);
    expect(messageIn(await sim.pressAddLogwork('TNM001', view, { ...LINE, content: 'Dòng mới' }))).toBe(
      'Choose a category from the list.',
    );
    expect((await h.repos.logworkEntries.listDay('TNM001', d(DAY))).map((e) => e.content)).toEqual([LINE.content]);

    sim.at(DAY, '17:40');
    await sim.pressPunch('TNM001', view);
    await runJobsAt(h, DAY, '23:59');
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      logworkStatus: 'Có',
      clickUpTasks: '[17:35] HR Portal — Viết API logwork',
    });
  });

  it('sửa dòng có hạng mục ngừng dùng: giữ hạng mục đó và lưu được; đổi sang hạng mục ngừng dùng khác bị từ chối', async () => {
    const { h, sim } = await setup(DAY, ['HR Portal', 'Internal', 'Meeting']);
    const shown = await untilCheckOut(sim);
    sim.at(DAY, '17:35');
    const added = viewIn(await sim.pressAddLogwork('TNM001', shown, LINE));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    await deactivate(h, 'HR Portal');
    await deactivate(h, 'Meeting');

    const edited = viewIn(await sim.pressEditLogwork('TNM001', added, lineId, { ...LINE, content: 'Xong API' }));
    expect(entriesOf(edited)).toEqual([{ category: 'HR Portal', content: 'Xong API' }]);
    expect((await sim.record('TNM001', DAY))?.clickUpTasks).toBe('[17:35] HR Portal — Xong API');

    expect(messageIn(await sim.pressEditLogwork('TNM001', edited, lineId, { ...LINE, category: 'Meeting' }))).toBe(
      'Choose a category from the list.',
    );
    expect(messageIn(await sim.pressEditLogwork('TNM001', edited, '999', LINE))).toBe('This logwork line no longer exists.');
    expect(entriesOf(await sim.viewFor('TNM001', CHECK_OUT_PM(DAY)))).toEqual([{ category: 'HR Portal', content: 'Xong API' }]);
  });

  it('không có hạng mục đang dùng: màn Check-out vẫn có form với danh sách rỗng, thêm dòng bị từ chối', async () => {
    const { h, sim } = await setup(DAY, []);
    const shown = await untilCheckOut(sim);
    expect(checkOutOf(shown).logworkEditor).toEqual({ categories: [], entries: [] });
    sim.at(DAY, '17:35');
    expect(messageIn(await sim.pressAddLogwork('TNM001', shown, LINE))).toBe('Choose a category from the list.');
    expect(await h.repos.logworkEntries.listDay('TNM001', d(DAY))).toEqual([]);
  });
});
