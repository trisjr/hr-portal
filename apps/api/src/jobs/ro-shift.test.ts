// ADR 0001 (#33): ca có In mà thiếu Out thành Ro khi khung Out đóng; không thẻ giải trình, không vi phạm.
import { describe, expect, test } from 'vitest';
import { submitProxy } from '../bot/commands/proxy.js';
import { vn } from '../bot/testing/fixtures.js';
import { workCalendar } from '../shared/calendar.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { parseLocalDate, parseLocalTime } from '../shared/time.js';
import { punch, runClock, sentCards } from './testing/day.js';
import { createHarness, type Harness } from './testing/harness.js';

const D = parseLocalDate('2026-12-08');
const record = (h: Harness) => h.repos.attendance.get(recordIdOf(D, 'TNM001'));
const morningOf = async (h: Harness) => {
  const r = await record(h);
  const employee = h.people.find((p) => p.personnelId === 'TNM001')!;
  return h.rules.describeDay({
    employee,
    workDate: D,
    record: r,
    leaves: [],
    calendar: workCalendar([]),
    requests: [],
    shifts: h.config.shifts,
    goLiveDate: h.config.goLiveDate,
    now: h.clock.now(),
  }).morning;
};
const otherLabels = (h: Harness) =>
  sentCards(h)
    .map(([, , label]) => label)
    // Ca vắng 08:30, 14:00 (issue #36) có test riêng ở `absent-shifts.test.ts`.
    .filter((l) => !/^(CHECK_IN|CHECK_OUT|REPORT|ABSENT_SHIFT|ABSENT_DIGEST) /.test(l));

describe('ca thiếu Out thành Ro', () => {
  test('In 08:02, không Out sáng: 13:30 thành Ro, không thẻ, không vi phạm; hôm sau không có thẻ giải trình hay hạn 10:00', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '13:29'), [{ at: vn(D, '08:02'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'MORNING') }]);
    expect((await record(h))?.shift1Status ?? null).toBeNull();

    await runClock(h, vn(D, '13:31'));
    expect(await record(h)).toMatchObject({ inMorning: vn(D, '08:02'), outMorning: null, shift1Status: 'Ro', flags: [] });
    expect(await morningOf(h)).toMatchObject({ cell: 'Ro', violations: [] });

    await runClock(h, vn('2026-12-09', '12:00'));
    expect(otherLabels(h)).toEqual([]);
    const requests = await h.repos.requests.listInRange(D, parseLocalDate('2026-12-09'));
    expect(requests.filter((r) => r.type !== 'ABSENT_SHIFT')).toEqual([]);
  });

  test('Admin chấm hộ Out sáng 12:00 cho ca Ro: ca tính lại thành X', async () => {
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await h.jobs.bootstrap();
    await runClock(h, vn(D, '14:00'), [{ at: vn(D, '08:02'), run: () => punch(h, 'TNM001', 'CHECK_IN', 'MORNING') }]);
    expect((await record(h))?.shift1Status).toBe('Ro');

    const admin = h.people.find((p) => p.personnelId === 'TNM020')!;
    await submitProxy(h.botDeps, admin, {
      verb: 'proxy',
      mode: 'one',
      personnelId: 'TNM001',
      slot: 'outMorning',
      workDate: D,
      time: parseLocalTime('12:00'),
      reason: 'quên bấm Out',
    });
    expect(await record(h)).toMatchObject({ outMorning: vn(D, '12:00'), shift1Status: 'ON_TIME' });
    expect(await morningOf(h)).toMatchObject({ cell: 'X', violations: [] });
  });
});

describe('chốt công tháng (ADR 0001)', () => {
  test('tháng 12 chốt 10:30 ngày 01/01 dù là ngày lễ', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:25') });
    h.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '10:29'));
    expect([...h.exportStore.files.keys()]).toEqual([]);
    await runClock(h, vn('2027-01-01', '10:31'));
    expect([...h.exportStore.files.keys()]).toEqual(['BangCong_2026-12_20270101-103000.xlsx']);
  });
});
