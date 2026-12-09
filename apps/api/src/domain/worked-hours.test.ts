import { describe, expect, it } from 'vitest';
import { at, D } from './fixtures.js';
import { workedHours } from './worked-hours.js';

const punches = (inMorning: string | null, outMorning: string | null, inAfternoon: string | null, outAfternoon: string | null) => ({
  inMorning: inMorning === null ? null : at(D, inMorning),
  outMorning: outMorning === null ? null : at(D, outMorning),
  inAfternoon: inAfternoon === null ? null : at(D, inAfternoon),
  outAfternoon: outAfternoon === null ? null : at(D, outAfternoon),
});

describe('workedHours', () => {
  it('Giờ làm theo mốc thật, không cắt theo khung ca, mỗi ca tối đa 4 giờ: 08:10–12:00 + 13:25–18:00 là 7.83', () => {
    expect(workedHours(punches('08:10', '12:00', '13:25', '18:00'))).toBe(7.83);
  });

  it('ca sáng Out muộn bị giới hạn 4 giờ: 08:01–13:18 + 13:31–17:31 là 8', () => {
    expect(workedHours(punches('08:01', '13:18', '13:31', '17:31'))).toBe(8);
  });

  it('ca chiều Out muộn bị giới hạn 4 giờ: 08:10–12:00 + 13:30–18:11 là 7.83', () => {
    expect(workedHours(punches('08:10', '12:00', '13:30', '18:11'))).toBe(7.83);
  });

  it('không ca nào vượt 4 giờ thì giữ nguyên: 08:07–12:01 + 13:49–17:30 là 7.58', () => {
    expect(workedHours(punches('08:07', '12:01', '13:49', '17:30'))).toBe(7.58);
  });

  it('ca thiếu Out tính 0 giờ cho ca đó', () => {
    expect(workedHours(punches('08:00', '12:00', '13:30', null))).toBe(4);
  });

  it('ngày không có mốc nào, hoặc không có bản ghi, là 0 giờ', () => {
    expect(workedHours(punches(null, null, null, null))).toBe(0);
    expect(workedHours(null)).toBe(0);
  });
});
