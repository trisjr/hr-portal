import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { todayPage } from './today.js';

const DAY = '2026-12-07';

describe('todayPage: không còn việc giải trình', () => {
  test('ca sáng Ro và LogworkStatus Không: trang không có mục giải trình nào (ADR 0001)', async () => {
    const h = createHarness({ now: vn(DAY, '18:05'), employees: FIXTURE_EMPLOYEES });
    const employee = h.people.find((p) => p.personnelId === 'TNM001')!;
    const base = emptyRecord(employee, parseLocalDate(DAY));
    const patch: Partial<AttendanceRecord> = {
      shift1Status: 'Ro',
      inAfternoon: vn(DAY, '13:30'),
      outAfternoon: vn(DAY, '17:30'),
      logworkStatus: 'MISSING',
    };
    await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    const page = await todayPage(h.siteDeps, employee, h.clock.now());
    expect(page).not.toHaveProperty('todo');
    expect(page).not.toHaveProperty('explanations');
    expect(page.sources).toEqual({ hasProxyPunch: false });
  });
});
