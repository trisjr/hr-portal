import { describe, expect, it } from 'vitest';
import type { DayInput, DayResult } from '../shared/ports/attendance-rules.js';
import { computeDay } from './evaluate-day.js';
import { D, SCENARIOS, SHIFTS, at, d, dayInput, employee, fullDay, leave, record, request } from './fixtures.js';
import { shiftLateMinutes } from './shift.js';

const run = (overrides: Partial<DayInput> = {}) => computeDay(dayInput(overrides));

const EMPTY: DayResult = {
  shift1Status: null,
  shift2Status: null,
  dailyCode: null,
  lateMinutes: 0,
  earlyMinutes: 0,
  shortfallMinutes: 0,
  isCompensated: false,
};

describe('computeDay: trạng thái ca, DailyCode, phút thiếu hụt', () => {
  it('R6 muộn và sớm cộng vào shortfall', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:00' }) });
    expect(r).toMatchObject({
      lateMinutes: 20,
      earlyMinutes: 30,
      shortfallMinutes: 50,
      dailyCode: 'X',
      shift1Status: 'Muộn',
      shift2Status: 'Đúng giờ',
    });
  });

  it('R6 idempotent', () => {
    const punches = { in1: '08:20', out2: '17:00' };
    const clean = run({ record: fullDay(punches) });
    const stale = run({
      record: fullDay(punches, {
        shortfallMinutes: 999,
        dailyCode: 'Ro',
        isCompensated: true,
        shift1Status: 'Vắng (Ro)',
        flags: ['AUTO_OUT_MORNING'],
      }),
    });
    expect(stale).toEqual(clean);

    let rec = fullDay(punches);
    for (let i = 0; i < 3; i++) {
      rec = { ...rec, ...run({ record: rec }) };
      expect(run({ record: rec })).toEqual(clean);
    }
  });

  it.each(['08:00', '08:15:59', '08:16', '08:45'])('R5 lateMinutes bằng shiftLateMinutes (In %s)', (in1) => {
    const r = run({ record: fullDay({ in1 }) });
    expect(r.lateMinutes).toBe(shiftLateMinutes(D, 'MORNING', at(D, in1), SHIFTS));
  });

  it('R7 muộn rồi Ro', () => {
    const r = run({
      record: record({ in1: '08:20', in2: '13:30', out2: '17:30' }),
      now: at('2026-12-09', '10:00'),
    });
    expect(r).toMatchObject({
      shift1Status: 'Vắng (Ro)',
      shift2Status: 'Đúng giờ',
      lateMinutes: 20,
      shortfallMinutes: 0,
      dailyCode: '0.5X+0.5Ro',
    });
  });

  it('R19 thiếu Out sáng: Ro', () => {
    const r = run({ record: record({ in1: '08:00', in2: '13:30', out2: '17:30' }) });
    expect(r).toMatchObject({ shift1Status: 'Vắng (Ro)', shift2Status: 'Đúng giờ', dailyCode: '0.5X+0.5Ro' });
  });

  it('R19 thiếu cả hai mốc: Ro', () => {
    const r = run({ record: null });
    expect(r).toMatchObject({ shift1Status: 'Vắng (Ro)', shift2Status: 'Vắng (Ro)', dailyCode: 'Ro' });
  });

  it('R20 ca có In mà thiếu Out thành Ro đúng lúc khung Out đóng (ADR 0001)', () => {
    const rec = record({ in1: '08:02' });
    expect(run({ record: rec, now: at(D, '13:29:59') })).toMatchObject({ shift1Status: null, dailyCode: null });
    expect(run({ record: rec, now: at(D, '13:30') })).toMatchObject({ shift1Status: 'Vắng (Ro)', dailyCode: '0.5Ro' });
    const afternoon = record({ in1: '08:00', out1: '12:00', in2: '13:30' });
    expect(run({ record: afternoon, now: at(D, '23:58:59') }).shift2Status).toBeNull();
    expect(run({ record: afternoon, now: at(D, '23:59') })).toMatchObject({ shift2Status: 'Vắng (Ro)', dailyCode: '0.5X+0.5Ro' });
  });

  it('R21 đơn thiếu mốc cũ không đổi gì: ca vẫn Ro dù đơn đã duyệt', () => {
    const r = run({
      record: record({ in1: '08:00', in2: '13:30', out2: '17:30' }),
      requests: [request('MISSING_PUNCH', 'Đã duyệt', { shift: 'MORNING' })],
    });
    expect(r).toMatchObject({ shift1Status: 'Vắng (Ro)', dailyCode: '0.5X+0.5Ro' });
  });

  it('R21 chấm hộ mốc thiếu: ca hợp lệ', () => {
    const r = run({ record: fullDay({}, { sourceAudit: ['Tự bấm Teams', 'ADMIN_PROXY'] }) });
    expect(r).toMatchObject({ shift1Status: 'Đúng giờ', dailyCode: 'X' });
  });

  it('R27 bỏ qua sourceAudit', () => {
    const base = run({ record: fullDay({}, { sourceAudit: ['Tự bấm Teams'] }) });
    expect(run({ record: fullDay({}, { sourceAudit: ['ADMIN_PROXY'] }) })).toEqual(base);
    expect(run({ record: fullDay({}, { sourceAudit: [] }) })).toEqual(base);
  });

  it('R23 Out sớm hơn In', () => {
    const rec = fullDay({ in2: '14:00', out2: '13:40' });
    expect(run({ record: rec, now: at(D, '15:00') })).toMatchObject({
      shift1Status: 'Đúng giờ',
      shift2Status: 'Vắng (Ro)',
      shortfallMinutes: 0,
    });
  });

  it('R23 ca đang mở', () => {
    const r = run({ record: record({ in1: '08:05' }), now: at(D, '10:00') });
    expect(r).toMatchObject({ shift1Status: null, shift2Status: null, dailyCode: null });
  });

  it('R28 nghỉ chiều P', () => {
    const r = run({ record: record({ in1: '08:00', out1: '12:00' }), leaves: [leave('AFTERNOON', 'P')] });
    expect(r).toMatchObject({
      shift1Status: 'Đúng giờ',
      shift2Status: 'Nghỉ phép (P)',
      dailyCode: '0.5X+0.5P',
    });
  });

  it('R28 nghỉ cả ngày', () => {
    const r = run({ leaves: [leave('FULL_DAY', 'Ô')] });
    expect(r).toMatchObject({ shift1Status: 'Nghỉ ốm (Ô)', shift2Status: 'Nghỉ ốm (Ô)', dailyCode: 'Ô' });
  });

  it('R31 lễ thắng nghỉ', () => {
    const r = run({ holidays: [D], leaves: [leave('FULL_DAY', 'P')] });
    expect(r).toMatchObject({ shift1Status: 'Nghỉ lễ (L)', shift2Status: 'Nghỉ lễ (L)', dailyCode: 'L' });
  });

  it('R31 nghỉ thắng mốc', () => {
    const r = run({
      record: record({ in1: '08:40', in2: '13:30', out2: '17:30' }),
      leaves: [leave('MORNING', 'P')],
      requests: [request('LATE_GRACE', 'Đã duyệt', { shift: 'MORNING' })],
    });
    expect(r).toMatchObject({
      shift1Status: 'Nghỉ phép (P)',
      lateMinutes: 0,
      shortfallMinutes: 0,
      isCompensated: false,
      dailyCode: '0.5X+0.5P',
    });
  });

  it('R31 hai dòng nghỉ', () => {
    const r = run({ leaves: [leave('MORNING', 'P'), leave('FULL_DAY', 'KL')] });
    expect(r).toMatchObject({ shift1Status: 'Nghỉ không lương (KL)', shift2Status: 'Nghỉ không lương (KL)' });
    expect(r.dailyCode).toBe('KL');
  });

  it('R32 trước GoLive', () => {
    expect(run({ workDate: d('2026-12-04'), record: null, now: at('2027-01-31', '09:00') })).toEqual(EMPTY);
  });

  it('R32 trước StartDate, sau EndDate', () => {
    const now = at('2027-01-31', '09:00');
    expect(run({ employee: employee({ startDate: d('2026-12-09') }), now })).toEqual(EMPTY);
    expect(run({ employee: employee({ endDate: d('2026-12-07') }), now })).toEqual(EMPTY);
    // StartDate và EndDate đều trong phạm vi.
    expect(run({ employee: employee({ startDate: D, endDate: D }), now }).dailyCode).toBe('Ro');
  });

  it('R32 AttendanceRequired = Không', () => {
    expect(
      run({ employee: employee({ attendanceRequired: false }), record: fullDay({ in1: '08:40' }) }),
    ).toEqual(EMPTY);
  });

  it('R32 không xét cột Active', () => {
    const rec = fullDay({ in1: '08:20' });
    expect(run({ employee: employee({ active: false }), record: rec })).toEqual(
      run({ employee: employee({ active: true }), record: rec }),
    );
  });

  it('R26 xóa nghỉ sau hạn', () => {
    expect(run({ leaves: [leave('FULL_DAY', 'P')] }).dailyCode).toBe('P');
    expect(run({ leaves: [], now: at('2026-12-20', '09:00') }).dailyCode).toBe('Ro');
  });

  it('R18 shortfall không đổi DailyCode', () => {
    const r = run({ record: fullDay({ in1: '11:20' }) });
    expect(r).toMatchObject({ dailyCode: 'X', lateMinutes: 200, shortfallMinutes: 200 });
  });

  it('R40 đơn LATE_GRACE có Shift trống không áp cho ca nào', () => {
    const r = run({
      record: fullDay({ in1: '08:20', out2: '17:50' }),
      requests: [request('LATE_GRACE', 'Đã duyệt', { shift: null })],
    });
    expect(r).toMatchObject({ lateMinutes: 20, shortfallMinutes: 20, isCompensated: false });
  });

  it.each(['2026-12-12', '2026-12-13'])('R41 nghỉ phép vào Thứ 7, CN bị bỏ qua (%s)', (date) => {
    const workDate = d(date);
    expect(run({ workDate, leaves: [leave('FULL_DAY', 'P', workDate)] })).toEqual(EMPTY);
    expect(run({ workDate, leaves: [leave('MORNING', 'KL', workDate), leave('AFTERNOON', 'Ô', workDate)] })).toEqual(EMPTY);
  });
});

