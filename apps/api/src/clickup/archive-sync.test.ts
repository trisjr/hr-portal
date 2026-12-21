import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { LogworkProject } from '../shared/model/logwork.js';
import type { ClickUpList } from '../shared/ports/clickup.js';
import { parseLocalDate, type IsoWeek } from '../shared/time.js';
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
    project: 'MS',
    content: 'Fix login',
    links: [],
    detail: null,
  });
  await h.repos.logworkEntries.add({
    personnelId: 'TNM001',
    workDate: parseLocalDate('2026-11-24'),
    addedAt: vn('2026-11-24', '09:00'),
    project: 'Internal',
    content: 'Sprint meeting',
    links: [],
    detail: null,
  });
  const deps = h.siteDeps as ClickUpSyncDeps;
  const person = (await h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
  const sync = () => syncWeek(deps, person, W48, 'manual');
  /** Thêm một dòng MS vào ngày `date` rồi sync tuần `week` chứa ngày đó. */
  const syncWithLine = async (date: string, week: IsoWeek) => {
    await h.repos.logworkEntries.add({
      personnelId: 'TNM001',
      workDate: parseLocalDate(date),
      addedAt: vn(date, '09:00'),
      project: 'MS',
      content: 'Plan',
      links: [],
      detail: null,
    });
    return syncWeek(deps, person, week, 'manual');
  };
  const listsOfTasks = () => [...h.clickUp.tasks.values()].map((t) => t.listId);
  return { h, sync, syncWithLine, listsOfTasks };
}

