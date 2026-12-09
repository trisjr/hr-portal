import { expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES } from '../bot/testing/fixtures.js';
import { audienceFor } from './reports.js';

const base = FIXTURE_EMPLOYEES.map((e, i) => ({ ...e, id: `E${i}` }));
const viewer = (id: string, isOwner = false) => ({
  upn: id,
  employee: base.find((e) => e.personnelId === id) ?? null,
  isOwner,
});

test('audienceFor theo vai', () => {
  expect(audienceFor(viewer('TNM020'))).toEqual({ role: 'Admin' });
  expect(audienceFor(viewer('TNM010'))).toEqual({ role: 'Head', unit: { id: 'UNIT-Ocean', name: 'Ocean' } });
  expect(audienceFor(viewer('TNM030'))).toEqual({ role: 'Admin' });
  expect(audienceFor(viewer('TNM001'))).toBeNull();
  expect(audienceFor({ upn: 'x', employee: null, isOwner: false })).toBeNull();
  expect(audienceFor({ ...viewer('TNM001'), isOwner: true })).toEqual({ role: 'Admin' });
  expect(audienceFor({ ...viewer('TNM010'), employee: { ...base[3]!, unit: null } })).toBeNull();
});
