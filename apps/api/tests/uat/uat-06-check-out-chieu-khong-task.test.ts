/**
 * UAT #6. Spec gốc mục III: "Đúng 17:30 gửi thẻ Check-out chiều (0 task) → Thẻ hiển thị cảnh báo yêu cầu cập nhật tiến độ
 * trước khi xác nhận."
 * Design: mục 10 (không có dòng logwork thì trang hiện cảnh báo; không chặn check-out; check-out mà vẫn không có thì
 * LogworkStatus = Không), mục 7 (logwork không bao giờ đổi công); ADR 0003 (dòng logwork nhập ngay trên màn).
 * Spec khác design: ô "nhập mã task" thay bằng form nhập dòng logwork trên màn (UAT 18); "trước khi xác nhận" không có
 * nghĩa là chặn: nút xác nhận vẫn còn (design mục 10). Ngày thiếu logwork do job cuối ngày tạo, thuộc phần 2.
 */
import { describe, expect, it } from 'vitest';
import { vn } from '../../src/bot/testing/fixtures.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { checkOutOf, SiteSim } from './support.js';

const DAY = '2026-12-07';

async function afternoonCard() {
  const h = createHarness({ now: vn(DAY, '07:55') });
  const sim = new SiteSim(h);
  await sim.punch('TNM001', DAY, 'CHECK_IN', 'MORNING', '08:00');
  await sim.punch('TNM001', DAY, 'CHECK_OUT', 'MORNING', '12:00');
  await sim.punch('TNM001', DAY, 'CHECK_IN', 'AFTERNOON', '13:30');
  const sent = await sim.punchView('TNM001', DAY, 'CHECK_OUT', 'AFTERNOON');
  return { h, sim, sent };
}

describe('UAT #6: màn Check-out chiều 17:30 khi chưa có logwork', () => {
  it('màn mang form logwork rỗng (hiện cảnh báo); vẫn cho Xác nhận check-out (không chặn)', async () => {
    const { sent } = await afternoonCard();
    const view = checkOutOf(sent);
    expect(view.logworkEditor?.entries).toEqual([]);
    expect(view.state).toEqual({ kind: 'open' });
  });

  it('không cập nhật mà vẫn xác nhận lúc 17:45: ghi Out, LogworkStatus Không, công vẫn X', async () => {
    const { sim, sent } = await afternoonCard();
    sim.at(DAY, '17:45');
    await sim.pressPunch('TNM001', sent);
    expect(await sim.record('TNM001', DAY)).toMatchObject({
      outAfternoon: vn(DAY, '17:45'),
      logworkStatus: 'MISSING',
      dailyCode: 'X',
      shortfallMinutes: 0,
    });
  });
});
