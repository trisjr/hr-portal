import { describe, expect, it } from 'vitest';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import { attendanceRules } from './index.js';
import { D, at, d, dayInput, fullDay, leave, record, request } from './fixtures.js';

const { computeDay, describeDay, monthlyDeduction } = attendanceRules;

describe('UAT', () => {
  it('UAT3 ca sáng đủ In/Out được 0.5 công', () => {
    const input = dayInput({ record: record({ in1: '08:05', out1: '12:01' }), now: at(D, '14:00') });
    expect(computeDay(input)).toMatchObject({ shift1Status: 'Đúng giờ', shift2Status: null, dailyCode: '0.5X' });
    expect(describeDay(input).morning.cell).toBe('X');
  });

  it('UAT8 muộn 20 có ân hạn, bù đủ → X, IsCompensated', () => {
    const r = computeDay(
      dayInput({
        record: fullDay({ in1: '08:20', out1: '12:00', in2: '13:30', out2: '17:50' }),
        requests: [request('LATE_GRACE', 'Đã duyệt', { shift: 'MORNING' })],
      }),
    );
    expect(r).toMatchObject({ dailyCode: 'X', isCompensated: true, shortfallMinutes: 0, lateMinutes: 20 });
  });

  it('UAT9 có lý do bị từ chối → cộng đủ, cuối tháng 0.25', () => {
    const day1 = computeDay(
      dayInput({
        record: fullDay({ in1: '08:25' }),
        requests: [request('LATE_GRACE', 'Từ chối', { shift: 'MORNING', reason: 'Xe hỏng' })],
      }),
    );
    const D2 = d('2026-12-09');
    const day2 = computeDay(dayInput({ workDate: D2, record: fullDay({ in1: '08:40', date: D2 }) }));
    expect(day1).toMatchObject({ shortfallMinutes: 25, dailyCode: 'X' });
    expect(day2).toMatchObject({ shortfallMinutes: 40, dailyCode: 'X' });
    expect(monthlyDeduction(day1.shortfallMinutes + day2.shortfallMinutes)).toBe(0.25);
  });

  it('UAT9 không có đơn → như bị từ chối', () => {
    expect(computeDay(dayInput({ record: fullDay({ in1: '08:25' }) })).shortfallMinutes).toBe(25);
  });
});

describe('Tình huống DoD', () => {
  it('DoD tính lại 5 lần, tổng tháng không đổi', () => {
    const graced = (date: string) => [request('LATE_GRACE', 'Đã duyệt', { shift: 'MORNING', workDate: d(date) })];
    const day = (date: string, punches: Parameters<typeof fullDay>[0], extra: Partial<DayInput> = {}) => {
      const workDate = d(date);
      return dayInput({ workDate, record: fullDay({ ...punches, date: workDate }), ...extra });
    };
    let inputs: DayInput[] = [
      day('2026-12-08', { in1: '08:20', out2: '17:45' }, { requests: graced('2026-12-08') }),
      day('2026-12-09', { in1: '08:25', out2: '17:00' }),
      day('2026-12-10', { in2: '13:50', out2: '17:30' }),
      day('2026-12-11', { in1: '08:40', out1: '11:30' }),
      day('2026-12-14', { in1: '08:20', in2: '13:46', out2: '17:50' }, { requests: graced('2026-12-14') }),
    ];
    const total = (xs: DayInput[]) => xs.reduce((sum, x) => sum + computeDay(x).shortfallMinutes, 0);
    const expected = total(inputs);
    expect(expected).toBe(5 + 25 + 30 + 20 + 40 + 30 + 16);

    for (let round = 0; round < 5; round++) {
      inputs = inputs.map((x) => ({ ...x, record: { ...x.record!, ...computeDay(x) } }));
      expect(total(inputs)).toBe(expected);
      expect(monthlyDeduction(total(inputs))).toBe(monthlyDeduction(expected));
    }
  });

  it('DoD thêm nghỉ phép cùng bản ghi → đổi theo nghỉ phép', () => {
    const base = { record: record({ in1: '08:30', out1: '12:00' }), now: at('2026-12-11', '09:00') };
    expect(computeDay(dayInput(base))).toMatchObject({ dailyCode: '0.5X+0.5Ro', shortfallMinutes: 30 });
    expect(computeDay(dayInput({ ...base, leaves: [leave('AFTERNOON', 'P')] }))).toMatchObject({
      dailyCode: '0.5X+0.5P',
      shortfallMinutes: 30,
    });
    expect(computeDay(dayInput({ ...base, leaves: [leave('FULL_DAY', 'P')] }))).toMatchObject({
      dailyCode: 'P',
      shortfallMinutes: 0,
      lateMinutes: 0,
    });
  });
});
