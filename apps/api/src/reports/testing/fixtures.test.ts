import { expect, test } from 'vitest';
import { makeDataset, makeRecord, makeRequest, world, PEOPLE } from './fixtures.js';

test('makeDataset: ghép đúng employees, records, requests theo tham số', () => {
  const record = makeRecord(PEOPLE.an.personnelId, '2026-12-08');
  const request = makeRequest({ personnelId: PEOPLE.an.personnelId });
  const ds = makeDataset({ records: [record], requests: [request] });
  expect(ds.records).toEqual([record]);
  expect(ds.requests).toEqual([request]);
  expect(ds.employees).toEqual([]);
});

test('world: 7 người, CEO không phải chấm công, mỗi Unit có đúng 1 Head', () => {
  const { employees } = world();
  expect(employees).toHaveLength(7);
  expect(employees.filter((e) => !e.attendanceRequired).map((e) => e.role)).toEqual(['CEO']);
  for (const unit of ['Mountain', 'Ocean']) {
    expect(employees.filter((e) => e.unit?.name === unit && e.role === 'Head')).toHaveLength(1);
  }
});

test('makeRecord và makeRequest: mã khóa theo quy ước của src/shared', () => {
  expect(makeRecord('TNM001', '2026-12-08').recordId).toBe('ATT-20261208-TNM001');
  expect(makeRequest({ personnelId: 'TNM001', type: 'MISSING_PUNCH', shift: 'AFTERNOON' }).requestId).toBe(
    'REQ-20261208-TNM001-MISSING_PUNCH-AFTERNOON',
  );
});
