// Issue #40: đi muộn không ân hạn chỉ hiện trong báo cáo 18:00, không thành thẻ trong Nhóm Admin.
import { expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { loadReport } from '../site/reports.js';
import { parseLocalDate } from '../shared/time.js';
import { LABELS } from '../reports/labels.js';
import { rankingOf } from '../../tests/uat/support.js';
import { punch, runClock } from './testing/day.js';
import { createHarness } from './testing/harness.js';

const DAY = '2026-12-08';
const D = parseLocalDate(DAY);

test('In sáng muộn 20 phút, không xin ân hạn: không thẻ nào về người đó trong Nhóm Admin, có trong mục Late của báo cáo 18:00', async () => {
  const h = createHarness({ now: vn(DAY, '07:55'), goLiveDate: D });
  await h.jobs.bootstrap();
  await runClock(h, vn(DAY, '18:01'), [
    { at: vn(DAY, '08:20'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'MORNING') },
    { at: vn(DAY, '12:00'), run: () => punch(h, 'TNM001', 'CHECK_OUT', 'MORNING') },
    { at: vn(DAY, '13:30'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'AFTERNOON') },
    { at: vn(DAY, '17:30'), run: () => punch(h, 'TNM001', 'CHECK_OUT', 'AFTERNOON') },
  ]);

  const subjects: string[] = [];
  const adminCards = h.recorder.sent.filter((s) => s.target.kind === 'adminChat');
  // Nhóm Admin chỉ có thẻ ca vắng của người khác (không bấm In); không có thẻ nào khác, kể cả cảnh báo.
  expect([...new Set(adminCards.map((s) => s.intent.kind))]).toEqual(['ABSENT_SHIFT']);
  for (const s of adminCards) {
    const requestId = 'requestId' in s.intent ? s.intent.requestId : null;
    const r = requestId === null ? null : await h.repos.requests.get(requestId);
    subjects.push(r?.personnelId ?? s.intent.kind);
  }
  // Người khác không bấm In nên có thẻ ca vắng; TNM001 thì không có thẻ nào.
  expect(subjects.length).toBeGreaterThan(0);
  expect(subjects).not.toContain('TNM001');
  expect((await h.repos.requests.listInRange(D, D)).filter((r) => r.personnelId === 'TNM001')).toEqual([]);

  h.clock.set(vn(DAY, '18:00'));
  const doc = await loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: D });
  expect(rankingOf(doc, LABELS.adminDaily.headings.late)).toEqual([
    expect.objectContaining({ label: 'Nguyễn Văn A', value: 20, note: LABELS.charts.shiftNote('morning', false) }),
  ]);
});
