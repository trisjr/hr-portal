import { expect, test } from 'vitest';
import { workCalendar } from '../../shared/calendar.js';
import type { AttendanceRules } from '../../shared/ports/attendance-rules.js';
import { parseLocalDate as d } from '../../shared/time.js';
import { LABELS } from '../labels.js';
import { isoWeekDates } from '../weeks.js';
import { ctxAt, makeDataset, makeLogworkLine, PEOPLE, world } from '../testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../../shared/testing/fixtures.js';
import { SHIFT, scriptedDay, scriptedRules } from '../testing/scripted-rules.js';
import { punchRecords, WEEK, WEEK_NOW, weeklyInput } from '../testing/week.js';
import { ceoWeeklyData, renderCeoWeekly } from './ceo.js';
import { createReportBuilder } from '../report-builder.js';

const ceo = { role: 'CEO' } as const;
const dates = (week: { year: number; week: number }) => isoWeekDates(week, workCalendar([])).map(String);
const W51 = { year: 2026, week: 51 };

function cell(doc: ReturnType<typeof renderCeoWeekly>, heading: string, label: string): string | undefined {
  const s = doc.sections.find((x) => x.heading === heading);
  if (s?.kind !== 'metrics') return undefined;
  return s.items.find((i) => i.label === label)?.value;
}

test('ceoWeekly: tuần đầu hiện chưa có dữ liệu so sánh', () => {
  const dataset = world();
  dataset.records = punchRecords(dataset.employees, dates(WEEK));
  const data = ceoWeeklyData(weeklyInput({ audience: ceo, dataset, rules: scriptedRules() }));
  expect(data.trend).toBeNull();
  const doc = renderCeoWeekly(data);
  expect(cell(doc, LABELS.ceoWeekly.headings.kpi, LABELS.ceoWeekly.metric.compliance)).toBe(
    LABELS.ceoWeekly.noComparison,
  );
});

test('ceoWeekly: tuần thứ hai có xu hướng', () => {
  const dataset = world();
  dataset.records = punchRecords(dataset.employees, [...dates(WEEK), ...dates(W51)], (p, date) =>
    p === PEOPLE.an.personnelId && date >= '2026-12-14',
  );
  const data = ceoWeeklyData(
    weeklyInput({ audience: ceo, dataset, rules: scriptedRules(), week: W51, ctx: ctxAt('2026-12-18T11:15:00Z') }),
  );
  expect(data.trend).toBe('Declining');
  const doc = renderCeoWeekly(data);
  expect(cell(doc, LABELS.ceoWeekly.headings.kpi, LABELS.ceoWeekly.metric.compliance)).toBe('Declining');
});

function fourUnits() {
  const unitsOf = ['Mountain', 'Pixel', 'Moon', 'Ocean'];
  const employees = unitsOf.map((unit, i) =>
    makeEmployee({
      personnelId: `TNM90${i}`,
      fullName: `Người của ${unit}`,
      unit: unitOf(unit),
      role: 'Member',
    }),
  );
  // Số ca sáng thiếu dữ liệu trong tuần: Mountain 0, Pixel 1, Moon 2, Ocean 3.
  const missingDays: Record<string, number> = { Mountain: 0, Pixel: 1, Moon: 2, Ocean: 3 };
  const rules: AttendanceRules = scriptedRules((input) => {
    const n = missingDays[input.employee.unit?.name ?? ''] ?? 0;
    const index = dates(WEEK).indexOf(input.workDate);
    return index >= 0 && index < n ? scriptedDay(SHIFT.absent, SHIFT.onTime) : undefined;
  });
  const dataset = makeDataset({ employees });
  dataset.records = punchRecords(employees, dates(WEEK));
  return { dataset, rules };
}

test('ceoWeekly: bảng xếp hạng 4 Unit, số dòng logwork của tuần chỉ hiển thị', () => {
  const { dataset, rules } = fourUnits();
  const lines = (personnelId: string, n: number, date = '2026-12-08') =>
    Array.from({ length: n }, () => makeLogworkLine(personnelId, date));
  dataset.logwork = [
    ...lines('TNM900', 1),
    ...lines('TNM901', 2),
    // Moon: 3 dòng thứ 2 + 2 dòng thứ 5 = 5.
    ...lines('TNM902', 3, '2026-12-07'),
    ...lines('TNM902', 2, '2026-12-10'),
    // Tuần trước: không đếm, Ocean là 0.
    ...lines('TNM903', 4, '2026-12-01'),
  ];
  const data = ceoWeeklyData(weeklyInput({ audience: ceo, dataset, rules }));
  expect(data.ranking.map((r) => [r.unit.name, r.rank, r.logworkLines])).toEqual([
    ['Mountain', 1, 1],
    ['Pixel', 2, 2],
    ['Moon', 3, 5],
    ['Ocean', 4, 0],
  ]);
  const table = renderCeoWeekly(data).sections.find((s) => s.kind === 'table');
  if (table?.kind !== 'table') throw new Error('Thiếu bảng xếp hạng');
  expect(table.columns[4]).toBe('Logwork Lines');
  expect(table.rows.map((r) => r[4])).toEqual(['1', '2', '5', '0']);
});

