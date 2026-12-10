// D3 (plan P2 mục 5): HR sửa `HR_Leaves`, `HR_Holidays` sau khi thẻ đã gửi thì bản ghi và báo cáo 18:00 phản
// ánh đúng. Mọi test chạy qua cache thật của harness: thay đổi của HR chỉ thấy được sau khi cache làm mới.
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import type { ReportDocument } from '../shared/ports/reports.js';
import { parseLocalDate, type LocalDate } from '../shared/time.js';
import { runClock, sentCards } from './testing/day.js';
import { createHarness, type Harness } from './testing/harness.js';
import { loadReport } from '../site/reports.js';

const d = parseLocalDate;
const D = d('2026-12-08');

const record = (h: Harness, personnelId: string, date: LocalDate = D) => h.repos.attendance.get(recordIdOf(date, personnelId));
const statuses = async (h: Harness, personnelId: string, date: LocalDate = D) => {
  const r = await record(h, personnelId, date);
  return [r?.shift1Status ?? null, r?.shift2Status ?? null];
};

/** Báo cáo ngày Admin sau khi jobs đã gửi link (nội dung dựng lại từ dữ liệu hiện tại, như trang trên site). */
function adminDaily(h: Harness): Promise<ReportDocument> {
  const sent = h.recorder.sent.find(
    (s) => s.intent.kind === 'REPORT' && s.intent.period === 'DAILY' && s.intent.audience.role === 'Admin',
  );
  if (sent?.intent.kind !== 'REPORT') throw new Error('Chưa có báo cáo ngày Admin');
  return loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: sent.intent.workDate });
}

const listItems = (doc: ReportDocument, heading: string) => {
  const section = doc.sections.find((s) => s.heading === heading);
  return section?.kind === 'list' ? section.items.map((i) => i.text) : [];
};

describe('D3: HR sửa nghỉ phép sau khi thẻ đã gửi', () => {
  test('thêm nghỉ cả ngày lúc 10:00: vòng 5 phút tính lại bản ghi, không còn thẻ ca chiều, báo cáo 18:00 có ở mục Nghỉ phép', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '10:00'));
    expect(sentCards(h).filter(([, who]) => who === 'TNM003').map(([, , l]) => l)).toEqual(['CHECK_IN MORNING']);

    h.repos.leaves.seed([{ personnelId: 'TNM003', date: D, type: 'P', half: 'FULL_DAY' }]);
    await runClock(h, vn(D, '10:05'));
    expect(await statuses(h, 'TNM003')).toEqual(['Nghỉ phép (P)', 'Nghỉ phép (P)']);

    await runClock(h, vn(D, '18:01'));
    expect(sentCards(h).filter(([, who]) => who === 'TNM003').map(([, , l]) => l)).toEqual(['CHECK_IN MORNING']);
    expect(listItems(await adminDaily(h), 'Leave').some((t) => t.includes('Lê Văn C'))).toBe(true);
  });

  test('đổi loại nghỉ rồi xóa nghỉ: bản ghi theo dòng hiện tại của HR_Leaves', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    const [leave] = h.repos.leaves.seed([{ personnelId: 'TNM001', date: D, type: 'P', half: 'MORNING' }]);
    await h.jobs.bootstrap();
    // Người chưa bấm có bản ghi từ lần làm mới 12:00 (Q12).
    await runClock(h, vn(D, '12:01'));
    expect((await statuses(h, 'TNM001'))[0]).toBe('Nghỉ phép (P)');

    h.repos.leaves.update(leave!.id, { type: 'Ô' });
    await runClock(h, vn(D, '12:06'));
    expect((await statuses(h, 'TNM001'))[0]).toBe('Nghỉ ốm (Ô)');

    h.repos.leaves.remove(leave!.id);
    await runClock(h, vn(D, '14:06'));
    // Không có mốc In sáng, khung In sáng đã đóng lúc 12:00: Ro (ADR 0001).
    expect((await statuses(h, 'TNM001'))[0]).toBe('Vắng (Ro)');
  });

  test('HR thêm nghỉ lúc 17:59:30, sau vòng quét cuối: chuỗi 18:00 tự quét trước khi gửi link báo cáo', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '18:01'), [
      {
        at: new Date(vn(D, '17:59').getTime() + 30_000),
        run: () => Promise.resolve(h.repos.leaves.seed([{ personnelId: 'TNM002', date: D, type: 'KL', half: 'AFTERNOON' }])),
      },
    ]);
    expect((await statuses(h, 'TNM002'))[1]).toBe('Nghỉ không lương (KL)');
    expect(listItems(await adminDaily(h), 'Leave').some((t) => t.includes('Trần Thị B'))).toBe(true);
  });
});

describe('D3: ngày lễ đổi, quét lỗi', () => {
  test('bỏ ngày lễ Thứ 6 đã qua: quét lại thì ca thiếu của mọi người ngày đó thành Ro', async () => {
    const mon = d('2026-12-07');
    const fri = d('2026-12-04');
    const h = createHarness({ now: vn(mon, '10:30'), goLiveDate: d('2026-12-01') });
    const [holiday] = h.repos.holidays.seed([{ date: fri, name: 'Lễ thử' }]);
    await h.jobs.bootstrap();
    expect(await statuses(h, 'TNM001', fri)).not.toContain('Vắng (Ro)');

    h.repos.holidays.remove(holiday!.id);
    await h.jobs.rescanLeaves();
    for (const p of ['TNM001', 'TNM003', 'TNM020']) {
      expect(await statuses(h, p, fri)).toEqual(['Vắng (Ro)', 'Vắng (Ro)']);
    }
  });

  test('quét lỗi: rescanLeaves reject, giữ snapshot cũ; lần quét sau vẫn bắt được thay đổi (Q7)', async () => {
    const h = createHarness({ now: vn(D, '09:00'), goLiveDate: D });
    await h.jobs.bootstrap();
    const original = h.repos.leaves.listInRange.bind(h.repos.leaves);
    h.repos.leaves.listInRange = () => Promise.reject(new Error('Graph 503'));
    h.repos.leaves.seed([{ personnelId: 'TNM010', date: D, type: 'P', half: 'FULL_DAY' }]);

    await expect(h.jobs.rescanLeaves()).rejects.toThrow('Graph 503');
    expect(await statuses(h, 'TNM010')).toEqual([null, null]);

    h.repos.leaves.listInRange = original;
    await h.jobs.rescanLeaves();
    expect(await statuses(h, 'TNM010')).toEqual(['Nghỉ phép (P)', 'Nghỉ phép (P)']);
  });

  test('vòng quét lỗi trong tick chỉ ghi log, không làm hỏng các slot', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    h.repos.leaves.listInRange = () => Promise.reject(new Error('Graph 503'));
    await runClock(h, vn(D, '08:10'));
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'CHECK_IN')).toHaveLength(8);
    expect(h.logger.lines.some((l) => l.includes('Vòng quét nghỉ phép lỗi'))).toBe(true);
  });
});
