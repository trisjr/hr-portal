import { expect, test } from 'vitest';
import { recordIdOf } from '../shared/model/attendance.js';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { createInMemoryRepos, type InMemoryRepos } from '../shared/fakes/in-memory-repos.js';
import { addDays, parseLocalDate as d } from '../shared/time.js';
import { isHoliday, isWorkingDay } from '../shared/calendar.js';
import { createReportDatasetLoader, datasetCalendar } from './dataset-loader.js';
import { makeRecord } from './testing/fixtures.js';
import { makeEmployee, unitOf } from '../shared/testing/fixtures.js';

const FROM = d('2026-12-07');
const TO = d('2026-12-11');
const OUT_BEFORE = addDays(FROM, -1);
const OUT_AFTER = addDays(TO, 1);
const DAYS = [OUT_BEFORE, FROM, TO, OUT_AFTER];

function setup(): InMemoryRepos {
  return createInMemoryRepos(new FakeClock(new Date('2026-12-11T11:00:00Z')));
}

async function seedAllLists(repos: InMemoryRepos): Promise<void> {
  for (const date of DAYS) {
    repos.leaves.seed([{ personnelId: 'TNM001', date, type: 'P', half: 'FULL_DAY' }]);
    repos.holidays.seed([{ date, name: `Lễ ${date}` }]);
    await repos.attendance.mutate(recordIdOf(date, 'TNM001'), () => makeRecord('TNM001', date));
    await repos.requests.create({
      type: 'NO_LOGWORK',
      personnelId: 'TNM001',
      workDate: date,
      shift: null,
      reason: 'x',
      note: null,
      status: 'OPEN',
      approver: null,
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });
    await repos.notifications.enqueue({ key: `CARD-${date}`, recipient: 'a@example.test', kind: 'CHECK_IN', target: 'user', workDate: date, card: {} });
  }
  // Log lọc theo ngày VN của `at`: thử đúng hai bên ranh giới 17:00Z (nửa đêm giờ VN).
  const log = (at: string, recordId: string) => ({
    at: new Date(at),
    actor: 'TNM020',
    subject: 'TNM001',
    source: 'ADMIN_PROXY' as const,
    recordId,
    field: 'OutMorning',
    oldValue: null,
    newValue: '12:00',
    reason: null,
  });
  await repos.logs.append([
    log('2026-12-06T16:59:00Z', 'ATT-before'), // 23:59 ngày 06/12: ngoài khoảng
    log('2026-12-06T17:00:00Z', 'ATT-from'), // 00:00 ngày 07/12: trong khoảng
    log('2026-12-11T16:59:00Z', 'ATT-to'), // 23:59 ngày 11/12: trong khoảng
    log('2026-12-11T17:00:00Z', 'ATT-after'), // 00:00 ngày 12/12: ngoài khoảng
  ]);
}

test('loader: lấy cả hai đầu và bỏ ngày ngoài khoảng ở mọi list có ngày', async () => {
  const repos = setup();
  await seedAllLists(repos);
  const ds = await createReportDatasetLoader(repos).load(FROM, TO);

  expect(ds.leaves.map((l) => l.date).sort()).toEqual([FROM, TO]);
  expect(ds.holidays.map((h) => h.date).sort()).toEqual([FROM, TO]);
  expect(ds.records.map((r) => r.workDate).sort()).toEqual([FROM, TO]);
  expect(ds.requests.map((r) => r.workDate).sort()).toEqual([FROM, TO]);
  expect(ds.logs.map((l) => l.recordId).sort()).toEqual(['ATT-from', 'ATT-to']);
  expect(ds.notifications.map((n) => n.workDate).sort()).toEqual([FROM, TO]);
});

test('loader: dataset mang đúng from và to', async () => {
  const ds = await createReportDatasetLoader(setup()).load(FROM, TO);
  expect([ds.from, ds.to]).toEqual([FROM, TO]);
  expect(ds.records).toEqual([]);
});

test('loader: employees gồm cả người không Active', async () => {
  const repos = setup();
  // `seed` đặt lại `id`, nên truyền thẳng Employee đầy đủ là đủ.
  repos.employees.seed([
    makeEmployee({ personnelId: 'TNM001', unit: unitOf('Mountain') }),
    makeEmployee({ personnelId: 'TNM002', unit: unitOf('Mountain'), active: false, endDate: d('2026-11-30') }),
  ]);
  const ds = await createReportDatasetLoader(repos).load(FROM, TO);
  expect(ds.employees.map((e) => e.personnelId).sort()).toEqual(['TNM001', 'TNM002']);
});

test('loader: một repo lỗi thì load reject', async () => {
  const repos = setup();
  const broken = {
    ...repos,
    leaves: { listInRange: () => Promise.reject(new Error('Graph 503')) },
  };
  await expect(createReportDatasetLoader(broken).load(FROM, TO)).rejects.toThrow('Graph 503');
});

test('datasetCalendar lấy Ngày lễ, Ngày làm thay của dataset', () => {
  const calendar = datasetCalendar({
    holidays: [{ id: 'h', date: d('2026-12-08'), name: 'Lễ' }],
    swapWorkdays: [{ id: 's', date: d('2026-12-12'), name: 'Làm bù' }],
  });
  expect(isHoliday(d('2026-12-08'), calendar)).toBe(true);
  expect(isWorkingDay(d('2026-12-09'), calendar)).toBe(true);
  expect(isWorkingDay(d('2026-12-12'), calendar)).toBe(true);
});