test('ceoWeekly: chỉ có tỷ lệ công ty và xếp hạng Unit, không hotspot', () => {
  const dataset = world();
  dataset.records = punchRecords(dataset.employees, dates(WEEK));
  const doc = renderCeoWeekly(ceoWeeklyData(weeklyInput({ audience: ceo, dataset, rules: scriptedRules() })));
  const H = LABELS.ceoWeekly.headings;
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([
    ['metrics', H.kpi],
    ['table', H.ranking],
  ]);
});

test('ceoWeekly: không chứa tên nhân viên', () => {
  const dataset = world();
  dataset.records = punchRecords(dataset.employees, dates(WEEK));
  const doc = renderCeoWeekly(
    ceoWeeklyData(weeklyInput({ audience: ceo, dataset, rules: scriptedRules() })),
  );
  const json = JSON.stringify(doc);
  for (const e of dataset.employees) {
    expect(json).not.toContain(e.fullName);
    expect(json).not.toContain(e.personnelId);
  }
});

test('ceoWeekly: tuần W01 2027 so với W53 2026 giáp năm', () => {
  const w53 = { year: 2026, week: 53 };
  const w52 = { year: 2026, week: 52 };
  const w01 = { year: 2027, week: 1 };
  const dataset = world();
  // W52 đúng giờ hết, W53 trễ 1 người, W01 đúng giờ hết: so với W53 thì Cải thiện, so với W52 thì Ổn định.
  dataset.records = punchRecords(
    dataset.employees,
    [...dates(w52), ...dates(w53), ...dates(w01)],
    (p, date) => p === PEOPLE.an.personnelId && date >= '2026-12-28' && date <= '2027-01-01',
  );
  const data = ceoWeeklyData(
    weeklyInput({ audience: ceo, dataset, rules: scriptedRules(), week: w01, ctx: ctxAt('2027-01-08T11:15:00Z') }),
  );
  expect(dates(w53)[0]).toBe('2026-12-28');
  expect(dates(w01)[0]).toBe('2027-01-04');
  expect(data.trend).toBe('Improving');
});

test('createReportBuilder: daily và weekly trả đúng báo cáo theo audience', () => {
  const dataset = world();
  dataset.records = punchRecords(dataset.employees, dates(WEEK));
  const builder = createReportBuilder({ rules: scriptedRules(), shifts: SHIFTS });
  const ctx = ctxAt(WEEK_NOW);
  const audiences = [{ role: 'Admin' }, { role: 'Head', unit: unitOf('Mountain') }, { role: 'CEO' }] as const;
  const daily = audiences.map((a) => builder.daily(a, dataset, d('2026-12-11'), ctx));
  const weekly = audiences.map((a) => builder.weekly(a, dataset, WEEK, ctx));
  const all = [...daily, ...weekly];
  expect(new Set(all.map((doc) => doc.title)).size).toBe(6);
  for (const doc of all) expect(doc.sections.length).toBeGreaterThan(0);
  expect(daily[0]!.title).toBe(LABELS.adminDaily.title('11/12/2026'));
  expect(weekly[2]!.title).toBe(LABELS.ceoWeekly.title('W50/2026'));
});

test('createReportBuilder: Head có Unit lạ trả báo cáo rỗng có emptyText, không ném lỗi', () => {
  const dataset = world();
  const builder = createReportBuilder({ rules: scriptedRules(), shifts: SHIFTS });
  const ctx = ctxAt(WEEK_NOW);
  const head = { role: 'Head', unit: unitOf('Không có Unit này') } as const;
  const daily = builder.daily(head, dataset, d('2026-12-11'), ctx);
  const weekly = builder.weekly(head, dataset, WEEK, ctx);
  for (const doc of [daily, weekly]) {
    const lists = doc.sections.filter((s) => s.kind === 'list');
    expect(lists.length).toBeGreaterThan(0);
    for (const s of lists) if (s.kind === 'list') expect(s.emptyText).not.toBe('');
  }
  const members = daily.sections[0];
  expect(members?.kind === 'metrics' && members.items[0]?.value).toBe('0');
});
