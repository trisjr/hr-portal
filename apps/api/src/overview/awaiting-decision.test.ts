// Khối "Awaiting decision" của Overview (#205): số việc chờ quyết đếm như trang Approvals, và dòng chốt công tháng.
import type { ApprovalListDto, OverviewDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import type { RequestStatus, RequestType } from '../shared/model/request.js';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { ADMIN, CEO, HEAD, OWNER, overviewSetup, type OverviewSetup } from './testing.js';

/** Đơn `type` của `personnelId` ở ngày công `date`, đặt thẳng vào repo rồi đưa về `status`. */
async function seed(s: OverviewSetup, type: RequestType, personnelId: string, date: string, status: RequestStatus = 'Chờ duyệt') {
  const shift = type === 'NO_LOGWORK' ? null : 'MORNING';
  const r = await s.h.repos.requests.create({
    type, personnelId, workDate: parseLocalDate(date), shift, reason: 'x', note: null,
    status: 'Chờ duyệt', approver: 'TNM020', decidedBy: null, decidedAt: null, submitDeadline: null,
  });
  await s.h.repos.requests.mutate(r.requestId, (c) => ({ ...c, status }));
}

const block = (o: OverviewDto) => {
  if (o.awaitingDecision === undefined) throw new Error('không có khối Awaiting decision');
  return o.awaitingDecision;
};

/** Số dòng mỗi loại trong `/api/approvals` của người xem. */
async function approvalCounts(s: OverviewSetup, upn: string) {
  const res = await s.get('/api/approvals', upn);
  const { items } = (await res.json()) as ApprovalListDto;
  const count = (type: RequestType) => items.filter((i) => i.type === type).length;
  return { lateGrace: count('LATE_GRACE'), absentShifts: count('ABSENT_SHIFT'), missingLogwork: count('NO_LOGWORK') };
}

describe('Awaiting decision: đếm như trang Approvals', () => {
  test('Admin và CEO: bằng số dòng mỗi loại của /api/approvals, kể cả Pending, trừ việc của chính mình', async () => {
    const s = overviewSetup('09:00', { date: '2026-12-09' });
    await seed(s, 'LATE_GRACE', 'TNM001', '2026-12-08');
    await seed(s, 'LATE_GRACE', 'TNM002', '2026-12-07', 'Tạm hoãn');
    await seed(s, 'LATE_GRACE', 'TNM003', '2026-12-07', 'Đã duyệt');
    await seed(s, 'ABSENT_SHIFT', 'TNM020', '2026-12-08');
    await seed(s, 'ABSENT_SHIFT', 'TNM011', '2026-12-09');
    await seed(s, 'NO_LOGWORK', 'TNM030', '2026-12-07');

    expect(block(await s.overview(ADMIN))).toEqual({
      lateGrace: { count: 2, oldestWorkDate: '2026-12-07' },
      absentShifts: { count: 1, oldestWorkDate: '2026-12-09' },
      missingLogwork: { count: 1, oldestWorkDate: '2026-12-07' },
    });
    expect(block(await s.overview(CEO))).toEqual({
      lateGrace: { count: 2, oldestWorkDate: '2026-12-07' },
      absentShifts: { count: 2, oldestWorkDate: '2026-12-08' },
      missingLogwork: { count: 0 },
    });
    for (const upn of [ADMIN, CEO]) {
      const b = block(await s.overview(upn));
      expect({ lateGrace: b.lateGrace.count, absentShifts: b.absentShifts.count, missingLogwork: b.missingLogwork.count }).toEqual(
        await approvalCounts(s, upn),
      );
    }
  });

  test('hàng chờ rỗng: ba số 0, không có ngày công cũ nhất', async () => {
    const s = overviewSetup('09:00');
    await seed(s, 'LATE_GRACE', 'TNM001', '2026-12-07', 'Từ chối');
    expect(block(await s.overview(ADMIN))).toEqual({ lateGrace: { count: 0 }, absentShifts: { count: 0 }, missingLogwork: { count: 0 } });
    expect(await approvalCounts(s, ADMIN)).toEqual({ lateGrace: 0, absentShifts: 0, missingLogwork: 0 });
  });

  test('owner không có hồ sơ: thấy mọi việc còn mở (không có việc của mình để loại)', async () => {
    const s = overviewSetup('09:00', { date: '2026-12-09' });
    await seed(s, 'ABSENT_SHIFT', 'TNM020', '2026-12-08');
    await seed(s, 'ABSENT_SHIFT', 'TNM001', '2026-12-09', 'Tạm hoãn');
    await seed(s, 'NO_LOGWORK', 'TNM030', '2026-12-07');
    expect(block(await s.overview(OWNER))).toEqual({
      lateGrace: { count: 0 },
      absentShifts: { count: 2, oldestWorkDate: '2026-12-08' },
      missingLogwork: { count: 1, oldestWorkDate: '2026-12-07' },
    });
  });

  test('owner có hồ sơ vai Member: không đếm việc của chính mình', async () => {
    // TNM001 (Member) là owner.
    const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === 'TNM001' ? { ...e, email: OWNER_EMAIL } : e));
    const s = overviewSetup('09:00', { date: '2026-12-09', employees });
    await seed(s, 'ABSENT_SHIFT', 'TNM001', '2026-12-08');
    await seed(s, 'ABSENT_SHIFT', 'TNM002', '2026-12-09');
    await seed(s, 'NO_LOGWORK', 'TNM001', '2026-12-07');
    expect(block(await s.overview(OWNER))).toEqual({
      lateGrace: { count: 0 },
      absentShifts: { count: 1, oldestWorkDate: '2026-12-09' },
      missingLogwork: { count: 0 },
    });
  });

  test('Head không bao giờ nhận khối này', async () => {
    const s = overviewSetup('09:00');
    await seed(s, 'LATE_GRACE', 'TNM011', '2026-12-07');
    expect(await s.overview(HEAD)).not.toHaveProperty('awaitingDecision');
  });
});

