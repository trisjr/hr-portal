// Sync ClickUp tự động trong job cuối ngày (issue #109): tuần của ngày slot, cho mọi người đã bật Sync ClickUp.
import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { createApi } from '../api/app.js';
import { vn } from '../bot/testing/fixtures.js';
import { syncWeek, type ClickUpSyncDeps } from '../clickup/archive-sync.js';
import type { ClickUpList } from '../shared/ports/clickup.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { runClock } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

type Lists = (Omit<ClickUpList, 'status'> & { status?: string | null })[];

const SPRINT_LISTS: Lists = [
  { id: 'L24', name: 'Sprint 24 (11/30 - 12/13)', status: 'active' },
  { id: 'L25', name: 'Sprint 25 (12/14 - 12/27)' },
];

/**
 * `folders`: Folder của từng Unit, id Folder là `F-<Unit>` (mặc định chỉ Ocean có, Pixel chưa có). `enabled`: người đã
 * bật Sync ClickUp (mặc định TNM001 của Ocean). GoLiveDate là ngày của `now`, để lúc khởi động không có slot cũ chạy bù.
 */
async function setup(o: { now: Date; enabled?: string[]; folders?: Record<string, Lists> }) {
  const h = createHarness({ now: o.now, goLiveDate: parseLocalDate(new Date(o.now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)) });
  for (const [name, lists] of Object.entries(o.folders ?? { Ocean: SPRINT_LISTS })) {
    h.clickUp.addFolder(`F-${name}`, lists);
    const unit = (await h.repos.units.list()).find((u) => u.name === name)!;
    await h.repos.units.setClickUpFolder(unit.id, `F-${name}`);
  }
  for (const p of h.people) {
    h.repos.employees.update(p.id, { clickUpSyncEnabled: (o.enabled ?? ['TNM001']).includes(p.personnelId) });
  }
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  /** Trạng thái Sync ClickUp của `personnelId` cho tuần `week`, đọc qua site như chính người đó. */
  const lastSync = async (personnelId: string, week: string) => {
    const res = await app.request(`/api/clickup-sync/${week}`, {
      headers: { Cookie: await sessionCookie(h.siteDeps, `${personnelId.toLowerCase()}@tenomad.test`) },
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as ClickUpSyncWeekDto).lastSync;
  };
  return { h, lastSync };
}

/** Thêm một dòng logwork của `personnelId` cho ngày `date`, ghi lúc 17:00 ngày đó. */
const addLine = (h: Harness, personnelId: string, date: string, project: string, content: string) =>
  h.repos.logworkEntries.add({
    personnelId,
    workDate: parseLocalDate(date),
    addedAt: vn(date, '17:00'),
    project,
    content,
    links: [],
    detail: null,
  });

const tasks = (h: Harness) => [...h.clickUp.tasks.values()].map((t) => [t.listId, t.name]).sort();

/** Cảnh báo Admin đã gửi, mỗi cảnh báo một lần (tính theo bản gửi owner): `[alertId, message]`. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' && s.target.email === HARNESS_OWNER_EMAIL
      ? [[s.intent.alertId, s.intent.message] as const]
      : [],
  );

describe('Sync ClickUp trong job cuối ngày', () => {
  test('sau slot 23:59, người bật sync có bản lưu của tuần hiện tại; người tắt và người không có Folder không gọi ClickUp, người không có Folder ghi noFolder', async () => {
    const { h, lastSync } = await setup({ now: vn('2026-12-09', '23:50'), enabled: ['TNM001', 'TNM002', 'TNM003'] });
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await addLine(h, 'TNM010', '2026-12-09', 'MS', 'Review');
    await addLine(h, 'TNM003', '2026-12-09', 'Pixel app', 'Build');

    await runClock(h, vn('2026-12-10', '00:05'));

    expect(tasks(h)).toEqual([['L24', 'MS - Nguyễn Văn A - 2026-W50 - Logwork']]);
    expect(h.clickUp.calls).toEqual([
      { op: 'listLists', id: 'F-Ocean' },
      { op: 'listMembers', id: '' },
      { op: 'createTask', id: 'L24' },
    ]);
    expect(await lastSync('TNM001', '2026-W50')).toMatchObject({ outcome: 'synced', error: null });
    expect(await lastSync('TNM002', '2026-W50')).toMatchObject({ outcome: 'noFolder' });
    expect(await lastSync('TNM003', '2026-W50')).toMatchObject({ outcome: 'noFolder' });
    expect(await lastSync('TNM010', '2026-W50')).toBeNull();
  });

  test('không ai bật sync: slot không gọi ClickUp', async () => {
    const { h } = await setup({ now: vn('2026-12-09', '23:50'), enabled: [] });
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await runClock(h, vn('2026-12-10', '00:05'));
    expect(h.clickUp.calls).toEqual([]);
  });

  test('chưa có CLICKUP_ARCHIVE_TOKEN: slot không sync, kể cả người đã bật', async () => {
    const h = createHarness({ now: vn('2026-12-09', '23:50'), goLiveDate: parseLocalDate('2026-12-09'), clickUpArchiveEnabled: false });
    h.clickUp.addFolder('F-Ocean', SPRINT_LISTS);
    const ocean = (await h.repos.units.list()).find((u) => u.name === 'Ocean')!;
    await h.repos.units.setClickUpFolder(ocean.id, 'F-Ocean');
    h.repos.employees.update(h.people.find((p) => p.personnelId === 'TNM001')!.id, { clickUpSyncEnabled: true });
    await h.cache.refresh();
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await runClock(h, vn('2026-12-10', '00:05'));
    expect(h.clickUp.calls).toEqual([]);
  });

  test('slot Thứ 6 chạy bù hôm sau vẫn sync tuần của Thứ 6; không sync vào ngày nghỉ; qua tuần mới thì tuần cũ không được job sync nữa', async () => {
    const { h, lastSync } = await setup({ now: vn('2026-12-11', '23:50') });
    await addLine(h, 'TNM001', '2026-12-11', 'MS', 'Fix login');
    await runClock(h, vn('2026-12-11', '23:58'));
    // Bot chết trước 23:59 Thứ 6, khởi động lại sáng Thứ 7: slot Thứ 6 còn mở nên chạy bù.
    h.clock.set(vn('2026-12-12', '09:00'));
    h.restart();
    await h.jobs.bootstrap();
    expect(tasks(h)).toEqual([['L24', 'MS - Nguyễn Văn A - 2026-W50 - Logwork']]);
    expect(await lastSync('TNM001', '2026-W50')).toMatchObject({ outcome: 'synced', at: vn('2026-12-12', '09:00').toISOString() });

    // Dòng thêm vào Thứ 7 cho tuần đó chờ sync tay: Thứ 7, Chủ nhật không có slot, Thứ 2 chỉ sync tuần mới.
    const calls = h.clickUp.calls.length;
    await addLine(h, 'TNM001', '2026-12-12', 'Internal', 'Weekend fix');
    await runClock(h, vn('2026-12-14', '00:05'));
    expect(h.clickUp.calls.length).toBe(calls);
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-15', '00:05'));
    // Tuần cũ chỉ được đóng bản lưu.
    expect(h.clickUp.calls.slice(calls).map((c) => c.op)).toEqual(['closeTask']);
    expect(tasks(h)).toEqual([['L24', 'MS - Nguyễn Văn A - 2026-W50 - Logwork']]);
    expect(await lastSync('TNM001', '2026-W51')).toMatchObject({ outcome: 'synced' });
  });

  test('token bị từ chối (401): đúng một cảnh báo vào Nhóm Admin, không gọi ClickUp thêm trong lượt đó', async () => {
    const { h, lastSync } = await setup({
      now: vn('2026-12-09', '23:50'),
      enabled: ['TNM001', 'TNM003', 'TNM010'],
      folders: { Ocean: SPRINT_LISTS, Pixel: SPRINT_LISTS },
    });
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await addLine(h, 'TNM003', '2026-12-09', 'Pixel app', 'Build');
    await addLine(h, 'TNM010', '2026-12-09', 'MS', 'Review');
    h.clickUp.tokenRejected = true;

    await runClock(h, vn('2026-12-10', '00:05'));

    expect(h.clickUp.calls).toHaveLength(1);
    expect(alerts(h)).toEqual([['CLICKUP-AUTH-2026-12-09', expect.stringContaining('ClickUp 401') as string]]);
    expect(await lastSync('TNM001', '2026-W50')).toMatchObject({ outcome: 'failed' });
    expect(h.logger.lines.some((l) => l.startsWith('ERROR Slot lỗi'))).toBe(false);
  });

  test('lỗi khác không báo Admin: ghi vào trạng thái của người đó, ghi log, và không chặn người sau', async () => {
    const { h, lastSync } = await setup({
      now: vn('2026-12-09', '23:50'),
      enabled: ['TNM001', 'TNM003', 'TNM010'],
      folders: { Ocean: [{ id: 'LB', name: 'Backlog' }], Pixel: SPRINT_LISTS },
    });
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await addLine(h, 'TNM003', '2026-12-09', 'Pixel app', 'Build');
    await addLine(h, 'TNM010', '2026-12-09', 'MS', 'Review');

    await runClock(h, vn('2026-12-10', '00:05'));

    expect(await lastSync('TNM001', '2026-W50')).toMatchObject({ outcome: 'failed', error: expect.stringContaining('No sprint list') as string });
    expect(await lastSync('TNM003', '2026-W50')).toMatchObject({ outcome: 'synced' });
    expect(tasks(h)).toEqual([['L24', 'Pixel app - Lê Văn C - 2026-W50 - Logwork']]);
    expect(alerts(h)).toEqual([]);
    expect(h.logger.lines.some((l) => l.startsWith('ERROR Sync ClickUp lỗi') && l.includes('TNM001'))).toBe(true);
  });

  test('một người bị lỗi bất ngờ (ClickUp ném lỗi) không chặn người sau, slot không bị tính là lỗi', async () => {
    const { h, lastSync } = await setup({
      now: vn('2026-12-09', '23:50'),
      enabled: ['TNM001', 'TNM003'],
      folders: { Ocean: SPRINT_LISTS, Pixel: SPRINT_LISTS },
    });
    await addLine(h, 'TNM001', '2026-12-09', 'MS', 'Fix login');
    await addLine(h, 'TNM003', '2026-12-09', 'Pixel app', 'Build');
    const listLists = h.clickUp.listLists.bind(h.clickUp);
    h.clickUp.listLists = (folderId) => (folderId === 'F-Ocean' ? Promise.reject(new Error('socket hang up')) : listLists(folderId));

    await runClock(h, vn('2026-12-10', '00:05'));

    expect(tasks(h)).toEqual([['L24', 'Pixel app - Lê Văn C - 2026-W50 - Logwork']]);
    expect(await lastSync('TNM003', '2026-W50')).toMatchObject({ outcome: 'synced' });
    expect(alerts(h)).toEqual([]);
    expect(h.logger.lines.some((l) => l.startsWith('ERROR Slot lỗi'))).toBe(false);
    expect(h.logger.lines.some((l) => l.includes('socket hang up') && l.includes('TNM001'))).toBe(true);
  });
});

describe('đóng bản lưu của tuần làm việc liền trước trong job cuối ngày (ADR 0017)', () => {
  /** Thứ 6 11/12 (2026-W50): TNM001 có một dòng MS và bản lưu đã được job tạo. Trả thêm trạng thái đóng của mọi task. */
  async function friday(o: { enabled?: string[]; folders?: Record<string, Lists> } = {}) {
    const s = await setup({ now: vn('2026-12-11', '23:50'), ...o });
    await addLine(s.h, 'TNM001', '2026-12-11', 'MS', 'Fix login');
    /** Nhảy tới 23:50 ngày `date` rồi chạy qua slot 23:59 của ngày đó. */
    const night = async (date: string) => {
      s.h.clock.set(vn(date, '23:50'));
      await runClock(s.h, new Date(vn(date, '23:50').getTime() + 15 * 60_000));
    };
    await runClock(s.h, vn('2026-12-12', '00:05'));
    const closed = () => [...s.h.clickUp.tasks.values()].map((t) => [t.name.split(' - ').slice(0, 3).join(' - '), t.closed]);
    const closeCalls = () => s.h.clickUp.calls.filter((c) => c.op === 'closeTask').length;
    return { ...s, night, closed, closeCalls };
  }

  test('tuần chưa qua thì chưa đóng; slot Thứ 2 đóng bản lưu tuần trước, không đóng bản lưu tuần mới', async () => {
    const s = await friday();
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', false]]);
    await addLine(s.h, 'TNM001', '2026-12-14', 'MS', 'Plan');
    await s.night('2026-12-14');
    expect(s.closed()).toEqual([
      ['MS - Nguyễn Văn A - 2026-W50', true],
      ['MS - Nguyễn Văn A - 2026-W51', false],
    ]);
  });

  test('chỉ đóng một lần: task được mở lại trên ClickUp thì job hôm sau giữ nguyên', async () => {
    const s = await friday();
    await s.night('2026-12-14');
    [...s.h.clickUp.tasks.values()][0]!.closed = false;
    await s.night('2026-12-15');
    expect(s.closeCalls()).toBe(1);
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', false]]);
  });

  test('đóng lỗi: ghi log, không báo Admin, slot không lỗi; job hôm sau đóng tiếp', async () => {
    const s = await friday();
    s.h.clickUp.writesFail = true;
    await s.night('2026-12-14');
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', false]]);
    expect(alerts(s.h)).toEqual([]);
    expect(s.h.logger.lines.some((l) => l.startsWith('ERROR Không đóng được bản lưu ClickUp') && l.includes('TNM001'))).toBe(true);
    expect(s.h.logger.lines.some((l) => l.startsWith('ERROR Slot lỗi'))).toBe(false);
    s.h.clickUp.writesFail = false;
    await s.night('2026-12-15');
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', true]]);
  });

  test('task đã bị xóa trên ClickUp: coi như đã đóng, không gọi lại', async () => {
    const s = await friday();
    s.h.clickUp.removeTask([...s.h.clickUp.tasks.keys()][0]!);
    await s.night('2026-12-14');
    await s.night('2026-12-15');
    expect(s.closeCalls()).toBe(1);
  });

  test('người đã tắt Sync ClickUp: không đụng bản lưu cũ', async () => {
    const s = await friday();
    s.h.repos.employees.update(s.h.people.find((p) => p.personnelId === 'TNM001')!.id, { clickUpSyncEnabled: false });
    await s.night('2026-12-14');
    expect(s.closeCalls()).toBe(0);
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', false]]);
  });

  test('cả tuần sau là Ngày lễ: slot đầu tiên sau kỳ nghỉ đóng bản lưu của tuần làm việc cuối trước kỳ nghỉ', async () => {
    const s = await friday();
    const week51 = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
    await s.h.repos.holidays.addDates(week51.map(parseLocalDate), 'Nghỉ dài');
    await s.night('2026-12-21');
    expect(s.closed()).toEqual([['MS - Nguyễn Văn A - 2026-W50', true]]);
  });

  test('sync tay sau khi đóng: nội dung được cập nhật, task vẫn đóng', async () => {
    const s = await friday();
    await s.night('2026-12-14');
    await addLine(s.h, 'TNM001', '2026-12-11', 'MS', 'Late line');
    const person = (await s.h.siteDeps.employees.list()).find((e) => e.personnelId === 'TNM001')!;
    await syncWeek(s.h.siteDeps as ClickUpSyncDeps, person, { year: 2026, week: 50 }, 'manual');
    const [task] = [...s.h.clickUp.tasks.values()];
    expect(task!.markdownDescription).toContain('Late line');
    expect(task!.closed).toBe(true);
  });

  test('token bị từ chối lúc đóng: dừng, báo Admin một lần', async () => {
    const s = await friday();
    // Tuần mới chưa có dòng nào nên phần sync không gọi ClickUp; lời gọi đầu tiên là đóng bản lưu.
    s.h.clickUp.tokenRejected = true;
    await s.night('2026-12-14');
    expect(s.closeCalls()).toBe(1);
    expect(alerts(s.h)).toEqual([['CLICKUP-AUTH-2026-12-14', expect.stringContaining('ClickUp 401') as string]]);
  });
});
