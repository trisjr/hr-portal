import { expect, test } from 'vitest';
import { parseLocalDate as d } from '../../shared/time.js';
import { buildFacts, type DayFact } from '../facts.js';
import { formatPercent } from '../format.js';
import { makeFact, makeDataset, PEOPLE } from '../testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../../shared/testing/fixtures.js';
import { MATRIX_CTX, MATRIX_DATE, matrixDataset, matrixRules } from '../testing/matrix.js';
import { absenceRate, attendanceRate, onTimeRate } from './rates.js';

function matrixFacts(): DayFact[] {
  return buildFacts({
    dataset: matrixDataset(),
    dates: [MATRIX_DATE],
    ctx: MATRIX_CTX,
    rules: matrixRules(),
    shifts: SHIFTS,
  });
}

test('attendanceRate: ma trận 6 người cho 6/10 = 60.0%, 1 ca đang mở', () => {
  const r = attendanceRate(matrixFacts());
  expect([r.numerator, r.denominator, r.openShifts]).toEqual([6, 10, 1]);
  expect(formatPercent(r.value)).toBe('60.0%');
});

test('attendanceRate: ca Muộn có LATE_GRACE chờ vẫn vào tử số', () => {
  const em = matrixFacts().filter((f) => f.personnelId === PEOPLE.em.personnelId);
  const afternoon = em[0]!.shifts[1];
  expect([afternoon.status, afternoon.cell]).toEqual(['LATE', 'PENDING']);
  const r = attendanceRate(em);
  // Chiều (Muộn, ô Chờ) vào tử số; sáng (Ro) chỉ ở mẫu số.
  expect([r.numerator, r.denominator]).toEqual([1, 2]);
});

test('attendanceRate: AttendanceRequired = Không không vào mẫu số', () => {
  const dataset = matrixDataset();
  expect(dataset.employees.some((e) => !e.attendanceRequired)).toBe(true);
  const r = attendanceRate(matrixFacts());
  expect([r.numerator, r.denominator]).toEqual([6, 10]);
  // Một fact dựng tay của người đó cũng không nằm trong kết quả của buildFacts.
  expect(matrixFacts().some((f) => f.personnelId === PEOPLE.hoa.personnelId)).toBe(false);
});

test('attendanceRate: nghỉ nửa ngày chỉ bỏ ca nghỉ, ca còn lại vẫn tính', () => {
  const binh = matrixFacts().filter((f) => f.personnelId === PEOPLE.binh.personnelId);
  const r = attendanceRate(binh);
  expect([r.numerator, r.denominator]).toEqual([1, 1]);
});

test('attendanceRate: KL và Ro nằm trong mẫu số, không nằm trong tử số', () => {
  const facts = matrixFacts().filter((f) =>
    [PEOPLE.giang.personnelId, PEOPLE.chi.personnelId].includes(f.personnelId),
  );
  const r = attendanceRate(facts);
  // Giang KL x2 (0/2) + Chi Ro (0/1) + Chi chiều (1/1)
  expect([r.numerator, r.denominator]).toEqual([1, 4]);
});

test('attendanceRate: ngày trước GoLiveDate không vào tử số và mẫu số', () => {
  const dataset = makeDataset({ employees: [makeEmployee({ unit: unitOf('Mountain') })] });
  const facts = buildFacts({
    dataset,
    dates: [d('2026-12-04')],
    ctx: MATRIX_CTX,
    rules: matrixRules(),
    shifts: SHIFTS,
  });
  expect(facts[0]!.shifts.map((s) => s.cell)).toEqual(['—', '—']);
  const r = attendanceRate(facts);
  expect([r.numerator, r.denominator, r.openShifts]).toEqual([0, 0, 0]);
});

test('attendanceRate: mẫu số 0 cho value null và formatPercent ra "—"', () => {
  const r = attendanceRate([]);
  expect(r.value).toBeNull();
  expect(formatPercent(r.value)).toBe('—');
});

test('onTimeRate: 6/8 = 75.0%, tính cả ca chưa có Out', () => {
  const r = onTimeRate(matrixFacts());
  expect([r.numerator, r.denominator]).toEqual([6, 8]);
  expect(formatPercent(r.value)).toBe('75.0%');
  // Dũng chiều chưa có Out vẫn là một lượt In.
  const dung = onTimeRate(matrixFacts().filter((f) => f.personnelId === PEOPLE.dung.personnelId));
  expect([dung.numerator, dung.denominator]).toEqual([2, 2]);
});

test('onTimeRate: ca không có In và ca ngoài phạm vi không tính', () => {
  const facts = [
    makeFact({ shifts: [{ hasIn: false, status: 'Ro', cell: 'Ro' }, { lateMinutes: 20 }] }),
    makeFact({ shifts: [{ cell: '—', status: null }, { cell: '—', status: null, hasIn: false }] }),
  ];
  const r = onTimeRate(facts);
  expect([r.numerator, r.denominator]).toEqual([0, 1]);
});

test('absenceRate: 5/11 = 45.5%, KL và Ro vào tử số, ca đang mở ra khỏi mẫu số', () => {
  const r = absenceRate(matrixFacts());
  expect([r.numerator, r.denominator]).toEqual([5, 11]);
  expect(formatPercent(r.value)).toBe('45.5%');
});

test('absenceRate: ngày lễ không vào mẫu số', () => {
  const r = absenceRate([makeFact({ shifts: [{ status: 'L', cell: 'L' }, { status: 'L', cell: 'L' }] })]);
  expect(r.denominator).toBe(0);
  expect(r.value).toBeNull();
});
