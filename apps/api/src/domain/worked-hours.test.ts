import { describe, expect, it } from 'vitest';
import { at, D } from './fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';
import { workedHours } from './worked-hours.js';

const punches = (inMorning: string | null, outMorning: string | null, inAfternoon: string | null, outAfternoon: string | null) => ({
  inMorning: inMorning === null ? null : at(D, inMorning),
  outMorning: outMorning === null ? null : at(D, outMorning),
  inAfternoon: inAfternoon === null ? null : at(D, inAfternoon),
  outAfternoon: outAfternoon === null ? null : at(D, outAfternoon),
});

const hours = (...p: Parameters<typeof punches>) => workedHours(D, punches(...p), SHIFTS);

describe('workedHours', () => {
  it('Giờ làm theo mốc thật khi In không sớm hơn đầu ca: 08:07–12:01 + 13:49–17:30 là 7.58', () => {
    expect(hours('08:07', '12:01', '13:49', '17:30')).toBe(7.58);
  });

  it('In sớm hơn đầu ca thì tính từ đầu ca, cả hai ca: 07:50–11:40 + 13:25–17:00 là 7.17', () => {
    expect(hours('07:50', '11:40', '13:25', '17:00')).toBe(7.17);
  });

  it('Out muộn vẫn tính, giờ dư ca chiều bù giờ thiếu ca sáng, cả ngày tối đa 8 giờ: 08:10–12:00 + 13:30–18:11 là 8', () => {
    expect(hours('08:10', '12:00', '13:30', '18:11')).toBe(8);
  });

  it('Out muộn ca chiều bù ca sáng thiếu, tổng dưới 8 giờ giữ nguyên: 08:30–12:00 + 13:30–17:45 là 7.75', () => {
    expect(hours('08:30', '12:00', '13:30', '17:45')).toBe(7.75);
  });

  it('Out sáng muộn qua trưa vẫn tính, cả ngày tối đa 8 giờ: 08:01–13:18 + 13:31–17:31 là 8', () => {
    expect(hours('08:01', '13:18', '13:31', '17:31')).toBe(8);
  });

  it('chỉ một ca đủ mốc thì ca đó không bị giới hạn 4 giờ: 08:00–12:30, ca chiều thiếu Out, là 4.5', () => {
    expect(hours('08:00', '12:30', '13:30', null)).toBe(4.5);
  });

  it('ca thiếu In mà có Out tính 0 giờ cho ca đó', () => {
    expect(hours(null, '12:00', '13:30', '17:30')).toBe(4);
  });

  it('ngày không có mốc nào, hoặc không có bản ghi, là 0 giờ', () => {
    expect(hours(null, null, null, null)).toBe(0);
    expect(workedHours(D, null, SHIFTS)).toBe(0);
  });
});
