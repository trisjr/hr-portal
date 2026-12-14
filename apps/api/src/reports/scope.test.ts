import { expect, test } from 'vitest';
import { parseLocalDate as d } from '../shared/time.js';
import { buildFacts } from './facts.js';
import { scopeFacts } from './scope.js';
import { ctxAt, makeRecord, PEOPLE, world } from './testing/fixtures.js';
import { SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { scriptedRules } from './testing/scripted-rules.js';

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map(d);

function weekFacts(dataset = world()) {
  return buildFacts({
    dataset,
    dates: WEEK,
    ctx: ctxAt('2026-12-11T11:15:00Z'),
    rules: scriptedRules(),
    shifts: SHIFTS,
  });
}

test('scopeFacts Head: chỉ fact có unit của Head', () => {
  const scoped = scopeFacts({ role: 'Head', unit: unitOf('Mountain') }, weekFacts());
  expect(new Set(scoped.map((f) => f.personnelId))).toEqual(
    new Set([PEOPLE.an.personnelId, PEOPLE.binh.personnelId, PEOPLE.chi.personnelId]),
  );
  expect(scoped.every((f) => f.unit?.name === 'Mountain')).toBe(true);
});

test('scopeFacts: người đổi Unit thứ Tư có đúng 2 ngày ở Unit cũ và 3 ngày ở Unit mới', () => {
  const dataset = world();
  const id = PEOPLE.an.personnelId;
  dataset.records = WEEK.map((date, i) =>
    makeRecord(id, date, { unit: unitOf(i < 2 ? 'Mountain' : 'Ocean') }),
  );
  const facts = weekFacts(dataset);
  const days = (unit: string) =>
    scopeFacts({ role: 'Head', unit: unitOf(unit) }, facts).filter((f) => f.personnelId === id).length;
  expect(days('Mountain')).toBe(2);
  expect(days('Ocean')).toBe(3);
});

test('scopeFacts Admin và CEO: giữ toàn bộ', () => {
  const facts = weekFacts();
  expect(scopeFacts({ role: 'Admin' }, facts)).toHaveLength(facts.length);
  expect(scopeFacts({ role: 'CEO' }, facts)).toHaveLength(facts.length);
});
