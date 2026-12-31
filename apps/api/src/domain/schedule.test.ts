import { describe, expect, it } from 'vitest';
import { workCalendar } from '../shared/calendar.js';
import type { HrRequest } from '../shared/model/request.js';
import { d, employee, leave, request } from './fixtures.js';
import { timeOffAround, type TimeOffWindow } from './schedule.js';

/** Thứ 6; cuối tuần liền sau là 02/01 và 03/01. */
const NEW_YEAR = d('2027-01-01');

const timeOff = (today: string, over: Partial<TimeOffWindow> = {}, person = employee()) =>
  timeOffAround(person, d(today), {
    from: d('2026-12-01'),
    to: d('2027-02-02'),
    calendar: workCalendar([NEW_YEAR]),
    leaves: [],
    requests: [],
    goLiveDate: d('2026-12-07'),
    ...over,
  });

describe('timeOffAround: đợt nghỉ', () => {
  it.each(['2027-01-01', '2027-01-02', '2027-01-03'])('Ngày lễ Thứ 6 nối cuối tuần: hôm nay là %s cũng ra cùng một đợt, vào ca sáng Thứ 2', (today) => {
    expect(timeOff(today)).toEqual({ from: '2027-01-01', to: '2027-01-03', next: { date: '2027-01-04', shifts: ['MORNING', 'AFTERNOON'] } });
  });

  it('nghỉ phép cả ngày liền trước Ngày lễ thì nối vào đợt nghỉ', () => {
    expect(timeOff('2027-01-01', { leaves: [leave('FULL_DAY', 'P', d('2026-12-31'))] })?.from).toBe('2026-12-31');
  });

  it('ca vắng Admin quyết KL cả ngày cũng là ngày nghỉ', () => {
    const absence: HrRequest = {
      ...request('ABSENT_SHIFT', 'ACCEPTED', { shift: 'MORNING', workDate: d('2026-12-31') }),
      absence: { code: 'KL', fullDay: true, ruleBreach: false },
    };
    expect(timeOff('2027-01-01', { requests: [absence] })?.from).toBe('2026-12-31');
  });

  it('Ngày làm thay cắt đợt nghỉ: phải vào ca ngay Thứ 7', () => {
    expect(timeOff('2027-01-01', { calendar: workCalendar([NEW_YEAR], [d('2027-01-02')]) })).toEqual({
      from: '2027-01-01',
      to: '2027-01-01',
      next: { date: '2027-01-02', shifts: ['MORNING', 'AFTERNOON'] },
    });
  });

  it('ngày đi làm lại nghỉ phép ca sáng: chỉ còn ca chiều', () => {
    expect(timeOff('2027-01-01', { leaves: [leave('MORNING', 'P', d('2027-01-04'))] })?.next).toEqual({ date: '2027-01-04', shifts: ['AFTERNOON'] });
  });

  it('nghỉ phép từng ca đủ cả ngày thì đợt nghỉ kéo dài thêm ngày đó', () => {
    const leaves = [leave('MORNING', 'P', d('2027-01-04')), leave('AFTERNOON', 'KL', d('2027-01-04'))];
    expect(timeOff('2027-01-01', { leaves })).toMatchObject({ to: '2027-01-04', next: { date: '2027-01-05' } });
  });

  it('ngày trước ngày vào làm không thuộc đợt nghỉ', () => {
    expect(timeOff('2027-01-02', {}, employee({ startDate: d('2027-01-02') }))?.from).toBe('2027-01-02');
  });

  it('null khi hôm nay có ca, người đó không phải chấm công, hoặc nghỉ việc trong đợt nghỉ', () => {
    expect(timeOff('2027-01-04')).toBeNull();
    expect(timeOff('2027-01-04', { leaves: [leave('MORNING', 'P', d('2027-01-04'))] })).toBeNull();
    expect(timeOff('2027-01-01', {}, employee({ attendanceRequired: false }))).toBeNull();
    expect(timeOff('2027-01-01', {}, employee({ endDate: d('2027-01-03') }))).toBeNull();
  });

  it('null khi đợt nghỉ dài quá khoảng ngày được xét, ở đầu nào cũng vậy', () => {
    expect(timeOff('2027-01-02', { from: NEW_YEAR })).toBeNull();
    expect(timeOff('2027-01-01', { to: d('2027-01-03') })).toBeNull();
  });
});
