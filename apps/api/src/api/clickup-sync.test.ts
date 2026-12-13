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

/**
 * Thứ 4 của tuần 2026-W50 (07/12 – 13/12), Sprint 24 đang chạy. `refreshFails`: làm mới cache sau khi ghi luôn lỗi (DB
 * vẫn ghi được), như mất kết nối lúc đọc lại.
 */
async function setup(options: { now?: Date; clickUpArchiveEnabled?: boolean; refreshFails?: boolean } = {}) {
  const h = createHarness({ now: options.now ?? vn('2026-12-09', '10:00'), clickUpArchiveEnabled: options.clickUpArchiveEnabled });
  h.clickUp.addFolder(FOLDER, [
    { id: 'L23', name: 'Sprint 23 (16/11 - 29/11)', status: 'closed' },
    { id: 'L24', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
    { id: 'LB', name: 'Backlog' },
  ]);
  const ocean = (await h.repos.units.list()).find((u) => u.name === 'Ocean')!;
  await h.repos.units.setClickUpFolder(ocean.id, FOLDER);
  await h.cache.refresh();
  if (options.refreshFails === true) {
    const failing = () => Promise.reject(new Error('mất kết nối'));
    h.siteDeps.refreshCache = failing;
    h.siteDeps.referenceData = h.buildReferenceData({ refreshCache: failing });
  }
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
  /** Bấm "Sync to ClickUp" cho tuần `week`. */
  const sync = async (week: string, upn = MEMBER, path = `/api/clickup-sync/${week}`) =>
    app.request(path, { method: 'POST', headers: { Cookie: await cookie(upn), Origin: origin } });
  const logworkMonth = async (month: string) =>
    (await app.request(`/api/logwork/${month}`, { headers: { Cookie: await cookie(MEMBER) } })).json();
  return { h, app, get, put, toggle, addLine, tasks, ocean, sync, logworkMonth };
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
      canSync: true,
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
    const s = await setup({ clickUpArchiveEnabled: false });
    expect((await s.get()).status).toBe(404);
    expect((await s.put({ enabled: true })).status).toBe(404);
  });

  test('chưa bật: tắt, chưa sync lần nào, không có task', async () => {
    const s = await setup();
    expect(await (await s.get()).json()).toEqual({
      week: '2026-W50',
      enabled: false,
      blockedReason: null,
      canSync: false,
      lastSync: null,
      tasks: [],
    });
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

describe('DB đã ghi mà làm mới cache lỗi', () => {
  test('bật: vẫn 200, cờ bật, sync tuần hiện tại', async () => {
    const s = await setup({ refreshFails: true });
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');

    const dto = await s.toggle(true);

    expect(dto).toMatchObject({ enabled: true, canSync: true, lastSync: { outcome: 'synced' } });
    expect(s.tasks().map((t) => t.name)).toEqual(['MS - Nguyễn Văn A - 2026-W50 - Logwork']);
  });

  test('tắt: vẫn 200, cờ tắt', async () => {
    const s = await setup();
    await s.toggle(true);
    const failing = () => Promise.reject(new Error('mất kết nối'));
    s.h.siteDeps.refreshCache = failing;
    s.h.siteDeps.referenceData = s.h.buildReferenceData({ refreshCache: failing });

    const dto = await s.toggle(false);

    expect(dto).toMatchObject({ enabled: false, canSync: false });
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
      { personnelId: 'TNM001', date: parseLocalDate('2026-12-08'), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: parseLocalDate('2026-12-11'), type: 'P', half: 'MORNING' },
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

describe('sync tay một tuần', () => {
  test('tuần trước, tháng đã chốt: tạo task trong List sprint của tuần đó, không đổi logwork', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    await s.toggle(true);
    const before = (await s.logworkMonth('2026-11')) as { closed: boolean };
    expect(before.closed).toBe(true);

    const res = await s.sync('2026-W48');

    expect(res.status).toBe(200);
    expect(s.tasks().map((t) => [t.listId, t.name])).toEqual([['L23', 'MS - Nguyễn Văn A - 2026-W48 - Logwork']]);
    expect(await res.json()).toEqual({
      week: '2026-W48',
      enabled: true,
      blockedReason: null,
      canSync: true,
      lastSync: { at: vn('2026-12-09', '10:00').toISOString(), outcome: 'synced', error: null },
      tasks: [{ category: 'MS', url: s.tasks()[0]!.url }],
    });
    expect(await s.logworkMonth('2026-11')).toEqual(before);
  });
});

describe('sync tay: ghi đè, lỗi, quyền', () => {
  test('task của tuần trước bị xóa trên ClickUp: tạo task mới trong List của tuần đó, nhớ task mới', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    await s.toggle(true);
    await s.sync('2026-W48');
    const old = s.tasks()[0]!;
    s.h.clickUp.removeTask(old.id);

    const dto = (await (await s.sync('2026-W48')).json()) as ClickUpSyncWeekDto;

    const [recreated] = s.tasks();
    expect(recreated!.id).not.toBe(old.id);
    expect([recreated!.listId, recreated!.name]).toEqual(['L23', old.name]);
    expect(dto.tasks).toEqual([{ category: 'MS', url: recreated!.url }]);
    expect(((await (await s.get(MEMBER, '2026-W48')).json()) as ClickUpSyncWeekDto).tasks).toEqual(dto.tasks);
  });

  test('sync lỗi: trả ngay lỗi trong lần sync gần nhất', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    await s.toggle(true);
    s.h.clickUp.tokenRejected = true;
    const res = await s.sync('2026-W48');
    expect(res.status).toBe(200);
    expect(((await res.json()) as ClickUpSyncWeekDto).lastSync).toEqual({
      at: vn('2026-12-09', '10:00').toISOString(),
      outcome: 'failed',
      error: expect.stringContaining('401') as string,
    });
  });

  test('tuần không có dòng, không có bản lưu: không có nút, API từ chối, không gọi ClickUp', async () => {
    const s = await setup();
    await s.toggle(true);
    const calls = s.h.clickUp.calls.length;
    expect(((await (await s.get(MEMBER, '2026-W48')).json()) as ClickUpSyncWeekDto).canSync).toBe(false);
    const res = await s.sync('2026-W48');
    expect(res.status).toBe(400);
    expect(s.h.clickUp.calls.length).toBe(calls);
  });

  test('chưa bật Sync ClickUp: không có nút, API từ chối', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    expect(((await (await s.get(MEMBER, '2026-W48')).json()) as ClickUpSyncWeekDto).canSync).toBe(false);
    expect((await s.sync('2026-W48')).status).toBe(400);
    expect(s.h.clickUp.calls).toEqual([]);
  });

  test('sync tuần của người khác: 403, không gọi ClickUp', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    await s.toggle(true);
    const calls = s.h.clickUp.calls.length;
    const res = await s.sync('2026-W48', 'tnm010@tenomad.test', '/api/clickup-sync/2026-W48?person=TNM001');
    expect(res.status).toBe(403);
    expect(s.h.clickUp.calls.length).toBe(calls);
  });

  test('không có Origin: 403', async () => {
    const s = await setup();
    await s.addLine('2026-11-24', '09:00', 'MS', 'Fix export');
    await s.toggle(true);
    const res = await s.app.request('/api/clickup-sync/2026-W48', { method: 'POST', headers: { Cookie: await sessionCookie(s.h.siteDeps, MEMBER) } });
    expect(res.status).toBe(403);
  });

  test('tuần sai định dạng: 404', async () => {
    const s = await setup();
    expect((await s.sync('2026-48')).status).toBe(404);
  });
});

describe('sync chồng nhau', () => {
  test('hai lần sync tay và một lần bật cùng lúc của một người, một tuần: mỗi hạng mục đúng một task', async () => {
    const s = await setup();
    // Bật khi tuần chưa có dòng: chưa tạo task nào.
    await s.toggle(true);
    expect(s.tasks()).toEqual([]);
    await s.addLine('2026-12-07', '09:15', 'MS', 'Fix login');
    await s.addLine('2026-12-08', '14:00', 'Internal', 'Sprint meeting');
    // ClickUp trả lời chậm: lần sync đầu còn đang đọc List thì hai lần kia đã tới.
    const listLists = s.h.clickUp.listLists.bind(s.h.clickUp);
    s.h.clickUp.listLists = async (folderId) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return listLists(folderId);
    };

    const replies = await Promise.all([s.sync('2026-W50'), s.sync('2026-W50'), s.put({ enabled: true })]);

    expect(replies.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(s.tasks().map((t) => t.name).sort()).toEqual([
      'Internal - Nguyễn Văn A - 2026-W50 - Logwork',
      'MS - Nguyễn Văn A - 2026-W50 - Logwork',
    ]);
    const dto = (await (await s.get(MEMBER, '2026-W50')).json()) as ClickUpSyncWeekDto;
    expect(dto.tasks.map((t) => t.category)).toEqual(['Internal', 'MS']);
  });
});
