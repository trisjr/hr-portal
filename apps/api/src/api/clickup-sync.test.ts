import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';
import { CLICKUP_NO_FOLDER, CLICKUP_NO_UNIT } from './clickup-sync.js';

const MEMBER = 'tnm001@tenomad.test';
const FOLDER = '901813005462';

/** Thứ 4 của tuần 2026-W50 (07/12 – 13/12), Sprint 24 đang chạy. */
async function setup(options: { now?: Date; clickUpArchive?: boolean } = {}) {
  const h = createHarness({ now: options.now ?? vn('2026-12-09', '10:00'), clickUpArchive: options.clickUpArchive });
  h.clickUp.addFolder(FOLDER, [
    { id: 'L23', name: 'Sprint 23 (16/11 - 29/11)', status: 'closed' },
    { id: 'L24', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
    { id: 'LB', name: 'Backlog' },
  ]);
  const ocean = (await h.repos.units.list()).find((u) => u.name === 'Ocean')!;
  await h.repos.units.setClickUpFolder(ocean.id, FOLDER);
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const origin = new URL(h.siteDeps.config.site.baseUrl).origin;
  const cookie = (upn: string) => sessionCookie(h.siteDeps, upn);
  const get = async (upn = MEMBER, week?: string) =>
    app.request(week === undefined ? '/api/clickup-sync' : `/api/clickup-sync/${week}`, { headers: { Cookie: await cookie(upn) } });
  const put = async (body: unknown, upn = MEMBER) =>
    app.request('/api/clickup-sync', {
      method: 'PUT',
      headers: { Cookie: await cookie(upn), Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  /** Bật hoặc tắt Sync ClickUp, trả DTO của tuần hiện tại. */
  const toggle = async (enabled: boolean, upn = MEMBER) => {
    const res = await put({ enabled }, upn);
    expect(res.status).toBe(200);
    return (await res.json()) as ClickUpSyncWeekDto;
  };
  /** Thêm một dòng logwork như người đó vừa bấm thêm lúc `time` (giờ VN) ngày `addedOn`. */
  const addLine = (date: string, time: string, category: string, content: string, links: string[] = [], addedOn = date) =>
    h.repos.logworkEntries.add({
      personnelId: 'TNM001',
      workDate: parseLocalDate(date),
      addedAt: vn(addedOn, time),
      category,
      content,
      links,
    });
  const tasks = () => [...h.clickUp.tasks.values()];
  return { h, app, get, put, toggle, addLine, tasks, ocean };
}

describe('bật Sync ClickUp', () => {
  test('bật: lưu cờ và sync tuần hiện tại, mỗi hạng mục có dòng một task trong List sprint của tuần', async () => {
    const s = await setup();
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login', ['https://github.com/tenomad/hr/pull/1']);
    await s.addLine('2026-12-08', '14:00', 'Internal', 'Sprint meeting');
    await s.addLine('2026-12-07', '08:30', 'MS', 'Review PR', [], '2026-12-08');

    const dto = await s.toggle(true);

    expect(s.tasks().map((t) => [t.listId, t.name]).sort()).toEqual([
      ['L24', 'Internal - Nguyễn Văn A - 2026-W50 - Logwork'],
      ['L24', 'MS - Nguyễn Văn A - 2026-W50 - Logwork'],
    ]);
    const ms = s.tasks().find((t) => t.name.startsWith('MS'))!;
    expect(ms.markdownDescription).toBe(
      [
        '# Logwork 2026-W50 — Nguyễn Văn A — MS',
        '',
        '### Monday (2026-12-07)',
        '',
        '- [09:15] Fix login',
        '  - https://github.com/tenomad/hr/pull/1',
        '- [08/12 08:30] Review PR',
        '',
        '### Tuesday (2026-12-08)',
        '',
        '### Wednesday (2026-12-09)',
        '',
        '### Thursday (2026-12-10)',
        '',
        '### Friday (2026-12-11)',
        '',
      ].join('\n'),
    );
    expect(dto).toEqual({
      week: '2026-W50',
      enabled: true,
      blockedReason: null,
      lastSync: { at: vn('2026-12-09', '10:00').toISOString(), outcome: 'synced', error: null },
      tasks: [
        { category: 'Internal', url: s.tasks().find((t) => t.name.startsWith('Internal'))!.url },
        { category: 'MS', url: ms.url },
      ],
    });
    expect(await (await s.get()).json()).toEqual(dto);
  });
});

describe('công tắc', () => {
  test('không có CLICKUP_ARCHIVE_TOKEN: không có route', async () => {
    const s = await setup({ clickUpArchive: false });
    expect((await s.get()).status).toBe(404);
    expect((await s.put({ enabled: true })).status).toBe(404);
  });

  test('chưa bật: tắt, chưa sync lần nào, không có task', async () => {
    const s = await setup();
    expect(await (await s.get()).json()).toEqual({ week: '2026-W50', enabled: false, blockedReason: null, lastSync: null, tasks: [] });
  });

  test.each([
    ['tnm002@tenomad.test', CLICKUP_NO_UNIT],
    ['tnm003@tenomad.test', CLICKUP_NO_FOLDER],
  ])('%s (không có Unit, hoặc Unit chưa có Folder): có lý do, không bật được', async (upn, reason) => {
    const s = await setup();
    expect(((await (await s.get(upn)).json()) as ClickUpSyncWeekDto).blockedReason).toBe(reason);
    const res = await s.put({ enabled: true }, upn);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: reason });
    expect(((await (await s.get(upn)).json()) as ClickUpSyncWeekDto).enabled).toBe(false);
  });

  test('body sai: 400', async () => {
    const s = await setup();
    expect((await s.put({ enabled: 'yes' })).status).toBe(400);
    expect((await s.put({})).status).toBe(400);
  });

  test('sync lỗi khi bật: công tắc vẫn bật, lỗi hiện trong lần sync gần nhất', async () => {
    const s = await setup();
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    s.h.clickUp.tokenRejected = true;
    const dto = await s.toggle(true);
    expect(dto.enabled).toBe(true);
    expect(dto.lastSync).toEqual({ at: expect.any(String) as string, outcome: 'failed', error: expect.stringContaining('401') as string });
    expect(s.tasks()).toEqual([]);
  });

  test('tuần không có dòng và chưa có bản lưu: không tạo task, sync vẫn thành công', async () => {
    const s = await setup();
    const dto = await s.toggle(true);
    expect(dto.lastSync?.outcome).toBe('synced');
    expect(dto.tasks).toEqual([]);
    expect(s.tasks()).toEqual([]);
  });
});

describe('ghi đè bản lưu', () => {
  test('tắt: không ghi gì lên ClickUp, task cũ giữ nguyên; bật lại: ghi vào đúng task cũ, không tạo task mới', async () => {
    const s = await setup();
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    await s.toggle(true);
    const [task] = s.tasks();
    const before = { ...task! };
    const calls = s.h.clickUp.calls.length;

    const off = await s.toggle(false);
    expect(off.enabled).toBe(false);
    expect(s.h.clickUp.calls.length).toBe(calls);
    expect(s.tasks()).toEqual([before]);

    await s.addLine('2026-12-08', '10:00', 'MS', 'Deploy');
    await s.toggle(true);
    expect(s.tasks().map((t) => t.id)).toEqual([before.id]);
    expect(s.tasks()[0]!.markdownDescription).toContain('- [10:00] Deploy');
  });

  test('đổi tên ngắn: lần sync sau đổi tên task', async () => {
    const s = await setup();
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    await s.toggle(true);
    s.h.repos.employees.update(s.h.people.find((p) => p.personnelId === 'TNM001')!.id, { shortName: 'TrisJr' });
    await s.h.cache.refresh();
    await s.toggle(true);
    expect(s.tasks().map((t) => t.name)).toEqual(['MS - TrisJr - 2026-W50 - Logwork']);
    expect(s.tasks()[0]!.markdownDescription).toMatch(/^# Logwork 2026-W50 — TrisJr — MS\n/);
  });

  test('xóa hết dòng của một hạng mục rồi sync: task còn, chỉ còn các ngày', async () => {
    const s = await setup();
    const line = await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    await s.toggle(true);
    await s.h.repos.logworkEntries.remove(line);
    const dto = await s.toggle(true);
    expect(s.tasks()).toHaveLength(1);
    expect(s.tasks()[0]!.markdownDescription).toBe(
      [
        '# Logwork 2026-W50 — Nguyễn Văn A — MS',
        '',
        '### Monday (2026-12-07)',
        '',
        '### Tuesday (2026-12-08)',
        '',
        '### Wednesday (2026-12-09)',
        '',
        '### Thursday (2026-12-10)',
        '',
        '### Friday (2026-12-11)',
        '',
      ].join('\n'),
    );
    expect(dto.tasks).toEqual([{ category: 'MS', url: s.tasks()[0]!.url }]);
  });

  test('task bị xóa trên ClickUp: tạo lại task mới và nhớ task mới', async () => {
    const s = await setup();
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    await s.toggle(true);
    const old = s.tasks()[0]!;
    s.h.clickUp.removeTask(old.id);
    const dto = await s.toggle(true);
    const [recreated] = s.tasks();
    expect(recreated!.id).not.toBe(old.id);
    expect(recreated!.name).toBe(old.name);
    expect(dto.lastSync?.outcome).toBe('synced');
    expect(dto.tasks).toEqual([{ category: 'MS', url: recreated!.url }]);
  });

  test('ngày lễ và ngày nghỉ phép cả ngày không có mục; ngày nghỉ có dòng thì vẫn có', async () => {
    const s = await setup();
    s.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-10'), name: 'Lễ' }]);
    s.h.repos.leaves.seed([
      { personnelId: 'TNM001', date: parseLocalDate('2026-12-08'), type: 'P', half: 'Cả ngày' },
      { personnelId: 'TNM001', date: parseLocalDate('2026-12-11'), type: 'P', half: 'Sáng' },
    ]);
    await s.h.cache.refresh();
    await s.addLine('2026-12-10', '20:00', 'MS', 'Hotfix');
    await s.toggle(true);
    expect(s.tasks()[0]!.markdownDescription.match(/^### .*$/gm)).toEqual([
      '### Monday (2026-12-07)',
      '### Wednesday (2026-12-09)',
      '### Thursday (2026-12-10)',
      '### Friday (2026-12-11)',
    ]);
  });
});
