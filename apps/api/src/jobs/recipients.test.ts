// D2 (plan P2 mục 5, UAT #10): nghỉ cả ngày không nhận thẻ nào; nghỉ sáng không nhận 2 thẻ ca sáng.
import { describe, expect, test } from 'vitest';
import { fixtureEmployees, vn } from '../bot/testing/fixtures.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import { parseLocalDate } from '../shared/time.js';
import { isScheduled } from '../domain/schedule.js';
import { adminTargets, punchCardRecipients, reportTargets } from './recipients.js';
import { runClock, sentCards } from './testing/day.js';
import { createHarness } from './testing/harness.js';

const d = parseLocalDate;
const D = d('2026-12-08');
const GO_LIVE = d('2026-12-01');
const ids = (list: Employee[]) => list.map((e) => e.personnelId);
const leave = (personnelId: string, half: Leave['half'], type: Leave['type'] = 'P', date = D): Leave => ({
  id: `L-${personnelId}-${half}`,
  personnelId,
  date,
  type,
  half,
});

describe('isScheduled (Q10)', () => {
  const base = fixtureEmployees()[0]!;
  test.each([
    ['đang làm, phải chấm công', {}, true],
    ['Active = Không', { active: false }, false],
    ['AttendanceRequired = Không', { attendanceRequired: false }, false],
    ['trước StartDate', { startDate: d('2026-12-09') }, false],
    ['đúng StartDate', { startDate: D }, true],
    ['sau EndDate', { endDate: d('2026-12-07') }, false],
    ['đúng EndDate', { endDate: D }, true],
  ] as const)('%s', (_, patch, expected) => {
    expect(isScheduled({ ...base, ...patch }, D, GO_LIVE)).toBe(expected);
  });

  test('ngày trước GoLiveDate', () => {
    expect(isScheduled(base, D, d('2026-12-09'))).toBe(false);
  });
});

describe('punchCardRecipients', () => {
  const people = fixtureEmployees();
  const required = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];

  test('không ai nghỉ: mọi người phải chấm công, không có CEO (AttendanceRequired = Không)', () => {
    expect(ids(punchCardRecipients(people, [], [], D, 'MORNING', GO_LIVE))).toEqual(required);
  });

  test('nghỉ cả ngày (P, Ô, KL) không nhận thẻ ca nào; nghỉ sáng không nhận ca sáng; nghỉ chiều không nhận ca chiều', () => {
    const leaves = [
      leave('TNM001', 'FULL_DAY', 'Ô'),
      leave('TNM002', 'MORNING'),
      leave('TNM003', 'AFTERNOON', 'KL'),
      // Nghỉ của ngày khác không ảnh hưởng.
      leave('TNM010', 'FULL_DAY', 'P', d('2026-12-09')),
    ];
    expect(ids(punchCardRecipients(people, leaves, [], D, 'MORNING', GO_LIVE))).toEqual(
      required.filter((p) => !['TNM001', 'TNM002'].includes(p)),
    );
    expect(ids(punchCardRecipients(people, leaves, [], D, 'AFTERNOON', GO_LIVE))).toEqual(
      required.filter((p) => !['TNM001', 'TNM003'].includes(p)),
    );
  });
});

describe('adminTargets', () => {
  const admin = (personnelId: string, patch: Partial<Employee> = {}): Employee => ({
    ...fixtureEmployees().find((e) => e.role === 'Admin')!,
    id: `X-${personnelId}`,
    personnelId,
    email: `${personnelId.toLowerCase()}@tenomad.test`,
    ...patch,
  });
  const people = [admin('TNM009'), admin('TNM002'), admin('TNM003', { active: false }), ...fixtureEmployees().filter((e) => e.role !== 'Admin')];
  const OWNER = 'Owner@Tenomad.com';

  test('Admin và CEO Active theo personnelId tăng dần rồi tới owner; Admin không Active, Head, Member bị bỏ', () => {
    expect(adminTargets(people, OWNER)).toEqual([
      { kind: 'person', personnelId: 'TNM002' },
      { kind: 'person', personnelId: 'TNM009' },
      { kind: 'person', personnelId: 'TNM030' },
      { kind: 'email', email: OWNER },
    ]);
  });

  test('CEO không Active không nhận thông báo của Admin', () => {
    const ceoOff = people.map((e) => (e.role === 'CEO' ? { ...e, active: false } : e));
    expect(adminTargets(ceoOff, OWNER)).toEqual([
      { kind: 'person', personnelId: 'TNM002' },
      { kind: 'person', personnelId: 'TNM009' },
      { kind: 'email', email: OWNER },
    ]);
  });

  test('owner trùng email với một Admin (khác hoa thường) thì không thêm lần nữa', () => {
    expect(adminTargets(people, 'TNM002@TENOMAD.TEST')).toEqual([
      { kind: 'person', personnelId: 'TNM002' },
      { kind: 'person', personnelId: 'TNM009' },
      { kind: 'person', personnelId: 'TNM030' },
    ]);
  });

  test('không có Admin Active thì còn CEO rồi owner', () => {
    expect(adminTargets(fixtureEmployees().filter((e) => e.role !== 'Admin'), OWNER)).toEqual([
      { kind: 'person', personnelId: 'TNM030' },
      { kind: 'email', email: OWNER },
    ]);
  });

  test('Admin không Active trùng email owner thì owner vẫn nhận', () => {
    expect(adminTargets([admin('TNM003', { active: false, email: OWNER })], OWNER)).toEqual([{ kind: 'email', email: OWNER }]);
  });
});

describe('reportTargets', () => {
  test('CEO Active nhận đúng một báo cáo, với vai Admin (ADR 0012)', () => {
    const targets = reportTargets(fixtureEmployees(), 'owner@tenomad.com');
    const ceo = targets.filter((t) => t.target.kind === 'person' && t.target.personnelId === 'TNM030');
    expect(ceo).toEqual([{ target: { kind: 'person', personnelId: 'TNM030' }, audience: { role: 'Admin' } }]);
  });
});

test('qua jobs: người nghỉ cả ngày không nhận thẻ nào, người nghỉ sáng không nhận 2 thẻ ca sáng (UAT #10)', async () => {
  const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
  h.repos.leaves.seed([
    { personnelId: 'TNM001', date: D, type: 'P', half: 'FULL_DAY' },
    { personnelId: 'TNM003', date: D, type: 'Ô', half: 'MORNING' },
  ]);
  await h.jobs.bootstrap();
  await runClock(h, vn(D, '17:36'));

  const of = (p: string) => sentCards(h).filter(([, who]) => who === p).map(([time, , label]) => `${time} ${label}`);
  expect(of('TNM001')).toEqual([]);
  expect(of('TNM003')).toEqual(['13:30:00 CHECK_IN AFTERNOON', '17:35:00 CHECK_OUT AFTERNOON']);
  expect(of('TNM002')).toEqual([
    '08:00:00 CHECK_IN MORNING',
    '12:05:00 CHECK_OUT MORNING',
    '13:30:00 CHECK_IN AFTERNOON',
    '17:35:00 CHECK_OUT AFTERNOON',
  ]);
});