describe('List sprint cho task mới (theo Thứ 2 của tuần)', () => {
  const S37 = { id: 'L37', name: 'Sprint 37 (12/7 - 12/14)' };
  const S38 = { id: 'L38', name: 'Sprint 38 (12/14 - 12/21)' };

  test.each([
    { name: '37 trước 38', lists: [S37, S38] },
    { name: '38 trước 37', lists: [S38, S37] },
    { name: '37 đang active', lists: [{ ...S37, status: 'active' }, { ...S38, status: 'open' }] },
    { name: '38 đã đóng', lists: [{ ...S38, status: 'closed' }, { ...S37, status: 'active' }] },
  ])('tên List là tháng/ngày, hai sprint chung ngày biên: lấy sprint bắt đầu muộn nhất ($name)', async ({ lists }) => {
    const s = await setup(lists);
    await s.syncWithLine('2026-12-07', { year: 2026, week: 50 });
    await s.syncWithLine('2026-12-14', { year: 2026, week: 51 });
    expect(s.listsOfTasks()).toEqual(['L37', 'L38']);
  });

  test('List có khoảng ngày phủ Thứ 2 thắng List sprint đang active, kể cả khi đã đóng; nhiều List khớp thì lấy List bắt đầu muộn nhất', async () => {
    const s = await setup([
      { id: 'L22', name: 'Sprint 22 (11/16 - 11/29)', status: 'closed' },
      { id: 'L23', name: 'Sprint 23 hotfix (11/23 - 11/27)', status: 'closed' },
      { id: 'L24', name: 'Sprint 24 (11/30 - 12/13)', status: 'active' },
    ]);
    expect((await s.sync()).outcome).toBe('synced');
    expect(s.listsOfTasks()).toEqual(['L23', 'L23']);
  });

  test('khoảng ngày vắt qua năm mới', async () => {
    const h = await setup([
      { id: 'L1', name: 'Sprint 1 (12/28 - 1/10)' },
      { id: 'LA', name: 'Sprint active', status: 'active' },
    ]);
    const result = await h.syncWithLine('2027-01-04', { year: 2027, week: 1 });
    expect(result.outcome).toBe('synced');
    expect(h.listsOfTasks()).toEqual(['L1']);
  });

  test('sprint vắt qua năm mới, Thứ 2 nằm ở năm cũ', async () => {
    const s = await setup([
      { id: 'L1', name: 'Sprint 1 (12/28 - 1/4)' },
      { id: 'LA', name: 'Sprint active', status: 'active' },
    ]);
    await s.syncWithLine('2026-12-28', { year: 2026, week: 53 });
    expect(s.listsOfTasks()).toEqual(['L1']);
  });

  test('không List nào phủ Thứ 2: List "sprint" đang active', async () => {
    const s = await setup([
      { id: 'LO', name: 'Sprint 30 (2/1 - 2/14)', status: 'open' },
      { id: 'LA', name: 'SPRINT current', status: 'Active' },
      { id: 'LB', name: 'Backlog', status: 'active' },
    ]);
    await s.sync();
    expect(s.listsOfTasks()).toEqual(['LA', 'LA']);
  });

  test.each(['Sprint 24 (30/11 - 13/12)', 'Sprint 24 (2/30 - 12/31)'])(
    'khoảng ngày có tháng hoặc ngày không tồn tại thì coi như không có khoảng ngày: %s',
    async (name) => {
      const s = await setup([
        { id: 'LX', name, status: 'open' },
        { id: 'LA', name: 'Sprint current', status: 'active' },
      ]);
      await s.sync();
      expect(s.listsOfTasks()).toEqual(['LA', 'LA']);
    },
  );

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

  test('hai lần sync chồng nhau của cùng người, cùng tuần: mỗi dự án đúng một task', async () => {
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

  describe('mã ClickUp của dự án (#244)', () => {
    /** Tên và dòng tiêu đề `#` của các task, theo tên task. */
    const tasksOf = (s: Awaited<ReturnType<typeof setup>>) =>
      [...s.h.clickUp.tasks.values()]
        .map((t) => ({ name: t.name, heading: t.markdownDescription.split('\n')[0] }))
        .sort((a, b) => a.name.localeCompare(b.name));

    test('dự án có mã: tên task và tiêu đề # dùng mã; dự án không có mã giữ tên; link task vẫn theo tên dự án', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkProjects.add('MS', { code: 'MSX' });
      await s.h.repos.logworkProjects.add('Internal');
      const result = await s.sync();
      expect(tasksOf(s)).toEqual([
        { name: 'Internal - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — Internal' },
        { name: 'MSX - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — MSX' },
      ]);
      expect(result.tasks.map((t) => t.project).sort()).toEqual(['Internal', 'MS']);
    });

    test('dự án đã ngừng dùng mà có mã vẫn dùng mã; tên trên dòng khác hoa thường vẫn khớp', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      const ms = (await s.h.repos.logworkProjects.add('ms', { code: 'MSX' })) as LogworkProject;
      await s.h.repos.logworkProjects.update(ms.id, { active: false });
      await s.h.repos.logworkProjects.add('INTERNAL', { code: 'INT' });
      expect((await s.sync()).outcome).toBe('synced');
      expect(tasksOf(s).map((t) => t.name)).toEqual([
        'INT - Nguyễn Văn A - 2026-W48 - Logwork',
        'MSX - Nguyễn Văn A - 2026-W48 - Logwork',
      ]);
    });

    test('tên trên dòng không khớp dự án nào (đã đổi tên): dùng tên trên dòng, sync không lỗi', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkProjects.add('Microservices', { code: 'MSX' });
      expect((await s.sync()).outcome).toBe('synced');
      expect(tasksOf(s).map((t) => t.name)).toEqual([
        'Internal - Nguyễn Văn A - 2026-W48 - Logwork',
        'MS - Nguyễn Văn A - 2026-W48 - Logwork',
      ]);
    });

    test('mô tả của dự án không có trong tên hay nội dung task (#245)', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      await s.h.repos.logworkProjects.add('MS', { code: 'MSX', description: 'Mô tả dự án MS' });
      await s.h.repos.logworkProjects.add('Internal', { description: 'Mô tả dự án Internal' });
      expect((await s.sync()).outcome).toBe('synced');
      const tasks = [...s.h.clickUp.tasks.values()];
      expect(tasks).toHaveLength(2);
      for (const t of tasks) expect(`${t.name}\n${t.markdownDescription}`).not.toContain('Mô tả dự án');
    });

    test('đổi mã rồi sync lại: task cũ đổi tên, không tạo task mới', async () => {
      const s = await setup([{ id: 'L24', name: 'Sprint 24', status: 'active' }]);
      const ms = (await s.h.repos.logworkProjects.add('MS', { code: 'MSX' })) as LogworkProject;
      await s.sync();
      const before = [...s.h.clickUp.tasks.keys()].sort();
      await s.h.repos.logworkProjects.update(ms.id, { code: 'M' });
      expect((await s.sync()).outcome).toBe('synced');
      expect([...s.h.clickUp.tasks.keys()].sort()).toEqual(before);
      expect(tasksOf(s)).toEqual([
        { name: 'Internal - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — Internal' },
        { name: 'M - Nguyễn Văn A - 2026-W48 - Logwork', heading: '# Logwork 2026-W48 — Nguyễn Văn A — M' },
      ]);
    });
  });

  describe('gán bản lưu cho người có logwork, khớp theo email (ADR 0016)', () => {
    const SPRINT = [{ id: 'L24', name: 'Sprint 24', status: 'active' }];
    const assigneesOf = (s: Awaited<ReturnType<typeof setup>>) => [...s.h.clickUp.tasks.values()].map((t) => t.assignees);

    test('email trùng một member (khác hoa thường): task tạo mới và task ghi đè đều được gán cho member đó', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('TNM001@Tenomad.TEST', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
    });

    test('bản lưu đã có từ trước, chưa gán ai: lần sync sau ghi đè và gán', async () => {
      const s = await setup(SPRINT);
      await s.sync();
      expect(assigneesOf(s)).toEqual([[], []]);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(s.h.clickUp.calls.filter((c) => c.op === 'updateTask')).toHaveLength(2);
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
    });

    test('không member nào trùng email: task ghi không gán ai, vẫn synced, ghi log cảnh báo', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('khac@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([[], []]);
      expect(s.h.logger.lines.some((l) => l.startsWith('INFO Cảnh báo: không có member ClickUp trùng email') && l.includes('TNM001'))).toBe(true);
    });

    test('tra member lỗi: task ghi không gán ai, vẫn synced, ghi log lỗi', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      s.h.clickUp.membersFail = true;
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([[], []]);
      expect(s.h.logger.lines.some((l) => l.startsWith('ERROR Không tra được member ClickUp') && l.includes('TNM001'))).toBe(true);
    });

    test('lượt sync ghi nhiều task chỉ tra member một lần; lượt sync không ghi task nào thì không tra', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      await s.sync();
      expect(s.h.clickUp.calls.filter((c) => c.op === 'createTask')).toHaveLength(2);
      expect(s.h.clickUp.calls.filter((c) => c.op === 'listMembers')).toHaveLength(1);

      s.h.clickUp.calls.length = 0;
      const person = (await s.h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
      const W50 = { year: 2026, week: 50 };
      expect((await syncWeek(s.h.siteDeps as ClickUpSyncDeps, person, W50, 'manual')).outcome).toBe('synced');
      expect(s.h.clickUp.calls).toEqual([]);
    });

    test('không có List sprint để tạo task: không tra member', async () => {
      const s = await setup([{ id: 'LB', name: 'Backlog', status: 'active' }]);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('failed');
      expect(s.h.clickUp.calls.map((c) => c.op)).not.toContain('listMembers');
    });

    test('người chưa bật Sync ClickUp: không tra member', async () => {
      const s = await setup(SPRINT, { enabled: false });
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('off');
      expect(s.h.clickUp.calls.map((c) => c.op)).not.toContain('listMembers');
    });

    test('ghi đè giữ assignee người khác thêm tay trên ClickUp', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      await s.sync();
      for (const t of s.h.clickUp.tasks.values()) t.assignees.push('777');
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([
        ['183', '777'],
        ['183', '777'],
      ]);
    });

    test.each(['enable', 'manual', 'auto'] as const)('lối vào %s cũng gán (mọi lối vào đi qua syncWeek)', async (trigger) => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      const person = (await s.h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
      expect((await syncWeek(s.h.siteDeps as ClickUpSyncDeps, person, W48, trigger)).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
    });
  });

  describe('lưu tài khoản ClickUp đã khớp để lần sau không tra member (ADR 0016)', () => {
    const SPRINT = [{ id: 'L24', name: 'Sprint 24', status: 'active' }];
    const assigneesOf = (s: Awaited<ReturnType<typeof setup>>) => [...s.h.clickUp.tasks.values()].map((t) => t.assignees);
    const memberCalls = (s: Awaited<ReturnType<typeof setup>>) => s.h.clickUp.calls.filter((c) => c.op === 'listMembers').length;

    test('lần sync đầu khớp thì lưu; lần sau gán theo ID đã lưu, không tra member', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual({
        personnelId: 'TNM001',
        email: 'tnm001@tenomad.test',
        clickUpUserId: '183',
        matchedAt: s.h.clock.now(),
      });

      s.h.clickUp.calls.length = 0;
      s.h.clickUp.members.clear();
      for (const t of s.h.clickUp.tasks.values()) t.assignees.length = 0;
      expect((await s.sync()).outcome).toBe('synced');
      expect(memberCalls(s)).toBe(0);
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
    });

    test('email đã khớp chỉ khác hoa thường với email hiện tại: vẫn dùng ID đã lưu, không tra member', async () => {
      const s = await setup(SPRINT);
      const link = { personnelId: 'TNM001', email: 'TNM001@Tenomad.TEST', clickUpUserId: '200', matchedAt: new Date('2026-12-01T01:00:00Z') };
      await s.h.repos.clickUpUserLinks.save(link);
      expect((await s.sync()).outcome).toBe('synced');
      expect(memberCalls(s)).toBe(0);
      expect(assigneesOf(s)).toEqual([['200'], ['200']]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(link);
    });

    test('email nhân viên đã đổi từ lúc lưu: tra member, kết quả khớp mới thay dòng cũ', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save({ personnelId: 'TNM001', email: 'cu@tenomad.test', clickUpUserId: '100', matchedAt: new Date('2026-12-01T01:00:00Z') });
      s.h.clickUp.members.set('cu@tenomad.test', '100');
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(memberCalls(s)).toBe(1);
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual({
        personnelId: 'TNM001',
        email: 'tnm001@tenomad.test',
        clickUpUserId: '183',
        matchedAt: s.h.clock.now(),
      });
    });

    test('email đã đổi và không member nào trùng email mới: xóa dòng cũ, task không gán ai, vẫn synced', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save({ personnelId: 'TNM001', email: 'cu@tenomad.test', clickUpUserId: '100', matchedAt: new Date('2026-12-01T01:00:00Z') });
      s.h.clickUp.members.set('cu@tenomad.test', '100');
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([[], []]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toBeNull();
    });

    test('không khớp và chưa có dòng nào: không lưu gì, lần sync sau tra member lại', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.members.set('khac@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('synced');
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toBeNull();
      expect((await s.sync()).outcome).toBe('synced');
      expect(memberCalls(s)).toBe(2);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toBeNull();
    });

    test('tra member lỗi khi dòng đã lưu đã cũ: giữ nguyên dòng, task không gán ai, vẫn synced', async () => {
      const s = await setup(SPRINT);
      const stale = { personnelId: 'TNM001', email: 'cu@tenomad.test', clickUpUserId: '100', matchedAt: new Date('2026-12-01T01:00:00Z') };
      await s.h.repos.clickUpUserLinks.save(stale);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      s.h.clickUp.membersFail = true;
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([[], []]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(stale);
    });

    test('người chưa bật Sync ClickUp: không gọi ClickUp, không lưu, không đổi dòng đã có', async () => {
      const s = await setup(SPRINT, { enabled: false });
      const stale = { personnelId: 'TNM001', email: 'cu@tenomad.test', clickUpUserId: '100', matchedAt: new Date('2026-12-01T01:00:00Z') };
      await s.h.repos.clickUpUserLinks.save(stale);
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      expect((await s.sync()).outcome).toBe('off');
      expect(s.h.clickUp.calls).toEqual([]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(stale);
    });
  });

  describe('ClickUp không nhận ID đã lưu: người đã rời Workspace (ADR 0016)', () => {
    const SPRINT = [{ id: 'L24', name: 'Sprint 24', status: 'active' }];
    const assigneesOf = (s: Awaited<ReturnType<typeof setup>>) => [...s.h.clickUp.tasks.values()].map((t) => t.assignees);
    const callsOf = (s: Awaited<ReturnType<typeof setup>>, op: string) => s.h.clickUp.calls.filter((c) => c.op === op).length;
    const LINK = { personnelId: 'TNM001', email: 'tnm001@tenomad.test', clickUpUserId: '100', matchedAt: new Date('2026-12-01T01:00:00Z') };
    const warned = (s: Awaited<ReturnType<typeof setup>>) =>
      s.h.logger.lines.some((l) => l.startsWith('INFO Cảnh báo: ClickUp không nhận người được gán') && l.includes('TNM001'));
    /** ClickUp trả lỗi khi ghi task gán người đã rời Workspace, hoặc ghi task mà lặng lẽ bỏ người đó. */
    const REPLIES = ['error', 'dropped'] as const;

    test.each(REPLIES)('tạo task (ClickUp %s): xóa ID đã lưu, task ghi không gán ai, vẫn synced, ghi log cảnh báo', async (reply) => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      s.h.clickUp.formerMembers.add('100');
      s.h.clickUp.formerMemberReply = reply;
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([[], []]);
      expect(await s.h.repos.clickUpArchives.listWeek('TNM001', W48)).toHaveLength(2);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toBeNull();
      expect(warned(s)).toBe(true);
    });

    test.each(REPLIES)('ghi đè task (ClickUp %s): xóa ID đã lưu, task vẫn được ghi đè, không gán ai, vẫn synced, ghi log cảnh báo', async (reply) => {
      const s = await setup(SPRINT);
      await s.sync();
      await s.h.repos.logworkProjects.add('MS', { code: 'MSX' });
      await s.h.repos.clickUpUserLinks.save(LINK);
      s.h.clickUp.formerMembers.add('100');
      s.h.clickUp.formerMemberReply = reply;
      s.h.clickUp.calls.length = 0;
      expect((await s.sync()).outcome).toBe('synced');
      expect(callsOf(s, 'createTask')).toBe(0);
      expect(assigneesOf(s)).toEqual([[], []]);
      expect([...s.h.clickUp.tasks.values()].map((t) => t.name)).toContain('MSX - Nguyễn Văn A - 2026-W48 - Logwork');
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toBeNull();
      expect(warned(s)).toBe(true);
    });

    test('lần sync sau khi đã xóa ID: tra member lại, khớp thì gán và lưu', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      s.h.clickUp.formerMembers.add('100');
      await s.sync();
      s.h.clickUp.members.set('tnm001@tenomad.test', '183');
      s.h.clickUp.calls.length = 0;
      expect((await s.sync()).outcome).toBe('synced');
      expect(callsOf(s, 'listMembers')).toBe(1);
      expect(assigneesOf(s)).toEqual([['183'], ['183']]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toMatchObject({ clickUpUserId: '183' });
    });

    test('token bị từ chối khi ghi task có gán người: lỗi auth như trước, không ghi lại, giữ ID đã lưu', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      await s.sync();
      s.h.clickUp.tokenRejected = true;
      s.h.clickUp.calls.length = 0;
      expect(await s.sync()).toMatchObject({ outcome: 'failed', failure: 'auth' });
      expect(s.h.clickUp.calls.map((c) => c.op)).toEqual(['updateTask']);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(LINK);
    });

    test('task đã bị xóa trên ClickUp: tạo lại và gán như trước, giữ ID đã lưu', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      await s.sync();
      s.h.clickUp.removeTask([...s.h.clickUp.tasks.keys()][0]!);
      expect((await s.sync()).outcome).toBe('synced');
      expect(assigneesOf(s)).toEqual([['100'], ['100']]);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(LINK);
    });

    test('ClickUp lỗi 5xx khi ghi task có gán người: không ghi lại (task có thể đã được tạo), sync failed như trước, giữ ID đã lưu', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      s.h.clickUp.writesFail = true;
      const result = await s.sync();
      expect(result).toMatchObject({ outcome: 'failed', failure: 'other' });
      expect(callsOf(s, 'createTask')).toBe(2);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(LINK);
      expect(warned(s)).toBe(false);
    });

    test('task trả về không có trường assignees: không coi là ClickUp không nhận ID, giữ ID đã lưu, không cảnh báo', async () => {
      const s = await setup(SPRINT);
      await s.h.repos.clickUpUserLinks.save(LINK);
      await s.sync();
      s.h.clickUp.assigneesOmitted = true;
      s.h.clickUp.calls.length = 0;
      expect((await s.sync()).outcome).toBe('synced');
      expect(s.h.clickUp.calls.map((c) => c.op)).toEqual(['updateTask', 'updateTask']);
      expect(await s.h.repos.clickUpUserLinks.get('TNM001')).toEqual(LINK);
      expect(warned(s)).toBe(false);
    });

    test('lỗi ghi khi không gán ai: không ghi lại, sync failed như trước', async () => {
      const s = await setup(SPRINT);
      s.h.clickUp.writesFail = true;
      expect((await s.sync()).outcome).toBe('failed');
      expect(callsOf(s, 'createTask')).toBe(2);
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
