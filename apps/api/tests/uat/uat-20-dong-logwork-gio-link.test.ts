/**
 * Dòng logwork mang giờ và link, không có trạng thái (issue #70, ADR 0003). Giờ là lúc bấm thêm, không sửa được; các dòng
 * trong ngày xếp theo giờ. Link chỉ nhận `http(s)`. `ClickUpTasks` của ngày nhập trên site là `[HH:MM] Hạng mục — Nội dung`.
 */
import type { LogworkMonthDto } from '@hr-portal/contract';
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, d, messageIn, SiteSim, viewIn } from './support.js';

/** Thứ 2. */
const MONDAY = '2026-12-07';
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };
const FULL_DAY = { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' };
const BAD_LINK = 'Links must start with http:// or https://.';

async function setup(date: string) {
  const h = createHarness({ now: vn(date, '07:55'), employees: FIXTURE_EMPLOYEES });
  for (const name of ['HR Portal', 'Internal']) await h.repos.logworkCategories.add(name);
  return { h, sim: new SiteSim(h) };
}

function dayOn(page: LogworkMonthDto, date: string) {
  const day = page.days.find((x) => x.date === date);
  if (day === undefined) throw new Error(`Trang Logwork không có ngày ${date}`);
  return day;
}

describe('Giờ của dòng logwork (#70)', () => {
  it('dòng mới mang giờ bấm thêm; sửa nội dung, link giữ nguyên giờ', async () => {
    const { sim } = await setup(MONDAY);
    sim.at(MONDAY, '09:10');
    const added = viewIn(await sim.addLogworkOn('TNM001', MONDAY, LINE));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    expect(dayOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY).entries).toEqual([
      { lineId, addedAt: vn(MONDAY, '09:10').toISOString(), ...LINE, links: [], detail: null },
    ]);

    sim.at(MONDAY, '16:00');
    viewIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, content: 'Xong API', links: 'https://example.com/a' }));
    expect(dayOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY).entries).toEqual([
      { lineId, addedAt: vn(MONDAY, '09:10').toISOString(), category: 'HR Portal', content: 'Xong API', links: ['https://example.com/a'], detail: null },
    ]);
  });

  it('các dòng trong ngày xếp theo giờ, không theo thứ tự thêm', async () => {
    const { sim } = await setup(MONDAY);
    sim.at('2026-12-09', '08:00');
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, content: 'Ghi bù' }));
    sim.at(MONDAY, '15:00');
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, content: 'Chiều' }));
    sim.at(MONDAY, '09:00');
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, content: 'Sáng' }));

    sim.at('2026-12-09', '09:00');
    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(dayOn(page, MONDAY).entries.map((e) => e.content)).toEqual(['Sáng', 'Chiều', 'Ghi bù']);
  });
});

describe('Link của dòng logwork (#70)', () => {
  it('dòng không có link được nhận; mỗi dòng của ô Links là một link, bỏ dòng trống', async () => {
    const { sim } = await setup(MONDAY);
    sim.at(MONDAY, '10:00');
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, LINE));
    const links = ' https://github.com/tenomad/hr-portal/pull/1118 \n\nhttp://docs.example.com/spec';
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, content: 'Có link', links }));
    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(dayOn(page, MONDAY).entries.map((e) => e.links)).toEqual([
      [],
      ['https://github.com/tenomad/hr-portal/pull/1118', 'http://docs.example.com/spec'],
    ]);
  });

  it('có link không phải http(s) thì cả lượt thêm, sửa bị từ chối với lời báo về link, không ghi gì', async () => {
    const { sim } = await setup(MONDAY);
    sim.at(MONDAY, '10:00');
    const added = viewIn(await sim.addLogworkOn('TNM001', MONDAY, LINE));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'example.com/a', 'https://ok.example.com\nmailto:a@b.c']) {
      expect(messageIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, links: bad }))).toBe(BAD_LINK);
      expect(messageIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, links: bad }))).toBe(BAD_LINK);
    }
    const page = await sim.logworkPage('TNM001', '2026-12');
    expect(dayOn(page, MONDAY).entries).toEqual([expect.objectContaining({ lineId, links: [] })]);
  });
});

describe('Dòng logwork không có trạng thái (#70)', () => {
  it('lượt ghi kèm status vẫn ghi dòng, bỏ qua status; dòng lưu không có status', async () => {
    const { h, sim } = await setup(MONDAY);
    sim.at(MONDAY, '10:00');
    const added = viewIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, status: 'In Progress' }));
    const lineId = checkOutOf(added).logworkEditor!.entries[0]!.lineId;
    viewIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, status: 'Done' }));
    const stored = await h.repos.logworkEntries.listDay('TNM001', d(MONDAY));
    expect(stored).toHaveLength(1);
    expect(stored[0]).not.toHaveProperty('status');
    expect(dayOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY).entries[0]).not.toHaveProperty('status');
  });
});

describe('ClickUpTasks của ngày nhập trên site (#70)', () => {
  it('mỗi dòng [HH:MM] Hạng mục — Nội dung, link là dòng thụt vào; dòng ghi bù có cả ngày; xóa hết dòng thì rỗng', async () => {
    const { sim } = await setup(MONDAY);
    await sim.fullDay('TNM001', MONDAY, FULL_DAY);
    sim.at(MONDAY, '09:10');
    const first = viewIn(
      await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, links: 'https://github.com/tenomad/hr-portal/pull/1118\nhttps://docs.example.com/a' }),
    );
    sim.at('2026-12-09', '08:30');
    viewIn(await sim.addLogworkOn('TNM001', MONDAY, { category: 'Internal', content: 'Họp' }));
    expect((await sim.record('TNM001', MONDAY))?.clickUpTasks).toBe(
      [
        '[09:10] HR Portal — Viết API logwork',
        '  https://github.com/tenomad/hr-portal/pull/1118',
        '  https://docs.example.com/a',
        '[09/12 08:30] Internal — Họp',
      ].join('\n'),
    );

    const ids = (await sim.logworkPage('TNM001', '2026-12')).days.find((x) => x.date === MONDAY)!.entries.map((e) => e.lineId);
    expect(ids[0]).toBe(checkOutOf(first).logworkEditor!.entries[0]!.lineId);
    for (const id of ids) viewIn(await sim.deleteLogworkOn('TNM001', MONDAY, id));
    expect(await sim.record('TNM001', MONDAY)).toMatchObject({ logworkStatus: 'MISSING', clickUpTasks: null });
  });
});
