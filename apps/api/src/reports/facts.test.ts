import { expect, test } from 'vitest';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import { parseLocalDate as d } from '../shared/time.js';
import { isEligible } from '../shared/model/employee.js';
import { buildFacts, type FactsInput } from './facts.js';
import { onTimeRate } from './metrics/rates.js';
import { ctxAt, makeDataset, makeRecord, makeRequest, PEOPLE, punch, world } from './testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { scriptedRules } from './testing/scripted-rules.js';

function input(over: Partial<FactsInput> = {}): FactsInput {
  return {
    dataset: world(),
    dates: [d('2026-12-08')],
    ctx: ctxAt('2026-12-08T11:00:00Z'),
    rules: scriptedRules(),
    shifts: SHIFTS,
    ...over,
  };
}

test('buildFacts: người AttendanceRequired = Không không có fact', () => {
  const facts = buildFacts(input());
  expect(facts.map((f) => f.personnelId)).not.toContain(PEOPLE.hoa.personnelId);
  expect(facts).toHaveLength(6);
});

test('buildFacts: người không có bản ghi vẫn có fact, chưa có mốc nào', () => {
  const fact = buildFacts(input()).find((f) => f.personnelId === PEOPLE.an.personnelId)!;
  expect(fact.shifts.every((s) => !s.hasIn && !s.hasOut && s.lateMinutes === 0)).toBe(true);
  expect(fact.shifts.map((s) => s.cell)).toEqual(['X', 'X']);
});

test('buildFacts: Unit theo record.unit, ngày không có bản ghi theo Employee.unit', () => {
  const dataset = world();
  dataset.records = [makeRecord(PEOPLE.an.personnelId, '2026-12-08', { unit: unitOf('Ocean') })];
  const facts = buildFacts(input({ dataset, dates: [d('2026-12-08'), d('2026-12-09')] }));
  const unitOn = (date: string) =>
    facts.find((f) => f.personnelId === PEOPLE.an.personnelId && f.date === d(date))!.unit?.name;
  expect(unitOn('2026-12-08')).toBe('Ocean');
  expect(unitOn('2026-12-09')).toBe('Mountain');
});

test('buildFacts: Active = Không mà EndDate = null bị loại', () => {
  const dataset = world();
  dataset.employees.push(makeEmployee({ personnelId: 'TNM800', unit: unitOf('Mountain'), active: false, endDate: null }));
  dataset.employees.push(makeEmployee({ personnelId: 'TNM801', unit: unitOf('Mountain'), active: false, endDate: d('2026-12-01') }));
  const ids = buildFacts(input({ dataset })).map((f) => f.personnelId);
  expect(ids).not.toContain('TNM800');
  expect(ids).toContain('TNM801');
});

test('buildFacts: ngoài StartDate–EndDate vẫn có fact nhưng eligible = false', () => {
  const dataset = world();
  dataset.employees.push(makeEmployee({ personnelId: 'TNM801', unit: unitOf('Mountain'), active: false, endDate: d('2026-12-01') }));
  const fact = buildFacts(input({ dataset })).find((f) => f.personnelId === 'TNM801')!;
  expect(fact.eligible).toBe(false);
  expect(fact.shifts.map((s) => s.cell)).toEqual(['—', '—']);
});

test('buildFacts: rules nhận đúng đơn, nghỉ phép của người đó ngày đó và ngày lễ trong [ngày, ngày + 31]', () => {
  const dataset = world();
  const an = PEOPLE.an.personnelId;
  dataset.holidays = [
    { id: 'h1', date: d('2026-12-04'), name: 'trước' },
    { id: 'h2', date: d('2027-01-07'), name: 'đúng +31' },
    { id: 'h3', date: d('2027-01-08'), name: 'quá +31' },
  ];
  dataset.leaves = [
    { id: 'l1', personnelId: an, date: d('2026-12-07'), type: 'P', half: 'FULL_DAY' },
    { id: 'l2', personnelId: an, date: d('2026-12-08'), type: 'Ô', half: 'MORNING' },
    { id: 'l3', personnelId: PEOPLE.binh.personnelId, date: d('2026-12-08'), type: 'P', half: 'AFTERNOON' },
  ];
  dataset.requests = [
    makeRequest({ personnelId: an, workDate: d('2026-12-08') }),
    makeRequest({ personnelId: an, workDate: d('2026-12-09') }),
    makeRequest({ personnelId: PEOPLE.binh.personnelId, workDate: d('2026-12-08') }),
  ];
  const seen: DayInput[] = [];
  const rules = scriptedRules((i) => {
    if (i.employee.personnelId === an) seen.push(i);
    return undefined;
  });
  buildFacts(input({ dataset, rules, dates: [d('2026-12-07')] }));
  const first = seen[0]!;
  expect(first.calendar.holidays).toEqual([d('2027-01-07')]);
  expect(first.leaves.map((l) => l.id)).toEqual(['l1']);
  expect(first.requests).toEqual([]);

  seen.length = 0;
  buildFacts(input({ dataset, rules, dates: [d('2026-12-08')] }));
  expect(seen[0]!.leaves.map((l) => l.id)).toEqual(['l2']);
  expect(seen[0]!.requests.map((r) => r.personnelId)).toEqual([an]);
  expect(seen[0]!.requests[0]!.workDate).toBe(d('2026-12-08'));
  // Ngày 08/12 + 31 = 08/01: ngày lễ 08/01 giờ vào cửa sổ.
  expect(seen[0]!.calendar.holidays).toEqual([d('2027-01-07'), d('2027-01-08')]);
});

