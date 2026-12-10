import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { cellKey, detailColumns, LOG_COLUMNS, REQUEST_COLUMNS, SHEET_NAMES, SUMMARY_COLUMNS } from './columns.js';

const unique = (keys: string[]) => new Set(keys).size === keys.length;

test('columns: tên sheet theo design 12', () => {
  expect(SHEET_NAMES).toEqual({
    summary: 'Attendance_Summary',
    detail: 'Monthly_Detail',
    log: 'Adjustment_Log',
  });
});

test('columns: thứ tự cột là nguồn duy nhất của cả ba sheet', () => {
  expect(unique(SUMMARY_COLUMNS.map((c) => c.key))).toBe(true);
  expect(unique(SUMMARY_COLUMNS.map((c) => c.header))).toBe(true);
  expect(unique(LOG_COLUMNS.map((c) => c.key))).toBe(true);
  expect(unique(REQUEST_COLUMNS.map((c) => c.key))).toBe(true);
  expect(detailColumns(31)).toHaveLength(3 + 62);
  expect(detailColumns(28)).toHaveLength(3 + 56);
  expect(unique(detailColumns(31).map((c) => c.key))).toBe(true);
  expect(detailColumns(2).map((c) => c.key).slice(3)).toEqual(['01-S', '01-C', '02-S', '02-C']);
  expect(cellKey(7, 'AFTERNOON')).toBe('07-C');

  // `month-rows.ts` không khai báo lại tiêu đề cột nào.
  const source = readFileSync(new URL('./month-rows.ts', import.meta.url), 'utf8');
  for (const column of [...SUMMARY_COLUMNS, ...LOG_COLUMNS, ...REQUEST_COLUMNS]) {
    if (column.header.length > 3) expect(source).not.toContain(`'${column.header}'`);
  }
});

test('columns: số công hiển thị ở dạng số, công bị trừ có cột riêng', () => {
  const keys = SUMMARY_COLUMNS.map((c) => c.key);
  expect(keys.indexOf('deduction')).toBeGreaterThan(keys.indexOf('shortfallMinutes'));
  for (const key of ['totalWork', 'x', 'p', 'sick', 'kl', 'l', 'ro']) {
    expect(SUMMARY_COLUMNS.find((c) => c.key === key)?.numFmt).toBe('0.0');
  }
  expect(keys.filter((k) => /^ot/i.test(k))).toEqual([]);
});