describe('computeDay: ân hạn và làm bù', () => {
  const grace = (status: 'Đã duyệt' | 'Chờ duyệt' | 'Từ chối' = 'Đã duyệt') =>
    request('LATE_GRACE', status, { shift: 'MORNING' });

  it('R9 bù sau 17:30', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:40' }), requests: [grace()] });
    expect(r).toMatchObject({ shortfallMinutes: 10, isCompensated: false, lateMinutes: 20 });
  });

  it('R9 nghỉ chiều', () => {
    const r = run({
      record: record({ in1: '08:20', out1: '12:20' }),
      leaves: [leave('AFTERNOON', 'P')],
      requests: [grace()],
    });
    expect(r).toMatchObject({ shortfallMinutes: 0, isCompensated: true, dailyCode: '0.5X+0.5P' });
  });

  it('R10 bù đủ', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:50' }), requests: [grace()] });
    expect(r).toMatchObject({ shortfallMinutes: 0, isCompensated: true, dailyCode: 'X', lateMinutes: 20 });
  });

  it('R10 bù thiếu 3 phút', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:47' }), requests: [grace()] });
    expect(r).toMatchObject({ shortfallMinutes: 3, isCompensated: false });
  });

  it('R11 sáng ân hạn, chiều không → 16', () => {
    const r = run({ record: fullDay({ in1: '08:20', in2: '13:46', out2: '17:50' }), requests: [grace()] });
    expect(r).toMatchObject({ lateMinutes: 36, shortfallMinutes: 16, isCompensated: true });
  });

  it.each(SCENARIOS)('R11 bất biến: %s', (_name, input) => {
    const r = computeDay(input);
    expect(r.shortfallMinutes).toBeLessThanOrEqual(r.lateMinutes + r.earlyMinutes);
    expect(r.shortfallMinutes).toBeGreaterThanOrEqual(0);
  });

  it('R12 từ chối', () => {
    const r = run({ record: fullDay({ in1: '08:25', out2: '18:30' }), requests: [grace('Từ chối')] });
    expect(r).toMatchObject({ shortfallMinutes: 25, isCompensated: false });
  });

  it('R12 không có đơn', () => {
    const r = run({ record: fullDay({ in1: '08:25', out2: '18:30' }) });
    expect(r).toMatchObject({ shortfallMinutes: 25, isCompensated: false });
  });

  it('R12 muộn ≥ 30 không có đơn', () => {
    expect(run({ record: fullDay({ in1: '08:40', out2: '18:30' }) }).shortfallMinutes).toBe(40);
  });

  it('R13 về sớm khi có đơn ân hạn đã duyệt', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:00' }), requests: [grace()] });
    expect(r).toMatchObject({ shortfallMinutes: 50, isCompensated: false });
  });

  it('R13 về sớm ca sáng không được bù bằng giờ ở lại chiều', () => {
    const r = run({ record: fullDay({ out1: '11:30', out2: '18:30' }) });
    expect(r).toMatchObject({ earlyMinutes: 30, shortfallMinutes: 30 });
  });

  it('R15 đang chờ', () => {
    const r = run({ record: fullDay({ in1: '08:20', out2: '17:50' }), requests: [grace('Chờ duyệt')] });
    expect(r).toMatchObject({ shortfallMinutes: 20, isCompensated: false });
  });

  it('R15 duyệt sau 23:59', () => {
    const r = run({
      record: fullDay({ in1: '08:20', out2: '17:50' }),
      requests: [grace('Đã duyệt')],
      now: at('2026-12-10', '15:00'),
    });
    expect(r).toMatchObject({ shortfallMinutes: 0, isCompensated: true });
  });

  it('R16 tin đơn đã duyệt', () => {
    expect(run({ record: fullDay({ in1: '08:35', out2: '17:30' }), requests: [grace()] })).toMatchObject({
      lateMinutes: 35,
      shortfallMinutes: 35,
    });
    expect(run({ record: fullDay({ in1: '08:35', out2: '18:05' }), requests: [grace()] })).toMatchObject({
      shortfallMinutes: 0,
      isCompensated: true,
    });
  });

  it('R39 phút sau giờ chỉ dùng để làm bù; phần dư không thành OT', () => {
    const later = run({ record: fullDay({ in1: '08:20', out2: '18:30' }), requests: [grace()] });
    expect(later).toMatchObject({ shortfallMinutes: 0, isCompensated: true });
    expect(later).not.toHaveProperty('otMinutes');
  });

  it('R7 ân hạn nhưng ca thành Ro', () => {
    const r = run({
      record: record({ in1: '08:20', in2: '13:30', out2: '17:50' }),
      requests: [grace()],
      now: at('2026-12-09', '10:00'),
    });
    expect(r).toMatchObject({ shift1Status: 'Vắng (Ro)', lateMinutes: 20, shortfallMinutes: 0, isCompensated: false });
  });
});

describe('computeDay: lũy kế theo trạng thái ca', () => {
  const morningLate = record({ in1: '08:25', in2: '13:30', out2: '17:30' });

  it('R39 ca thành Ro thì bỏ phút muộn', () => {
    expect(run({ record: morningLate })).toMatchObject({ shift1Status: 'Vắng (Ro)', lateMinutes: 25, shortfallMinutes: 0 });
  });

  it('R39 về sớm của ca Ro không cộng', () => {
    const r = run({ record: record({ out1: '11:30', in2: '13:30', out2: '17:30' }), now: at('2026-12-09', '10:00') });
    expect(r).toMatchObject({ shift1Status: 'Vắng (Ro)', earlyMinutes: 30, shortfallMinutes: 0 });
  });

  it('R39 ca đang mở tạm cộng phút muộn', () => {
    const r = run({ record: record({ in1: '08:20' }), now: at(D, '10:00') });
    expect(r).toMatchObject({ shift1Status: null, lateMinutes: 20, shortfallMinutes: 20 });
  });
});
