/**
 * Chi tiết dòng logwork (issue #291): mô tả dài, không bắt buộc, chữ thuần giữ xuống dòng, tối đa 5.000 ký tự sau khi cắt
 * khoảng trắng. Chỉ nằm trên HR Portal: không vào `ClickUpTasks`, không ảnh hưởng Ngày thiếu logwork. Sửa dòng không gửi
 * khóa `detail` (tab web cũ) thì giữ Chi tiết đang lưu; gửi `""` thì xóa.
 */
import type { LogworkMonthDto } from '@hr-portal/contract';
import { describe, expect, it } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { CATEGORIES, checkOutOf, d, messageIn, SiteSim, viewIn } from './support.js';

/** Thứ 2. */
const MONDAY = '2026-12-07';
const LINE = { category: 'HR Portal', content: 'Viết API logwork' };
const DETAIL = 'Bước 1: dựng route\nBước 2: viết test\n\nKết quả: xong, chờ review';
const TOO_LONG = 'Details must be 0 to 5000 characters.';

async function setup() {
  const h = createHarness({ now: vn(MONDAY, '07:55'), employees: FIXTURE_EMPLOYEES });
  for (const name of CATEGORIES) await h.repos.logworkCategories.add(name);
  const sim = new SiteSim(h);
  sim.at(MONDAY, '09:10');
  return { h, sim };
}

function entriesOn(page: LogworkMonthDto, date: string) {
  const day = page.days.find((x) => x.date === date);
  if (day === undefined) throw new Error(`Trang Logwork không có ngày ${date}`);
  return day.entries;
}

/** Thêm một dòng trên trang Logwork, trả `lineId` của dòng mới (dòng cuối theo giờ). */
async function addLine(sim: SiteSim, line: Parameters<SiteSim['addLogworkOn']>[2]): Promise<string> {
  const entries = checkOutOf(viewIn(await sim.addLogworkOn('TNM001', MONDAY, line))).logworkEditor!.entries;
  return entries[entries.length - 1]!.lineId;
}

const detailsOn = async (sim: SiteSim, viewer = 'TNM001') =>
  entriesOn(await sim.logworkPage('TNM001', '2026-12', viewer), MONDAY).map((e) => e.detail);

describe('Thêm dòng có Chi tiết (#291)', () => {
  it('Chi tiết trả về đúng trên trang Logwork, giữ xuống dòng, cắt khoảng trắng hai đầu; không gửi detail thì null', async () => {
    const { sim } = await setup();
    const lineId = await addLine(sim, { ...LINE, detail: `  \n${DETAIL}\n  ` });
    await addLine(sim, { ...LINE, content: 'Không chi tiết' });
    const entries = entriesOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY);
    expect(entries[0]).toEqual({ lineId, addedAt: vn(MONDAY, '09:10').toISOString(), ...LINE, links: [], detail: DETAIL });
    expect(entries[1]!.detail).toBeNull();
  });

  it('Chi tiết chỉ có khoảng trắng thì lưu null', async () => {
    const { sim } = await setup();
    await addLine(sim, { ...LINE, detail: ' \n\t \n ' });
    expect(await detailsOn(sim)).toEqual([null]);
  });

  it('đúng 5.000 ký tự sau khi cắt khoảng trắng được nhận; 5.001 bị từ chối với lời báo nêu khoảng, không ghi gì', async () => {
    const { sim } = await setup();
    const max = 'x'.repeat(5000);
    await addLine(sim, { ...LINE, detail: `  ${max}  ` });
    expect(messageIn(await sim.addLogworkOn('TNM001', MONDAY, { ...LINE, content: 'Quá dài', detail: 'x'.repeat(5001) }))).toBe(TOO_LONG);
    expect(await detailsOn(sim)).toEqual([max]);
  });
});

describe('Sửa Chi tiết (#291)', () => {
  it('gửi detail thì thay; không có khóa detail (tab cũ) thì giữ nguyên; detail rỗng thì xóa; giờ nhập không đổi', async () => {
    const { sim } = await setup();
    const lineId = await addLine(sim, { ...LINE, detail: DETAIL });

    sim.at(MONDAY, '16:00');
    viewIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, detail: 'Đã viết lại' }));
    expect(await detailsOn(sim)).toEqual(['Đã viết lại']);

    const oldTab = { category: 'HR Portal', content: 'Sửa từ tab cũ', links: '' };
    expect(oldTab).not.toHaveProperty('detail');
    viewIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, oldTab));
    const kept = entriesOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY);
    expect(kept).toEqual([expect.objectContaining({ lineId, content: 'Sửa từ tab cũ', detail: 'Đã viết lại' })]);

    viewIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, detail: '' }));
    const cleared = entriesOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY);
    expect(cleared).toEqual([expect.objectContaining({ lineId, detail: null, addedAt: vn(MONDAY, '09:10').toISOString() })]);
  });

  it('sửa với Chi tiết 5.001 ký tự bị từ chối, dòng giữ nguyên', async () => {
    const { sim } = await setup();
    const lineId = await addLine(sim, { ...LINE, detail: DETAIL });
    expect(messageIn(await sim.editLogworkOn('TNM001', MONDAY, lineId, { ...LINE, content: 'Đổi', detail: 'y'.repeat(5001) }))).toBe(TOO_LONG);
    expect(entriesOn(await sim.logworkPage('TNM001', '2026-12'), MONDAY)).toEqual([
      expect.objectContaining({ lineId, content: LINE.content, detail: DETAIL }),
    ]);
  });
});

describe('Ai xem được dòng thì xem được Chi tiết (#291)', () => {
  it('Head của Unit, Admin và CEO xem trang Logwork của nhân viên: thấy Chi tiết; dòng không có Chi tiết là null', async () => {
    const { sim } = await setup();
    await addLine(sim, { ...LINE, detail: DETAIL });
    await addLine(sim, { ...LINE, content: 'Không chi tiết' });
    for (const viewer of ['TNM010', 'TNM020', 'TNM030']) expect(await detailsOn(sim, viewer)).toEqual([DETAIL, null]);
  });
});

describe('Chi tiết không ảnh hưởng logwork của ngày (#291)', () => {
  it('dòng chỉ có Nội dung đóng Ngày thiếu logwork đang mở thành Has logwork', async () => {
    const { h, sim } = await setup();
    const missing = await h.repos.requests.create({
      type: 'NO_LOGWORK', personnelId: 'TNM001', workDate: d(MONDAY), shift: null, reason: '', note: null,
      status: 'OPEN', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
    });
    await addLine(sim, LINE);
    expect((await h.repos.requests.get(missing.requestId))?.status).toBe('HAS_LOGWORK');
  });

  it('ClickUpTasks của ngày không chứa Chi tiết', async () => {
    const { sim } = await setup();
    await sim.fullDay('TNM001', MONDAY, { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' });
    sim.at(MONDAY, '09:10');
    await addLine(sim, { ...LINE, detail: DETAIL });
    expect((await sim.record('TNM001', MONDAY))?.clickUpTasks).toBe('[09:10] HR Portal — Viết API logwork');
  });
});
