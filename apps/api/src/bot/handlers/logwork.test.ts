// Lõi ghi logwork (#161): mọi luật ghi dòng logwork nằm ở `writeLogwork`, trang site và công cụ MCP cùng gọi.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../testing/fixtures.js';
import { createHarness } from '../../jobs/testing/harness.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { parseLocalDate } from '../../shared/time.js';
import { emptyRecord } from '../punches.js';
import { addFromAgent, writeLogwork } from './logwork.js';
import { discardDraft, editDraft } from './logwork-draft.js';
import { confirmDraft, confirmDrafts } from './logwork-draft-confirm.js';

/** Thứ 2. */
const DAY = '2026-12-07';
const D = parseLocalDate(DAY);

async function setup() {
  const h = createHarness({ now: vn(DAY, '17:40'), employees: FIXTURE_EMPLOYEES });
  await h.repos.logworkCategories.add('HR Portal');
  const person = (id: string) => h.people.find((p) => p.personnelId === id)!;
  const write = (id: string, w: Parameters<typeof writeLogwork>[2]) => writeLogwork(h.botDeps, person(id), w);
  return { h, write };
}

const LINE = { category: 'HR Portal', content: 'Viết API logwork', links: [] as string[] };

describe('writeLogwork', () => {
  test('thêm, sửa: trả dòng vừa ghi kèm lineId và các dòng của ngày', async () => {
    const { h, write } = await setup();
    const first = await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE });
    const stored = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(first).toEqual({ ok: true, line: stored[0], lines: stored });
    expect(stored[0]).toMatchObject({ ...LINE, workDate: D, addedAt: vn(DAY, '17:40') });

    h.clock.set(vn(DAY, '17:45'));
    const second = await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, content: 'Họp' });
    const both = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(second).toEqual({ ok: true, line: both[1], lines: both });
    const edited = await write('TNM001', {
      verb: 'editLogwork',
      workDate: D,
      lineId: stored[0]!.lineId,
      ...LINE,
      content: 'Xong API',
      links: ['https://example.com/pr/1'],
    });
    const after = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(after.map((e) => e.content)).toEqual(['Xong API', 'Họp']);
    expect(edited).toEqual({ ok: true, line: after[0], lines: after });
  });

  test('tab cũ (không có khóa detail) và tab mới sửa cùng một dòng cùng lúc: tab cũ không ghi đè Chi tiết tab mới vừa lưu', async () => {
    const { h, write } = await setup();
    const added = (await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, detail: 'Cũ' })) as { line: { lineId: string } };
    const lineId = added.line.lineId;
    // Lượt ghi lại Chi tiết cũ (tab cũ, sau khi đọc Chi tiết đang lưu) chậm lại, để tab mới chen vào nếu không xếp hàng.
    const repo = h.repos.logworkEntries;
    const update = repo.update.bind(repo);
    repo.update = async (key, fields) => {
      if (fields.detail === 'Cũ') await new Promise((r) => setTimeout(r, 20));
      return update(key, fields);
    };
    const oldTab = write('TNM001', { verb: 'editLogwork', workDate: D, lineId, ...LINE, content: 'Tab cũ' });
    const newTab = write('TNM001', { verb: 'editLogwork', workDate: D, lineId, ...LINE, content: 'Tab mới', detail: 'Mới' });
    await Promise.all([oldTab, newTab]);
    expect(await repo.listDay('TNM001', D)).toMatchObject([{ lineId, content: 'Tab mới', detail: 'Mới' }]);
  });

  test('gọi thẳng với nội dung 0 hay 501 ký tự sau khi cắt khoảng trắng: từ chối với lời báo như site, không ghi; 500 ký tự thì nhận', async () => {
    const { h, write } = await setup();
    const id = (await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE })) as { line: { lineId: string } };
    const lineId = id.line.lineId;
    const before = await h.repos.logworkEntries.listDay('TNM001', D);
    for (const content of ['', '  \n\t ', 'x'.repeat(501), ` ${'x'.repeat(501)} `]) {
      const rejected = { ok: false, message: 'Content must be 1 to 500 characters.' };
      expect(await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, content })).toEqual(rejected);
      expect(await write('TNM001', { verb: 'editLogwork', workDate: D, lineId, ...LINE, content })).toEqual(rejected);
    }
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual(before);
    const edited = await write('TNM001', { verb: 'editLogwork', workDate: D, lineId, ...LINE, content: `  ${'x'.repeat(500)}  ` });
    expect(edited).toMatchObject({ ok: true, line: { lineId, content: 'x'.repeat(500) } });
  });

  test('gọi thẳng với link không phải http(s): từ chối với lời báo về link, không ghi', async () => {
    const { h, write } = await setup();
    for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'example.com/a']) {
      expect(await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, links: ['https://ok.example.com', bad] })).toEqual({
        ok: false,
        message: 'Links must start with http:// or https://.',
      });
    }
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);
  });

  test('sửa, xóa dòng của người khác bằng đúng lineId: từ chối, dòng của người đó không đổi', async () => {
    const { h, write } = await setup();
    await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE });
    const before = await h.repos.logworkEntries.listDay('TNM001', D);
    const lineId = before[0]!.lineId;
    const gone = { ok: false, message: 'This logwork line no longer exists.' };
    expect(await write('TNM003', { verb: 'editLogwork', workDate: D, lineId, ...LINE, content: 'Ghi đè' })).toEqual(gone);
    expect(await write('TNM003', { verb: 'deleteLogwork', workDate: D, lineId })).toEqual(gone);
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toEqual(before);
    expect(await h.repos.logworkEntries.listDay('TNM003', D)).toEqual([]);
  });

  test('xóa dòng: trả các dòng còn lại; xóa dòng cuối trả rỗng và mở lại ngày thiếu logwork như hôm nay', async () => {
    const { h, write } = await setup();
    const missing = await h.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: D, shift: null, reason: '', note: null,
      status: 'OPEN', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE });
    await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, content: 'Họp' });
    expect((await h.repos.requests.get(missing.requestId))?.status).toBe('HAS_LOGWORK');
    const [first, second] = await h.repos.logworkEntries.listDay('TNM001', D);

    expect(await write('TNM001', { verb: 'deleteLogwork', workDate: D, lineId: first!.lineId })).toEqual({ ok: true, lines: [second] });
    expect(await write('TNM001', { verb: 'deleteLogwork', workDate: D, lineId: second!.lineId })).toEqual({ ok: true, lines: [] });
    expect((await h.repos.requests.get(missing.requestId))?.status).toBe('OPEN');
    expect(await h.repos.attendance.get(recordIdOf(D, 'TNM001'))).toMatchObject({ logworkStatus: 'MISSING', clickUpTasks: null });
  });

  test('hai lượt thêm qua MCP cùng requestId chạy đồng thời: cùng nội dung thì cùng một bản nháp hay dòng, bản nháp bỏ qua ngày gửi; dòng khác ngày thì lượt sau báo requestId đã dùng, không ném lỗi', async () => {
    const { h } = await setup();
    const tnm001 = h.people.find((p) => p.personnelId === 'TNM001')!;
    const add = (requestId: string, workDate = D) =>
      addFromAgent(h.siteDeps, tnm001, { verb: 'addLogwork', workDate, ...LINE }, { tokenId: '1', requestId });
    const reused = { ok: false, message: 'This requestId was already used for a different line. Send a new requestId to add a new line.' };
    const from = parseLocalDate('2026-12-01');

    // Chưa có mốc nào: bản nháp, không mang ngày nên ngày gửi khác vẫn là cùng một lượt.
    const [a, b] = await Promise.all([add('req-race'), add('req-race')]);
    expect(a).toMatchObject({ ok: true, kind: 'draft' });
    expect(b).toEqual(a);
    const [c, d] = await Promise.all([add('req-race-2'), add('req-race-2', parseLocalDate('2026-12-04'))]);
    expect(c).toMatchObject({ ok: true, kind: 'draft' });
    expect(d).toEqual(c);
    expect(await h.siteDeps.logworkDrafts.list('TNM001')).toHaveLength(2);

    // In chiều, chưa Out: dòng logwork.
    const base = emptyRecord(tnm001, D);
    await h.repos.attendance.mutate(base.recordId, () => ({ ...base, inAfternoon: vn(DAY, '13:30') }));
    const [e, f] = await Promise.all([add('req-race-3'), add('req-race-3')]);
    expect(e).toMatchObject({ ok: true, kind: 'recorded' });
    expect(f).toEqual(e);
    const [g, i] = await Promise.all([add('req-race-4'), add('req-race-4', parseLocalDate('2026-12-04'))]);
    expect(g).toMatchObject({ ok: true, kind: 'recorded' });
    expect(i).toEqual(reused);
    expect(await h.repos.logworkEntries.listRange('TNM001', from, D)).toHaveLength(2);
  });
});

