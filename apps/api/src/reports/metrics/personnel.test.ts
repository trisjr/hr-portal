import { expect, test } from 'vitest';
import { parseLocalDate as d } from '../../shared/time.js';
import { makeFact } from '../testing/fixtures.js';
import { makeEmployee, unitOf } from '../../shared/testing/fixtures.js';
import { personnelChanges } from './personnel.js';

test('personnelChanges: vào làm, nghỉ việc và chuyển Unit trong tuần', () => {
  const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map(d);
  const employees = [
    makeEmployee({ personnelId: 'J1', fullName: 'Vào làm', unit: unitOf('Mountain'), startDate: d('2026-12-09') }),
    makeEmployee({ personnelId: 'J2', fullName: 'Vào cuối tuần', unit: unitOf('Mountain'), startDate: d('2026-12-12') }),
    makeEmployee({ personnelId: 'J3', fullName: 'Vào tuần sau', unit: unitOf('Mountain'), startDate: d('2026-12-14') }),
    makeEmployee({ personnelId: 'L1', fullName: 'Nghỉ việc', unit: unitOf('Mountain'), endDate: d('2026-12-10'), active: false }),
    makeEmployee({ personnelId: 'L2', fullName: 'Nghỉ tuần trước', unit: unitOf('Mountain'), endDate: d('2026-12-04'), active: false }),
    makeEmployee({ personnelId: 'N1', fullName: 'Không chấm công', unit: unitOf('Mountain'), startDate: d('2026-12-09'), attendanceRequired: false }),
  ];
  const facts = week.map((date, i) =>
    makeFact({ personnelId: 'T1', fullName: 'Chuyển Unit', unit: unitOf(i < 2 ? 'Mountain' : 'Ocean'), date }),
  );
  const result = personnelChanges(facts, employees, week);
  expect(result.joined.map((p) => p.personnelId)).toEqual(['J1', 'J2']);
  expect(result.left.map((p) => p.personnelId)).toEqual(['L1']);
  expect(result.transferred).toEqual([
    { person: { personnelId: 'T1', fullName: 'Chuyển Unit', unit: unitOf('Ocean') }, from: unitOf('Mountain'), to: unitOf('Ocean') },
  ]);
  expect(personnelChanges([], employees, []).joined).toEqual([]);
});
