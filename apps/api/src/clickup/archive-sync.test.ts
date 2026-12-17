import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { LogworkCategory } from '../shared/model/logwork.js';
import type { ClickUpList } from '../shared/ports/clickup.js';
import { parseLocalDate } from '../shared/time.js';
import { syncWeek, type ClickUpSyncDeps } from './archive-sync.js';

const FOLDER = 'F1';
const W48 = { year: 2026, week: 48 };

/** TNM001 (Ocean) đã bật Sync ClickUp, có một dòng MS ngày 23/11 (Thứ 2 của 2026-W48); hôm nay là 09/12. */
async function setup(lists: (Omit<ClickUpList, 'status'> & { status?: string | null })[], o: { enabled?: boolean } = {}) {
  const h = createHarness({ now: vn('2026-12-09', '10:00'), goLiveDate: parseLocalDate('2026-11-01') });
  h.clickUp.addFolder(FOLDER, lists);
  const ocean = (await h.repos.units.list()).find((u) => u.name === 'Ocean')!;
  await h.repos.units.setClickUpFolder(ocean.id, FOLDER);
  h.repos.employees.update(h.people.find((p) => p.personnelId === 'TNM001')!.id, { clickUpSyncEnabled: o.enabled ?? true });
  await h.cache.refresh();
  await h.repos.logworkEntries.add({
    personnelId: 'TNM001',
    workDate: parseLocalDate('2026-11-23'),
    addedAt: vn('2026-11-23', '09:00'),
    category: 'MS',
    content: 'Fix login',
    links: [],
    detail: null,
  });
  await h.repos.logworkEntries.add({
    personnelId: 'TNM001',
    workDate: parseLocalDate('2026-11-24'),
    addedAt: vn('2026-11-24', '09:00'),
    category: 'Internal',
    content: 'Sprint meeting',
    links: [],
    detail: null,
  });
  const deps = h.siteDeps as ClickUpSyncDeps;
  const person = (await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
  const sync = () => syncWeek(deps, person, W48, 'manual');
  const listsOfTasks = () => [...h.clickUp.tasks.values()].map((t) => t.listId);
  return { h, sync, listsOfTasks };
}

describe('List sprint cho task mới (theo Thứ 2 của tuần)', () => {
  test('List có khoảng ngày phủ Thứ 2 thắng List sprint đang active, kể cả khi đã đóng; nhiều List khớp thì lấy List cuối', async () => {
    const s = await setup([
      { id: 'L22', name: 'Sprint 22 (16/11 - 29/11)', status: 'closed' },
      { id: 'L23', name: 'Sprint 23 hotfix (23/11 - 27/11)', status: 'closed' },
      { id: 'L24', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
    ]);
    expect((await s.sync()).outcome).toBe('synced');
    expect(s.listsOfTasks()).toEqual(['L23', 'L23']);
  });

  test('khoảng ngày vắt qua năm mới', async () => {
    const h = await setup([
      { id: 'L1', name: 'Sprint 1 (28/12 - 10/1)' },
      { id: 'LA', name: 'Sprint active', status: 'active' },
    ]);
    await h.h.repos.logworkEntries.add({
      personnelId: 'TNM001',
      workDate: parseLocalDate('2027-01-04'),
      addedAt: vn('2027-01-04', '09:00'),
      category: 'Tết',
      content: 'Plan',
      links: [],
      detail: null,
    });
    const person = (await h.h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    const result = await syncWeek(h.h.siteDeps as ClickUpSyncDeps, person, { year: 2027, week: 1 }, 'manual');
    expect(result.outcome).toBe('synced');
    expect(h.listsOfTasks()).toEqual(['L1']);
  });

  test('không List nào phủ Thứ 2: List "sprint" đang active', async () => {
    const s = await setup([
      { id: 'LO', name: 'Sprint 30 (1/2 - 14/2)', status: 'open' },
      { id: 'LA', name: 'SPRINT current', status: 'Active' },
      { id: 'LB', name: 'Backlog', status: 'active' },
    ]);
    await s.sync();
    expect(s.listsOfTasks()).toEqual(['LA', 'LA']);
  });

  test('không có List active: List "sprint" đầu tiên chưa đóng, chưa xong', async () => {
    const s = await setup([
      { id: 'LC', name: 'Sprint 20', status: 'closed' },
      { id: 'LD', name: 'Sprint 21', status: 'done' },
      { id: 'LN', name: 'Sprint 22' },
      { id: 'LP', name: 'Sprint 23', status: 'planned' },
    ]);
    await s.sync();
    expect(s.listsOfTasks()).toEqual(['LN', 'LN']);
  });

  test('không có List sprint nào: sync lỗi "no sprint list", không tạo gì', async () => {
    const s = await setup([
      { id: 'LB', name: 'Backlog', status: 'active' },
      { id: 'LC', name: 'Sprint 20', status: 'closed' },
    ]);
    const result = await s.sync();
    expect(result.outcome).toBe('failed');
    expect(result.error).toMatch(/no sprint list/i);
    expect(s.listsOfTasks()).toEqual([]);
    expect(await s.h.repos.clickUpArchives.getStatus('TNM001', W48)).toMatchObject({ outcome: 'failed' });
  });
});

describe('syncWeek', () => {
  test('người chưa bật Sync ClickUp: không gọi ClickUp, không có task', async () => {
    const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }], { enabled: false });
    expect((await s.sync()).outcome).toBe('off');
    expect(s.h.clickUp.calls).toEqual([]);
    expect(await s.h.repos.clickUpArchives.getStatus('TNM001', W48)).toBeNull();
  });

  test('hai lần sync chồng nhau của cùng người, cùng tuần: mỗi hạng mục đúng một task', async () => {
    const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
    const [a, b] = await Promise.all([s.sync(), s.sync()]);
    expect([a.outcome, b.outcome]).toEqual(['synced', 'synced']);
    expect([...s.h.clickUp.tasks.values()].map((t) => t.name).sort()).toEqual([
      'Internal - Nguyễn Văn A - 2026-W48 - Logwork',
      'MS - Nguyễn Văn A - 2026-W48 - Logwork',
    ]);
  });

  test('token bị từ chối: lỗi auth, dừng gọi ClickUp', async () => {
    const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
    s.h.clickUp.tokenRejected = true;
    const result = await s.sync();
    expect(result).toMatchObject({ outcome: 'failed', failure: 'auth' });
    expect(s.h.clickUp.calls).toHaveLength(1);
  });

  describe('mã ClickUp của hạng mục (#244)', () => {
    /** Tên và dòng tiêu đề `#` của các task, theo tên task. */
    const tasksOf = (s: Awaited<ReturnType<typeof setup>>) =>
      [...s.h.clickUp.tasks.values()]
        .map((t) => ({ name: t.name, heading: t.markdownDescription.split('\n')[0] }))
        .sort((a, b) => a.name.localeCompare(b.name));

    test('hạng mục có mã: tên task và tiêu đề # dùng mã; hạng mục không có mã giữ tên; link task vẫn theo tên hạng mục', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkCategories.add('MS', { code: 'MSX' });
      await s.h.repos.logworkCategories.add('Internal');
      const result = await s.sync();
      expect(tasksOf(s)).toEqual([
        { name: 'Internal - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — Internal' },
        { name: 'MSX - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — MSX' },
      ]);
      expect(result.tasks.map((t) => t.category).sort()).toEqual(['Internal', 'MS']);
    });

    test('hạng mục đã ngừng dùng mà có mã vẫn dùng mã; tên trên dòng khác hoa thường vẫn khớp', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      const ms = (await s.h.repos.logworkCategories.add('ms', { code: 'MSX' })) as LogworkCategory;
      await s.h.repos.logworkCategories.update(ms.id, { active: false });
      await s.h.repos.logworkCategories.add('INTERNAL', { code: 'INT' });
      expect((await s.sync()).outcome).toBe('synced');
      expect(tasksOf(s).map((t) => t.name)).toEqual([
        'INT - Nguyễn Văn A - 2026-W48 - Logwork',
        'MSX - Nguyễn Văn A - 2026-W48 - Logwork',
      ]);
    });

    test('tên trên dòng không khớp hạng mục nào (đã đổi tên): dùng tên trên dòng, sync không lỗi', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkCategories.add('Microservices', { code: 'MSX' });
      expect((await s.sync()).outcome).toBe('synced');
      expect(tasksOf(s).map((t) => t.name)).toEqual([
        'Internal - Nguyễn Văn A - 2026-W48 - Logwork',
        'MS - Nguyễn Văn A - 2026-W48 - Logwork',
      ]);
    });

    test('mô tả của hạng mục không có trong tên hay nội dung task (#245)', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkCategories.add('MS', { code: 'MSX', description: 'Mô tả hạng mục MS' });
      await s.h.repos.logworkCategories.add('Internal', { description: 'Mô tả hạng mục Internal' });
      expect((await s.sync()).outcome).toBe('synced');
      const tasks = [...s.h.clickUp.tasks.values()];
      expect(tasks).toHaveLength(2);
      for (const t of tasks) expect(`${t.name}\n${t.markdownDescription}`).not.toContain('Mô tả hạng mục');
    });

    test('đổi mã rồi sync lại: task cũ đổi tên, không tạo task mới', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      const ms = (await s.h.repos.logworkCategories.add('MS', { code: 'MSX' })) as LogworkCategory;
      await s.sync();
      const before = [...s.h.clickUp.tasks.keys()].sort();
      await s.h.repos.logworkCategories.update(ms.id, { code: 'M' });
      expect((await s.sync()).outcome).toBe('synced');
      expect([...s.h.clickUp.tasks.keys()].sort()).toEqual(before);
      expect(tasksOf(s)).toEqual([
        { name: 'Internal - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — Internal' },
        { name: 'M - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — M' },
      ]);
    });
  });

  test('Unit chưa có Folder: noFolder, không gọi ClickUp', async () => {
    const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
    const ocean = (await s.h.repos.units.list()).find((u) => u.name === 'Ocean')!;
    await s.h.repos.units.setClickUpFolder(ocean.id, null);
    expect(await s.sync()).toMatchObject({ outcome: 'noFolder', error: null });
    expect(s.h.clickUp.calls).toEqual([]);
    expect(await s.h.repos.clickUpArchives.getStatus('TNM001', W48)).toMatchObject({ outcome: 'noFolder' });
  });
});
