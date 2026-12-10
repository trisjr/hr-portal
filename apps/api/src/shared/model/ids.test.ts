import { expect, test } from 'vitest';
import { parseLocalDate } from '../time.js';
import { recordIdOf } from './attendance.js';
import { requestIdOf } from './request.js';

const d = parseLocalDate;

test('recordIdOf', () => {
  expect(recordIdOf(d('2026-12-07'), 'TNM001')).toBe('ATT-20261207-TNM001');
});

test('requestIdOf có ca và không có ca', () => {
  expect(requestIdOf('MISSING_PUNCH', d('2026-12-07'), 'TNM001', 'AFTERNOON')).toBe(
    'REQ-20261207-TNM001-MISSING_PUNCH-AFTERNOON',
  );
  expect(requestIdOf('NO_LOGWORK', d('2026-12-07'), 'TNM001', null)).toBe(
    'REQ-20261207-TNM001-NO_LOGWORK',
  );
});
