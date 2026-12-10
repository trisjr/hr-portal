import { describe, expect, it } from 'vitest';
import type { HrRequest } from '../shared/model/request.js';
import type { GraceCheckInput } from '../shared/ports/attendance-rules.js';
import { at, d, request } from './fixtures.js';
import { isGraceEligible } from './grace.js';

const W = d('2026-12-10'); // Thứ 5

function check(overrides: Partial<GraceCheckInput> = {}): boolean {
  return isGraceEligible({
    workDate: W,
    lateMinutes: 20,
    hasReason: true,
    weekRequests: [],
    excludeRequestId: null,
    ...overrides,
  });
}

const grace = (date: string, status: HrRequest['status'], createdAt?: Date) =>
  request('LATE_GRACE', status, { workDate: d(date), ...(createdAt ? { createdAt } : {}) });

describe('isGraceEligible', () => {
  it('R8 muộn 29 đủ, muộn 30 không đủ', () => {
    expect(check({ lateMinutes: 29 })).toBe(true);
    expect(check({ lateMinutes: 30 })).toBe(false);
  });

  it('R8 không lý do', () => {
    expect(check({ hasReason: false })).toBe(false);
  });

  it('R8 đúng giờ thì không áp dụng', () => {
    expect(check({ lateMinutes: 0 })).toBe(false);
  });

  it('R14 tuần đã có đơn Đã duyệt hoặc Chờ duyệt', () => {
    expect(check({ weekRequests: [grace('2026-12-08', 'Đã duyệt')] })).toBe(false);
    expect(check({ weekRequests: [grace('2026-12-08', 'Chờ duyệt')] })).toBe(false);
  });

  it('R14 đơn Từ chối không tính', () => {
    expect(check({ weekRequests: [grace('2026-12-08', 'Từ chối')] })).toBe(true);
  });

  it('R14 loại khác và tuần khác không tính', () => {
    const other = request('MISSING_PUNCH', 'Đã duyệt', { workDate: d('2026-12-08'), shift: 'MORNING' });
    expect(check({ weekRequests: [other, grace('2026-12-04', 'Đã duyệt')] })).toBe(true);
  });

  it('R14 CN sang Thứ 2', () => {
    const sunday = grace('2026-12-13', 'Đã duyệt');
    expect(check({ workDate: d('2026-12-14'), weekRequests: [sunday] })).toBe(true);
    expect(check({ workDate: d('2026-12-12'), weekRequests: [sunday] })).toBe(false);
  });

  it('R14 duyệt đồng thời', () => {
    const a = request('LATE_GRACE', 'Chờ duyệt', {
      workDate: d('2026-12-08'),
      createdAt: at('2026-12-08', '08:20'),
    });
    const b = request('LATE_GRACE', 'Chờ duyệt', {
      workDate: W,
      createdAt: at('2026-12-08', '08:21'),
    });
    const weekRequests = [a, b];
    expect(check({ weekRequests, excludeRequestId: a.requestId })).toBe(true);
    expect(check({ weekRequests, excludeRequestId: b.requestId })).toBe(false);
    expect(check({ weekRequests, excludeRequestId: null })).toBe(false);
  });

  it('R14 createdAt bằng nhau thì so requestId', () => {
    const same = at('2026-12-08', '08:20');
    const a = request('LATE_GRACE', 'Chờ duyệt', { workDate: d('2026-12-08'), createdAt: same });
    const b = request('LATE_GRACE', 'Chờ duyệt', { workDate: W, createdAt: same });
    expect(a.requestId < b.requestId).toBe(true);
    expect(check({ weekRequests: [a, b], excludeRequestId: a.requestId })).toBe(true);
    expect(check({ weekRequests: [a, b], excludeRequestId: b.requestId })).toBe(false);
  });

  it('R14 đơn bị loại không có trong danh sách thì mọi đơn chờ đều tính', () => {
    expect(check({ weekRequests: [grace('2026-12-08', 'Chờ duyệt')], excludeRequestId: 'REQ-khác' })).toBe(
      false,
    );
  });
});