describe('Awaiting decision: dòng chốt công tháng', () => {
  /** Tháng 12/2026: ngày làm việc cuối là Thứ 5 31/12, chốt công 10:30 Thứ 6 01/01/2027. */
  async function december(date: string, time: string) {
    const s = overviewSetup(time, { date });
    await seed(s, 'ABSENT_SHIFT', 'TNM001', '2026-12-30');
    await seed(s, 'ABSENT_SHIFT', 'TNM002', '2026-12-31', 'Tạm hoãn');
    await seed(s, 'NO_LOGWORK', 'TNM003', '2026-12-29');
    // Đơn ân hạn không thành "Chờ" trong bảng công nên không vào dòng chốt công.
    await seed(s, 'LATE_GRACE', 'TNM011', '2026-12-30');
    return s;
  }
  const DECEMBER_LINE = { month: '12/2026', closesAt: vn('2027-01-01', '10:30').toISOString(), absentShifts: 2, missingLogwork: 1 };

  test('từ 00:00 ngày làm việc cuối tháng: có dòng, đếm ca vắng và ngày thiếu logwork của tháng đó', async () => {
    const s = await december('2026-12-31', '00:00');
    expect(block(await s.overview()).monthClose).toEqual(DECEMBER_LINE);
  });

  test('ngày 1 lúc 10:29, trước giờ chốt: vẫn có dòng của tháng trước', async () => {
    const s = await december('2027-01-01', '10:29');
    expect(block(await s.overview()).monthClose).toEqual(DECEMBER_LINE);
  });

  test('trước ngày làm việc cuối tháng (23:59 hôm trước): không có dòng', async () => {
    const s = await december('2026-12-30', '23:59');
    expect(block(await s.overview())).not.toHaveProperty('monthClose');
  });

  test('từ giờ chốt (10:30 ngày 1): không có dòng', async () => {
    const s = await december('2027-01-01', '10:30');
    expect(block(await s.overview())).not.toHaveProperty('monthClose');
  });

  test('dòng chốt công đếm cả công ty, kể cả việc của chính người xem; ba số phía trên vẫn như Approvals', async () => {
    const s = await december('2026-12-31', '09:00');
    // Ca vắng của chính Admin (TNM020) và ngày thiếu logwork của CEO (TNM030).
    await seed(s, 'ABSENT_SHIFT', 'TNM020', '2026-12-30');
    await seed(s, 'NO_LOGWORK', 'TNM030', '2026-12-30');
    const line = { ...DECEMBER_LINE, absentShifts: 3, missingLogwork: 2 };
    for (const upn of [ADMIN, CEO, OWNER]) expect(block(await s.overview(upn)).monthClose).toEqual(line);
    expect(block(await s.overview(ADMIN))).toMatchObject({ absentShifts: { count: 2 }, missingLogwork: { count: 2 } });
    expect(block(await s.overview(CEO))).toMatchObject({ absentShifts: { count: 3 }, missingLogwork: { count: 1 } });
  });

  test('trong khung mà không còn gì của tháng chốt chưa quyết: không có dòng', async () => {
    const s = overviewSetup('09:00', { date: '2026-12-31' });
    await seed(s, 'ABSENT_SHIFT', 'TNM001', '2026-12-30', 'Đã duyệt');
    await seed(s, 'NO_LOGWORK', 'TNM003', '2026-12-29', 'Đã có logwork');
    await seed(s, 'LATE_GRACE', 'TNM011', '2026-12-30');
    expect(block(await s.overview())).not.toHaveProperty('monthClose');
  });

  test('ngày cuối tháng là Ngày lễ: khung mở từ ngày làm việc liền trước', async () => {
    const s = overviewSetup('08:00', { date: '2026-12-30' });
    s.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-31'), name: 'Nghỉ bù' }]);
    await s.h.cache.refresh();
    await seed(s, 'ABSENT_SHIFT', 'TNM001', '2026-12-29');
    expect(block(await s.overview()).monthClose).toEqual({ ...DECEMBER_LINE, absentShifts: 1, missingLogwork: 0 });
    const before = overviewSetup('23:59', { date: '2026-12-29' });
    before.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-31'), name: 'Nghỉ bù' }]);
    await before.h.cache.refresh();
    await seed(before, 'ABSENT_SHIFT', 'TNM001', '2026-12-29');
    expect(block(await before.overview())).not.toHaveProperty('monthClose');
  });

  test('tháng kết thúc vào cuối tuần: khung mở từ Thứ 6 cuối cùng', async () => {
    // 31/01/2027 là Chủ nhật: ngày làm việc cuối tháng 1 là Thứ 6 29/01.
    const s = overviewSetup('07:00', { date: '2027-01-29' });
    await seed(s, 'NO_LOGWORK', 'TNM001', '2027-01-28');
    expect(block(await s.overview()).monthClose).toEqual({
      month: '01/2027',
      closesAt: vn('2027-02-01', '10:30').toISOString(),
      absentShifts: 0,
      missingLogwork: 1,
    });
    const before = overviewSetup('23:59', { date: '2027-01-28' });
    await seed(before, 'NO_LOGWORK', 'TNM001', '2027-01-27');
    expect(block(await before.overview())).not.toHaveProperty('monthClose');
  });
});
