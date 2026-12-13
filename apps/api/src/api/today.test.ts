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

describe('todayPage: nextChangeAt', () => {
  const pageAt = async (time: string, patch: Partial<AttendanceRecord> | null = null) => {
    const h = createHarness({ now: vn(DAY, time), employees: FIXTURE_EMPLOYEES });
    const employee = h.people.find((p) => p.personnelId === 'TNM001')!;
    if (patch !== null) {
      const base = emptyRecord(employee, parseLocalDate(DAY));
      await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    }
    return todayPage(h.siteDeps, employee, h.clock.now());
  };

  test('khung In sáng chưa mở: giờ đổi sớm nhất của các thẻ là lúc khung mở (07:45)', async () => {
    expect((await pageAt('07:30')).nextChangeAt).toEqual(vn(DAY, '07:45'));
  });

  test('Check-in sáng chưa có In trong khung: lúc ca sáng thành ca vắng (08:30), sớm hơn mọi giờ đổi của thẻ', async () => {
    expect((await pageAt('08:10')).nextChangeAt).toEqual(vn(DAY, '08:30'));
  });

  test('đã có In sáng: không còn giờ ca vắng sáng, lúc thẻ Check-out sáng hết Out sớm (12:00)', async () => {
    expect((await pageAt('08:10', { inMorning: vn(DAY, '08:05') })).nextChangeAt).toEqual(vn(DAY, '12:00'));
  });

  test('đủ mốc cả ngày: null', async () => {
    const full = { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30'), outAfternoon: vn(DAY, '17:30') };
    expect((await pageAt('18:00', full)).nextChangeAt).toBeNull();
  });
});
