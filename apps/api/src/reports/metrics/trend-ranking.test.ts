import { expect, test } from 'vitest';
import { formatPercent } from '../format.js';
import { makeFact } from '../testing/fixtures.js';
import { makeEmployee, unitOf } from '../../shared/testing/fixtures.js';
import { rateFacts } from '../testing/rate-facts.js';
import { attendanceRate } from './rates.js';
import { rankUnits } from './ranking.js';
import { complianceTrend, weekHasData } from './trend.js';

test('weekHasData: tuần chỉ có ngày trước go-live là false', () => {
  const before = [makeFact({ shifts: [{ status: null, cell: '—' }, { status: null, cell: '—' }] })];
  expect(weekHasData(before)).toBe(false);
  expect(weekHasData([])).toBe(false);
  expect(weekHasData([...before, makeFact()])).toBe(true);
});

test('complianceTrend: tuần trước chưa có dữ liệu trả null', () => {
  const prev = [makeFact({ shifts: [{ status: null, cell: '—' }, { status: null, cell: '—' }] })];
  expect(complianceTrend(rateFacts('Mountain', 10, 10, 10), prev)).toBeNull();
  expect(complianceTrend(rateFacts('Mountain', 10, 10, 10), [])).toBeNull();
});

test('complianceTrend: chênh 0.4 điểm là Stable, 0.5 điểm là Improving, -0.5 điểm là Declining', () => {
  // 1000 lượt In: 950 đúng giờ là 95.0%, 946 là 94.6%, 945 là 94.5%.
  const week = (onTime: number) => rateFacts('Mountain', 1000, 1000, onTime);
  expect(complianceTrend(week(950), week(946))).toBe('Stable');
  expect(complianceTrend(week(950), week(945))).toBe('Improving');
  expect(complianceTrend(week(945), week(950))).toBe('Declining');
  expect(complianceTrend(week(950), week(950))).toBe('Stable');
});

const unit = (name: string, id: string) => makeEmployee({ personnelId: id, unit: unitOf(name) });

test('rankUnits: xếp theo Attendance rồi On-time, đồng hạng cùng số hạng', () => {
  const employees = [
    unit('Ocean', 'U1'),
    unit('Mountain', 'U2'),
    unit('Pixel', 'U3'),
    unit('Moon', 'U4'),
  ];
  const facts = [
    ...rateFacts('Ocean', 20, 18, 16),
    ...rateFacts('Mountain', 20, 20, 19),
    ...rateFacts('Pixel', 20, 19, 18),
    ...rateFacts('Moon', 20, 19, 18),
  ];
  const ranking = rankUnits(facts, employees, new Map());
  expect(ranking.map((r) => [r.unit.name, r.rank])).toEqual([
    ['Mountain', 1],
    ['Moon', 2],
    ['Pixel', 2],
    ['Ocean', 4],
  ]);
  expect(formatPercent(ranking[0]!.onTime.value)).toBe('95.0%');
});

test('rankUnits: Attendance bằng nhau thì xét On-time', () => {
  const employees = [unit('A', 'U1'), unit('B', 'U2')];
  const facts = [...rateFacts('A', 20, 18, 10), ...rateFacts('B', 20, 18, 19)];
  expect(rankUnits(facts, employees, new Map()).map((r) => [r.unit.name, r.rank])).toEqual([
    ['B', 1],
    ['A', 2],
  ]);
});

test('rankUnits: người không có Unit vào tỷ lệ toàn công ty nhưng không vào xếp hạng Unit', () => {
  const employees = [unit('Mountain', 'U1')];
  const noUnit = rateFacts(null, 10, 5, 5, 'admin');
  const facts = [...rateFacts('Mountain', 10, 10, 10), ...noUnit];
  const ranking = rankUnits(facts, employees, new Map());
  expect(ranking.map((r) => r.unit.name)).toEqual(['Mountain']);
  expect(ranking[0]!.attendance.denominator).toBe(10);
  expect(attendanceRate(facts).denominator).toBe(20);
});

test('rankUnits: Unit có mẫu số 0 xuống cuối và hiện —', () => {
  const employees = [unit('Pixel', 'U1'), unit('Mountain', 'U2')];
  const ranking = rankUnits(rateFacts('Mountain', 10, 3, 3), employees, new Map());
  expect(ranking.map((r) => r.unit.name)).toEqual(['Mountain', 'Pixel']);
  expect(ranking[1]!.attendance.value).toBeNull();
  expect(formatPercent(ranking[1]!.attendance.value)).toBe('—');
});

test('rankUnits: số dòng logwork cộng theo Unit, chỉ hiển thị', () => {
  const employees = [unit('Mountain', 'U1'), unit('Mountain', 'U2'), unit('Ocean', 'U3'), unit('Ocean', 'U4')];
  const facts = [...rateFacts('Mountain', 10, 10, 10), ...rateFacts('Ocean', 10, 5, 5)];
  const ranking = rankUnits(facts, employees, new Map([['U1', 5], ['U2', 3], ['U3', 7]]));
  expect(ranking.map((r) => [r.unit.name, r.logworkLines])).toEqual([
    ['Mountain', 8],
    ['Ocean', 7],
  ]);
  // Chỉ hiển thị: đổi số dòng không đổi thứ hạng.
  const swapped = rankUnits(facts, employees, new Map([['U3', 99]]));
  expect(swapped.map((r) => [r.unit.name, r.logworkLines])).toEqual([
    ['Mountain', 0],
    ['Ocean', 99],
  ]);
});

test('rankUnits: Unit không còn người Active không có dòng xếp hạng', () => {
  const employees = [unit('Mountain', 'U1'), makeEmployee({ personnelId: 'U2', unit: unitOf('Pixel'), active: false })];
  const ranking = rankUnits(rateFacts('Mountain', 10, 10, 10), employees, new Map());
  expect(ranking.map((r) => r.unit.name)).toEqual(['Mountain']);
});