describe('sửa, bỏ bản nháp chạy lần lượt với lượt xác nhận của cùng người (ADR 0011)', () => {
  async function withDraft() {
    const { h } = await setup();
    const owner = h.people.find((p) => p.personnelId === 'TNM001')!;
    // Chưa có mốc nào: thêm qua agent thành bản nháp.
    const added = await addFromAgent(h.siteDeps, owner, { verb: 'addLogwork', workDate: D, ...LINE }, { tokenId: '1', requestId: 'req-1' });
    expect(added).toMatchObject({ ok: true, kind: 'draft' });
    const [draft] = await h.siteDeps.logworkDrafts.list('TNM001');
    return { h, owner, key: { draftId: draft!.draftId } };
  }

  test('bỏ bản nháp đúng lúc đang xác nhận nó: lượt nào vào trước thì xong, lượt sau báo bản nháp không còn; không có dòng của bản nháp đã bỏ', async () => {
    const first = await withDraft();
    const [confirmed, discarded] = await Promise.all([
      confirmDraft(first.h.siteDeps, first.owner, first.key),
      discardDraft(first.h.siteDeps, first.owner, first.key),
    ]);
    expect(confirmed).toEqual({ ok: true });
    expect(discarded).toEqual({ ok: false, message: 'This draft no longer exists.' });
    expect(await first.h.repos.logworkEntries.listDay('TNM001', D)).toHaveLength(1);

    const second = await withDraft();
    const [dropped, late] = await Promise.all([
      discardDraft(second.h.siteDeps, second.owner, second.key),
      confirmDraft(second.h.siteDeps, second.owner, second.key),
    ]);
    expect(dropped).toEqual({ ok: true });
    expect(late).toEqual({ ok: false, message: 'This draft no longer exists.' });
    expect(await second.h.repos.logworkEntries.listDay('TNM001', D)).toEqual([]);
  });

  test('sửa bản nháp ngay trước khi xác nhận: dòng mang nội dung đã sửa', async () => {
    const { h, owner, key } = await withDraft();
    const [edited, confirmed] = await Promise.all([
      editDraft(h.siteDeps, owner, { ...key, ...LINE, content: 'Đã sửa' }),
      confirmDraft(h.siteDeps, owner, key),
    ]);
    expect(edited).toMatchObject({ ok: true });
    expect(confirmed).toEqual({ ok: true });
    expect((await h.repos.logworkEntries.listDay('TNM001', D)).map((e) => e.content)).toEqual(['Đã sửa']);
  });

  test('bỏ bản nháp đúng lúc đang xác nhận tất cả: không có dòng của bản nháp đã bỏ', async () => {
    const { h, owner, key } = await withDraft();
    const [confirmed, discarded] = await Promise.all([confirmDrafts(h.siteDeps, owner), discardDraft(h.siteDeps, owner, key)]);
    expect(confirmed).toEqual({ ok: true });
    expect(discarded).toEqual({ ok: false, message: 'This draft no longer exists.' });
    expect(await h.repos.logworkEntries.listDay('TNM001', D)).toHaveLength(1);
    expect(await h.siteDeps.logworkDrafts.list('TNM001')).toEqual([]);
  });
});