test('buildFacts: lateMinutes là shiftLateMinutes của mốc In, 0 khi chưa có In', () => {
  const dataset = world();
  dataset.records = [
    makeRecord(PEOPLE.an.personnelId, '2026-12-08', {
      inMorning: punch('2026-12-08', '08:20'),
      inAfternoon: punch('2026-12-08', '13:40'),
      outMorning: punch('2026-12-08', '12:01'),
    }),
  ];
  const fact = buildFacts(input({ dataset })).find((f) => f.personnelId === PEOPLE.an.personnelId)!;
  expect(fact.shifts.map((s) => s.lateMinutes)).toEqual([20, 0]);
  expect(fact.shifts.map((s) => s.hasIn)).toEqual([true, true]);
  expect(fact.shifts.map((s) => s.hasOut)).toEqual([true, false]);
});

test('buildFacts: mốc ở ngày không làm việc không tính là check-in ca', () => {
  const an = PEOPLE.an.personnelId;
  const dataset = world();
  // Mốc ngày không làm việc (Admin chấm hộ) nằm ở `inMorning` và `outAfternoon`: thứ 3 là ngày lễ, 12/12 là thứ 7.
  dataset.holidays = [{ id: 'h', date: d('2026-12-08'), name: 'Lễ' }];
  dataset.records = [
    makeRecord(an, '2026-12-08', { inMorning: punch('2026-12-08', '09:30'), outAfternoon: punch('2026-12-08', '15:00') }),
    makeRecord(an, '2026-12-12', { inMorning: punch('2026-12-12', '09:30'), outAfternoon: punch('2026-12-12', '15:00') }),
    makeRecord(an, '2026-12-09', { inMorning: punch('2026-12-09', '08:30') }),
  ];
  const facts = buildFacts(
    input({ dataset, dates: [d('2026-12-08'), d('2026-12-09'), d('2026-12-12')] }),
  ).filter((f) => f.personnelId === an);
  const [holiday, workday, saturday] = facts;
  for (const f of [holiday!, saturday!]) {
    expect(f.shifts.map((s) => [s.hasIn, s.hasOut, s.lateMinutes])).toEqual([
      [false, false, 0],
      [false, false, 0],
    ]);
  }
  expect(onTimeRate([holiday!, saturday!]).denominator).toBe(0);
  // Ngày làm việc bình thường vẫn tính.
  expect(workday!.shifts[0].lateMinutes).toBe(30);
});

test('buildFacts: status từ computeDay, cell và vi phạm từ describeDay', () => {
  const rules = scriptedRules(() => ({
    shifts: [
      { status: 'LATE', cell: 'PENDING', graced: true },
      { status: 'Ro', cell: 'Ro', violations: ['EARLY_LEAVE'] },
    ],
    shortfall: 15,
    dayViolations: ['NO_LOGWORK'],
  }));
  const fact = buildFacts(input({ rules, dataset: makeDataset({ employees: [makeEmployee({ unit: unitOf('Mountain') })] }) }))[0]!;
  expect(fact.shifts[0].status).toBe('LATE');
  expect(fact.shifts[0].cell).toBe('PENDING');
  expect(fact.shifts[0].graced).toBe(true);
  expect(fact.shifts[1].violations).toEqual(['EARLY_LEAVE']);
  expect(fact.dayViolations).toEqual(['NO_LOGWORK']);
  expect(fact.shortfallMinutes).toBe(15);
});

test('isEligible: StartDate và EndDate lấy cả hai đầu', () => {
  const e = makeEmployee({ unit: unitOf('Mountain'), startDate: d('2026-12-07'), endDate: d('2026-12-15') });
  expect(isEligible(e, d('2026-12-06'))).toBe(false);
  expect(isEligible(e, d('2026-12-07'))).toBe(true);
  expect(isEligible(e, d('2026-12-15'))).toBe(true);
  expect(isEligible(e, d('2026-12-16'))).toBe(false);
  expect(isEligible(makeEmployee({ unit: unitOf('Mountain'), attendanceRequired: false }), d('2026-12-08'))).toBe(false);
});
