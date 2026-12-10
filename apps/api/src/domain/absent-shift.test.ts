// Ca vắng (issue #36): quyết định của Admin thành mã ca và vi phạm.
import { describe, expect, it } from 'vitest';
import type { AbsenceDecision, RequestStatus } from '../shared/model/request.js';
import { computeDay, describeDay } from './evaluate-day.js';
import { dayInput, record, request } from './fixtures.js';

/** Ca vắng ca sáng ở trạng thái `status`, kèm quyết định `absence`. */
const absent = (status: RequestStatus, absence: AbsenceDecision | null, shift: 'MORNING' | 'AFTERNOON' = 'MORNING') => ({
  ...request('ABSENT_SHIFT', status, { shift }),
  absence,
});
const decided = (code: AbsenceDecision['code'], o: Partial<AbsenceDecision> = {}) =>
  absent('Đã duyệt', { code, fullDay: false, ruleBreach: false, ...o });

/** Không có mốc sáng; ca chiều đủ mốc đúng giờ. */
const afternoonOnly = record({ in2: '13:30', out2: '17:30' });

const cells = (d: ReturnType<typeof describeDay>) => [d.morning.cell, d.afternoon.cell];
const violations = (d: ReturnType<typeof describeDay>) => [...d.morning.violations, ...d.afternoon.violations, ...d.dayViolations];

describe('ca vắng đã quyết', () => {
  it('P → P, không vi phạm', () => {
    const d = describeDay(dayInput({ record: afternoonOnly, requests: [decided('P')] }));
    expect(cells(d)).toEqual(['P', 'X']);
    expect(violations(d)).toEqual([]);
    expect(computeDay(dayInput({ record: afternoonOnly, requests: [decided('P')] }))).toMatchObject({ shift1Status: 'Nghỉ phép (P)' });
  });

  it('KL → KL', () => {
    const d = describeDay(dayInput({ record: afternoonOnly, requests: [decided('KL')] }));
    expect(cells(d)).toEqual(['KL', 'X']);
    expect(violations(d)).toEqual([]);
  });

  it('Vắng không phép → Ro và đúng một vi phạm', () => {
    const d = describeDay(dayInput({ record: afternoonOnly, requests: [decided('Ro')] }));
    expect(cells(d)).toEqual(['Ro', 'X']);
    expect(violations(d)).toEqual(['ABSENT_UNEXCUSED']);
  });

  it('ô vi phạm nội quy thêm một vi phạm cho P và KL', () => {
    for (const code of ['P', 'KL'] as const) {
      const d = describeDay(dayInput({ record: afternoonOnly, requests: [decided(code, { ruleBreach: true })] }));
      expect(cells(d)).toEqual([code, 'X']);
      expect(violations(d)).toEqual(['TIME_RULE_BREACH']);
    }
  });

  it('Full day phủ cả ca chiều; Vắng không phép cả ngày vẫn chỉ một vi phạm', () => {
    expect(cells(describeDay(dayInput({ record: null, requests: [decided('P', { fullDay: true })] })))).toEqual(['P', 'P']);
    const ro = describeDay(dayInput({ record: null, requests: [decided('Ro', { fullDay: true })] }));
    expect(cells(ro)).toEqual(['Ro', 'Ro']);
    expect(violations(ro)).toEqual(['ABSENT_UNEXCUSED']);
  });

  it('mốc In tự bấm thắng quyết định', () => {
    const full = record({ in1: '08:40', out1: '12:00', in2: '13:30', out2: '17:30' });
    const d = describeDay(dayInput({ record: full, requests: [decided('P', { fullDay: true })] }));
    expect(cells(d)).toEqual(['X', 'X']);
  });
});

describe('ca vắng chưa quyết', () => {
  it('chưa quyết hoặc Pending: không có công, ô là Chờ', () => {
    for (const status of ['Chờ duyệt', 'Tạm hoãn'] as const) {
      const input = dayInput({ record: afternoonOnly, requests: [absent(status, null)] });
      expect(cells(describeDay(input))).toEqual(['Chờ', 'X']);
      expect(violations(describeDay(input))).toEqual([]);
      expect(computeDay(input).dailyCode).not.toBe('X');
    }
  });

  it('ca vắng đã hủy vì bấm In không ảnh hưởng gì', () => {
    const input = dayInput({ record: afternoonOnly, requests: [absent('Đã hủy', null)] });
    expect(cells(describeDay(input))).toEqual(['Ro', 'X']);
  });
});

describe('ca vắng phủ ca (absenceCovered)', () => {
  const covered = (d: ReturnType<typeof describeDay>) => [d.morning.absenceCovered, d.afternoon.absenceCovered];

  it('ca sáng quyết Ro "Full day", không có mốc: phủ cả hai ca', () => {
    const d = describeDay(dayInput({ record: null, requests: [decided('Ro', { fullDay: true })] }));
    expect(covered(d)).toEqual([true, true]);
  });

  it('chưa quyết hoặc Pending: chỉ phủ ca của đơn', () => {
    for (const status of ['Chờ duyệt', 'Tạm hoãn'] as const) {
      const d = describeDay(dayInput({ record: afternoonOnly, requests: [absent(status, null)] }));
      expect(covered(d)).toEqual([true, false]);
    }
  });

  it('đã quyết P hoặc KL, chưa có mốc In: vẫn phủ ca của đơn', () => {
    for (const code of ['P', 'KL'] as const) {
      const d = describeDay(dayInput({ record: afternoonOnly, requests: [decided(code)] }));
      expect(covered(d)).toEqual([true, false]);
    }
  });

  it('ca có mốc In thì không còn ca vắng; ngày không có ca vắng thì không phủ', () => {
    const lateIn = record({ in1: '08:40', in2: '13:30', out2: '17:30' });
    expect(covered(describeDay(dayInput({ record: lateIn, requests: [decided('Ro')] })))).toEqual([false, false]);
    expect(covered(describeDay(dayInput({ record: afternoonOnly, requests: [] })))).toEqual([false, false]);
  });
});
