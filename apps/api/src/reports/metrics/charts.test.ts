import { describe, expect, test } from 'vitest';
import { workCalendar } from '../../shared/calendar.js';
import { parseLocalDate as d } from '../../shared/time.js';
import type { ShiftFact } from '../facts.js';
import { formatDate, formatPercent } from '../format.js';
import { LABELS } from '../labels.js';
import { makeFact } from '../testing/fixtures.js';
import { unitOf } from '../../shared/testing/fixtures.js';
import {
  alertFigure,
  attendanceGrid,
  countFigure,
  dayLabel,
  gridSection,
  lateRanking,
  memberBreakdown,
  memberMix,
  memberRanking,
  periodsByDate,
  rateFigure,
  ratePeriods,
  recentWorkdays,
  shiftBreakdown,
  shiftMix,
  violatorRanking,
  type ShiftMix,
} from './charts.js';
import { onTimeRate } from './rates.js';

const C = LABELS.charts;

type Shift = Partial<ShiftFact>;
const A: Shift = { status: 'ON_TIME', cell: 'X', hasIn: true };
const LEAVE_P: Shift = { status: 'P', cell: 'P', hasIn: false, hasOut: false };
const LEAVE_KL: Shift = { status: 'KL', cell: 'KL', hasIn: false, hasOut: false };
const HOLIDAY: Shift = { status: 'L', cell: 'L', hasIn: false, hasOut: false };
const RO: Shift = { status: 'Ro', cell: 'Ro', hasIn: false, hasOut: false };
const OPEN: Shift = { status: null, cell: null, hasIn: false, hasOut: false };
const OUT: Shift = { status: null, cell: '—', hasIn: false, hasOut: false };
const LATE: Shift = { status: 'LATE', cell: 'X', hasIn: true, lateMinutes: 20 };

const day = (a: Shift, b: Shift = a, over: Parameters<typeof makeFact>[0] = {}) => makeFact({ ...over, shifts: [a, b] });

const mix = (over: Partial<ShiftMix> = {}): ShiftMix => ({
  onTime: 0,
  late: 0,
  leave: 0,
  holiday: 0,
  missing: 0,
  open: 0,
  ...over,
});

describe('ngày và kỳ', () => {
  test('dayLabel: thứ viết tắt và ngày/tháng', () => {
    expect(dayLabel(d('2026-11-30'))).toBe('Mon 30/11');
    expect(dayLabel(d('2026-12-11'))).toBe('Fri 11/12');
  });

  test('recentWorkdays: 5 ngày làm việc kết thúc ở date, bỏ cuối tuần', () => {
    expect(recentWorkdays(d('2026-12-08'), workCalendar([]))).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08']);
    // Thứ 2: lùi qua chủ nhật và thứ 7.
    expect(recentWorkdays(d('2026-12-07'), workCalendar([]))).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']);
  });

  test('recentWorkdays: Ngày làm thay Thứ 7 là một điểm của xu hướng, CN vẫn bỏ', () => {
    expect(recentWorkdays(d('2026-12-08'), workCalendar([], [d('2026-12-05')]))).toEqual(['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07', '2026-12-08']);
  });

  test('recentWorkdays: bỏ Ngày lễ, lùi thêm cho đủ 5 ngày', () => {
    // Nghỉ Thứ 6 01/01, làm thay Thứ 7 02/01: Thứ 2 28/12 vẫn là một điểm.
    expect(recentWorkdays(d('2027-01-02'), workCalendar([d('2027-01-01')], [d('2027-01-02')]))).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-02',
    ]);
  });

  test('recentWorkdays: date là cuối tuần hoặc Ngày lễ thì vẫn là điểm cuối, 4 điểm trước là ngày làm việc', () => {
    expect(recentWorkdays(d('2026-12-12'), workCalendar([]))).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
    expect(recentWorkdays(d('2027-01-01'), workCalendar([d('2027-01-01')]))).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  });

  test('periodsByDate: nhóm fact theo ngày, đúng thứ tự dates', () => {
    const facts = [
      day(A, A, { personnelId: 'a', date: d('2026-12-08') }),
      day(A, A, { personnelId: 'b', date: d('2026-12-07') }),
      day(A, A, { personnelId: 'c', date: d('2026-12-08') }),
    ];
    const periods = periodsByDate(facts, [d('2026-12-07'), d('2026-12-08'), d('2026-12-09')]);
    expect(periods.map((p) => [p.at, p.facts.map((f) => f.personnelId)])).toEqual([
      ['2026-12-07', ['b']],
      ['2026-12-08', ['a', 'c']],
      ['2026-12-09', []],
    ]);
  });
});

describe('figure', () => {
  const rate = (numerator: number, denominator: number) => ({
    numerator,
    denominator,
    value: denominator === 0 ? null : numerator / denominator,
  });

  test('rateFigure: value là kỳ cuối, max 1, không tone, compare là kỳ liền trước, trend cũ trước', () => {
    const periods = [
      { at: d('2026-12-02'), rate: rate(0, 0) },
      { at: d('2026-12-03'), rate: rate(9, 10) },
      { at: d('2026-12-04'), rate: rate(4, 5) },
    ];
    const figure = rateFigure(periods, formatDate, C.prevDay);
    expect(figure).toEqual({
      value: 0.8,
      max: 1,
      compare: { label: C.prevDay, value: 0.9, display: formatPercent(0.9) },
      trend: [
        { label: '02/12/2026', value: null, display: '—' },
        { label: '03/12/2026', value: 0.9, display: '90.0%' },
        { label: '04/12/2026', value: 0.8, display: '80.0%' },
      ],
    });
    expect(figure).not.toHaveProperty('tone');
  });

  test('rateFigure: kỳ trước không có dữ liệu thì không có compare', () => {
    const periods = [
      { at: 1, rate: rate(5, 5) },
      { at: 2, rate: rate(0, 0) },
      { at: 3, rate: rate(3, 4) },
    ];
    const figure = rateFigure(periods, String, C.prevWeek);
    expect(figure.compare).toBeUndefined();
    expect(figure.value).toBe(0.75);
  });

  test('rateFigure: kỳ đang xem chưa có dữ liệu thì value null, vẫn có trend', () => {
    const figure = rateFigure(
      [
        { at: 1, rate: rate(1, 2) },
        { at: 2, rate: rate(0, 0) },
      ],
      String,
      C.prevWeek,
    );
    expect(figure.value).toBeNull();
    expect(figure.compare).toEqual({ label: C.prevWeek, value: 0.5, display: '50.0%' });
    expect(figure.trend?.map((t) => t.value)).toEqual([0.5, null]);
  });

  test('ratePeriods: tính tỷ lệ cho từng kỳ', () => {
    const facts = [
      day(A, A, { date: d('2026-12-07') }),
      day({ ...A, lateMinutes: 30 }, A, { date: d('2026-12-08') }),
    ];
    const periods = ratePeriods(periodsByDate(facts, [d('2026-12-07'), d('2026-12-08')]), onTimeRate);
    expect(periods.map((p) => [p.at, p.rate.numerator, p.rate.denominator])).toEqual([
      ['2026-12-07', 2, 2],
      ['2026-12-08', 1, 2],
    ]);
  });

  test('countFigure: meter done trên total; total 0 thì chưa có số', () => {
    expect(countFigure(18, 25)).toEqual({ value: 18, max: 25 });
    expect(countFigure(0, 0)).toEqual({ value: null });
  });

  test('alertFigure: dương thì critical, bằng 0 thì không có figure', () => {
    expect(alertFigure(3)).toEqual({ figure: { value: 3, tone: 'critical' } });
    expect(alertFigure(0)).toEqual({});
  });
});

describe('cơ cấu ca', () => {
  test('shiftMix: mỗi trạng thái vào đúng nhóm, ca ngoài phạm vi bị bỏ, ca status null là open', () => {
    const facts = [
      day(A, LATE),
      day(LEAVE_P, LEAVE_KL),
      day({ ...LEAVE_P, status: 'Ô', cell: 'Ô' }, HOLIDAY),
      day(RO, OPEN),
      day(OUT, OUT),
      // Muộn đang chờ ân hạn: status vẫn là Muộn, ô là Chờ.
      day({ ...LATE, cell: 'PENDING' }, OUT),
    ];
    expect(shiftMix(facts)).toEqual({ onTime: 1, late: 2, leave: 3, holiday: 1, missing: 1, open: 1 });
  });

  test('shiftBreakdown: parts theo thứ tự On time, Late, Leave, Missing; tổng values + open bằng số ca', () => {
    const section = shiftBreakdown('H', [{ label: 'Mon', mix: mix({ onTime: 8, late: 2, leave: 2, missing: 1, open: 3 }) }]);
    expect(section.parts).toEqual([
      { label: C.shiftParts.onTime, tone: 'good' },
      { label: C.shiftParts.late, tone: 'warning' },
      { label: C.shiftParts.leave, tone: 'neutral' },
      { label: C.shiftParts.missing, tone: 'critical' },
    ]);
    expect(section.openLabel).toBe(C.shiftOpen);
    expect(section.rows).toEqual([{ label: 'Mon', values: [8, 2, 2, 1], open: 3 }]);
    const row = section.rows[0]!;
    expect(row.values.reduce((a, b) => a + b, 0) + row.open).toBe(16);
    expect(section.summary).toBe(
      C.shiftsSummary(16, ['8 on time', '2 late', '2 leave', '1 missing', '3 open']),
    );
  });

  test('shiftBreakdown: Holiday chỉ thêm khi có ít nhất một hàng có ca L, đứng trước Missing', () => {
    const section = shiftBreakdown('H', [
      { label: 'Mon', mix: mix({ onTime: 10 }) },
      { label: 'Tue', mix: mix({ holiday: 10 }) },
    ]);
    expect(section.parts.map((p) => p.label)).toEqual([
      C.shiftParts.onTime,
      C.shiftParts.late,
      C.shiftParts.leave,
      C.shiftParts.holiday,
      C.shiftParts.missing,
    ]);
    expect(section.parts[3]!.tone).toBe('neutral');
    expect(section.rows.map((r) => r.values)).toEqual([
      [10, 0, 0, 0, 0],
      [0, 0, 0, 10, 0],
    ]);
  });

  test('shiftBreakdown: không có ca nào thì rows rỗng và có emptyText', () => {
    const section = shiftBreakdown('H', [{ label: 'Mon', mix: mix() }]);
    expect(section.rows).toEqual([]);
    expect(section.emptyText).toBe(C.noShifts);
  });
});

describe('cơ cấu người', () => {
  const of = (...facts: ReturnType<typeof day>[]) => memberMix(facts);

  test('nghỉ cả ngày (P, Ô, KL, L, hoặc ghép) là Leave dù không có mốc nào', () => {
    expect(of(day(LEAVE_P, LEAVE_KL), day(HOLIDAY), day(LEAVE_P, HOLIDAY))).toMatchObject({ leave: 3, onTime: 0, open: 0 });
  });

  test('có In ở ca phải làm: có ca muộn là Late, ngược lại On time', () => {
    expect(of(day(A, A))).toMatchObject({ onTime: 1 });
    expect(of(day(A, LATE))).toMatchObject({ late: 1, onTime: 0 });
    // Nửa ngày phép: ca còn lại có In đúng giờ thì vẫn là On time, không phải Leave.
    expect(of(day(LEAVE_P, A))).toMatchObject({ onTime: 1, leave: 0 });
    expect(of(day(LEAVE_P, LATE))).toMatchObject({ late: 1, leave: 0 });
  });

  test('chưa có In: có ca Ro là Missing, ngược lại là open', () => {
    expect(of(day(RO, RO))).toMatchObject({ missing: 1 });
    expect(of(day(RO, OPEN))).toMatchObject({ missing: 1 });
    expect(of(day(OPEN, OPEN))).toMatchObject({ open: 1 });
    // Ro ở một ca nhưng đã có In ở ca kia: đã có mặt.
    expect(of(day(RO, A))).toMatchObject({ onTime: 1, missing: 0 });
  });

  test('mỗi người đúng một nhóm; người không có ca theo lịch nào bị bỏ', () => {
    const m = of(day(A), day(LATE), day(LEAVE_P), day(RO), day(OPEN), day(OUT));
    expect(m).toEqual({ onTime: 1, late: 1, leave: 1, missing: 1, open: 1 });
  });

  test('memberBreakdown: parts On time, Late, Leave, Missing, nhãn open Not yet, không có Holiday', () => {
    const section = memberBreakdown('H', '08/12/2026', { onTime: 5, late: 1, leave: 2, missing: 1, open: 1 }, 'x');
    expect(section.parts.map((p) => [p.label, p.tone])).toEqual([
      [C.shiftParts.onTime, 'good'],
      [C.shiftParts.late, 'warning'],
      [C.shiftParts.leave, 'neutral'],
      [C.shiftParts.missing, 'critical'],
    ]);
    expect(section.openLabel).toBe(C.memberOpen);
    expect(section.rows).toEqual([{ label: '08/12/2026', values: [5, 1, 2, 1], open: 1 }]);
    expect(section.summary).toBe(C.membersSummary(10, ['5 on time', '1 late', '2 leave', '1 missing', '1 not yet']));
  });

  test('memberBreakdown: không có ai thì rows rỗng và dùng emptyText được truyền', () => {
    const section = memberBreakdown('H', 'x', { onTime: 0, late: 0, leave: 0, missing: 0, open: 0 }, 'No members');
    expect(section).toMatchObject({ rows: [], emptyText: 'No members', summary: 'No members' });
  });
});

describe('xếp hạng', () => {
  const late = (fullName: string, lateMinutes: number, shift: 'MORNING' | 'AFTERNOON' = 'MORNING', graced = false) => ({
    personnelId: fullName,
    fullName,
    shift,
    lateMinutes,
    graced,
  });

  test('lateRanking: phút giảm dần, rồi theo tên; có note ca và graced; graced thì trung tính', () => {
    const section = lateRanking('Late', [late('Bình', 20), late('An', 20, 'AFTERNOON'), late('Cúc', 45, 'MORNING', true), late('Dũng', 23)], 'None');
    expect(section.rows).toEqual([
      { label: 'Cúc', value: 45, display: C.minutes(45), note: 'morning shift, graced', tone: 'neutral' },
      { label: 'Dũng', value: 23, display: '23 min', note: 'morning shift', tone: 'warning' },
      { label: 'An', value: 20, display: '20 min', note: 'afternoon shift', tone: 'warning' },
      { label: 'Bình', value: 20, display: '20 min', note: 'morning shift', tone: 'warning' },
    ]);
    expect(section.summary).toBe(C.lateSummary(4, 45));
    expect(section.emptyText).toBe('None');
  });

  test('lateRanking: không ai muộn thì rows rỗng', () => {
    expect(lateRanking('Late', [], 'None')).toMatchObject({ rows: [], emptyText: 'None', summary: 'None' });
  });

  test('violatorRanking: số vi phạm giảm dần rồi theo tên, tone warning', () => {
    const v = (fullName: string, count: number) => ({ personnelId: fullName, fullName, unit: unitOf('Mountain'), count });
    const section = violatorRanking('Repeat', [v('Bình', 2), v('An', 2), v('Cúc', 3)], 'None');
    expect(section.rows).toEqual([
      { label: 'Cúc', value: 3, display: '3 violations', tone: 'warning' },
      { label: 'An', value: 2, display: '2 violations', tone: 'warning' },
      { label: 'Bình', value: 2, display: '2 violations', tone: 'warning' },
    ]);
    expect(section.summary).toBe(C.repeatSummary(3, 3));
    expect(violatorRanking('Repeat', [], 'None').rows).toEqual([]);
  });

  test('memberRanking: mọi thành viên, muộn + sớm giảm dần, warning khi > 0, neutral khi 0', () => {
    const m = (fullName: string, late: number, early: number) => ({
      person: { personnelId: fullName, fullName, unit: unitOf('Mountain') },
      late,
      early,
    });
    const section = memberRanking('Compliance', [m('Vân', 0, 0), m('An', 0, 0), m('Bình', 2, 1), m('Cúc', 1, 0)], 'None');
    expect(section.rows).toEqual([
      { label: 'Bình', value: 3, display: '2 late, 1 early', tone: 'warning' },
      { label: 'Cúc', value: 1, display: '1 late, 0 early', tone: 'warning' },
      { label: 'An', value: 0, display: '0 late, 0 early', tone: 'neutral' },
      { label: 'Vân', value: 0, display: '0 late, 0 early', tone: 'neutral' },
    ]);
    expect(section.summary).toBe(C.memberSummary(4, 2));
    expect(memberRanking('Compliance', [], 'None')).toMatchObject({ rows: [], emptyText: 'None' });
  });
});

describe('lưới người × ngày × ca', () => {
  const MON = d('2026-11-30');
  const TUE = d('2026-12-01');
  const row = (fullName: string, date: typeof MON, a: Shift, b: Shift, over: Parameters<typeof makeFact>[0] = {}) =>
    day(a, b, { personnelId: fullName, fullName, date, ...over });

  test('mã ô: X muộn là số phút, X đúng giờ là X, nghỉ là chính mã, Ro, Chờ; —, null và người không eligible là null', () => {
    const facts = [
      row('An', MON, { ...LATE, lateMinutes: 12 }, A),
      row('An', TUE, LEAVE_P, { ...LATE, cell: 'PENDING' }),
      row('Bình', MON, { ...LEAVE_KL, cell: 'KL' }, { ...HOLIDAY }),
      row('Bình', TUE, { ...LEAVE_P, status: 'Ô', cell: 'Ô' }, RO),
      row('Cúc', MON, OUT, OPEN),
      row('Cúc', TUE, A, A, { eligible: false }),
    ];
    const grid = attendanceGrid(facts, [MON, TUE]);
    const cells = (name: string) => grid.rows.find((r) => r.person.fullName === name)?.cells.map((c) => c?.code ?? null);
    expect(cells('An')).toEqual(['X', 'X', 'P', 'PENDING']);
    expect(cells('Bình')).toEqual(['KL', 'L', 'Ô', 'Ro']);
    // Cúc: thứ 2 ngoài phạm vi và ca mở; thứ 3 không còn trong hạn nên không có fact nào.
    expect(cells('Cúc')).toEqual([null, null, null, null]);

    const section = gridSection('Grid', grid, 'Empty');
    const byName = (name: string) => section.rows.find((r) => r.label === name)!.cells;
    // An thứ 2 ca sáng: X muộn 12 phút.
    expect(byName('An')[0]).toEqual({ code: '12', tone: 'warning', title: 'Mon 30/11, morning: late 12 min' });
    expect(byName('An')[1]).toEqual({ code: 'X', tone: 'good', title: 'Mon 30/11, afternoon: on time' });
    expect(byName('An')[2]).toEqual({ code: 'P', tone: 'neutral', title: 'Tue 01/12, morning: annual leave' });
    expect(byName('An')[3]).toEqual({ code: 'Pending', tone: 'neutral', title: 'Tue 01/12, afternoon: pending decision' });
    expect(byName('Bình').map((c) => [c?.code, c?.tone])).toEqual([
      ['KL', 'neutral'],
      ['L', 'neutral'],
      ['Ô', 'neutral'],
      ['Ro', 'critical'],
    ]);
    expect(byName('Bình').map((c) => c?.title)).toEqual([
      'Mon 30/11, morning: unpaid leave',
      'Mon 30/11, afternoon: holiday',
      'Tue 01/12, morning: sick leave',
      'Tue 01/12, afternoon: missing data',
    ]);
    expect(byName('Cúc')).toEqual([null, null, null, null]);
  });

  test('ca muộn đã ân hạn thì ô là số phút nhưng trung tính', () => {
    const facts = [row('An', MON, { ...A, lateMinutes: 25, graced: true }, A)];
    const section = gridSection('Grid', attendanceGrid(facts, [MON]), 'Empty');
    expect(section.rows[0]!.cells[0]).toEqual({
      code: '25',
      tone: 'neutral',
      title: 'Mon 30/11, morning: late 25 min, graced',
    });
  });

  test('cột theo ngày, mỗi ngày AM và PM; legend cố định', () => {
    const section = gridSection('Grid', attendanceGrid([row('An', MON, A, A)], [MON, TUE]), 'Empty');
    expect(section.columns).toEqual([
      { group: 'Mon 30/11', label: 'AM' },
      { group: 'Mon 30/11', label: 'PM' },
      { group: 'Tue 01/12', label: 'AM' },
      { group: 'Tue 01/12', label: 'PM' },
    ]);
    expect(section.rows[0]!.cells).toHaveLength(4);
    expect(section.legend).toEqual([
      { code: 'X', label: 'On time', tone: 'good' },
      { code: 'min', label: 'Late, minutes', tone: 'warning' },
      { code: 'P', label: 'Annual leave', tone: 'neutral' },
      { code: 'Ô', label: 'Sick leave', tone: 'neutral' },
      { code: 'KL', label: 'Unpaid leave', tone: 'neutral' },
      { code: 'L', label: 'Holiday', tone: 'neutral' },
      { code: 'Ro', label: 'Missing data', tone: 'critical' },
      { code: 'Pending', label: 'Pending decision', tone: 'neutral' },
    ]);
  });

  test('Ngày làm thay Thứ 7 trong danh sách ngày: cột Sat sau Thứ 6, ô mang mã của ngày đó', () => {
    const FRI = d('2026-12-04');
    const SAT = d('2026-12-05');
    const facts = [row('An', FRI, A, A), row('An', SAT, { ...LATE, lateMinutes: 7 }, A)];
    const section = gridSection('Grid', attendanceGrid(facts, [FRI, SAT]), 'Empty');
    expect(section.columns.map((c) => c.group)).toEqual(['Fri 04/12', 'Fri 04/12', 'Sat 05/12', 'Sat 05/12']);
    expect(section.rows[0]!.cells[2]).toEqual({ code: '7', tone: 'warning', title: 'Sat 05/12, morning: late 7 min' });
    expect(section.summary).toBe(C.gridSummary(1, 2, 0, 1));
  });

  test('ngày chưa tới thành cột upcoming ở cuối, ô null; summary chỉ đếm ngày đã qua', () => {
    const facts = [row('An', MON, RO, LATE)];
    const section = gridSection('Grid', attendanceGrid(facts, [MON], [TUE]), 'Empty');
    expect(section.columns).toEqual([
      { group: 'Mon 30/11', label: 'AM' },
      { group: 'Mon 30/11', label: 'PM' },
      { group: 'Tue 01/12', label: 'AM', upcoming: true },
      { group: 'Tue 01/12', label: 'PM', upcoming: true },
    ]);
    expect(section.rows[0]!.cells.map((c) => c?.code ?? null)).toEqual(['Ro', '20', null, null]);
    expect(section.summary).toBe('1 member, 1 day: 1 missing-data shift, 1 late shift.');
  });

  test('hàng sắp theo số ô Ro giảm dần, rồi số ca muộn, rồi tên', () => {
    const facts = [
      row('An', MON, A, A),
      row('Bình', MON, LATE, A),
      row('Cúc', MON, RO, A),
      row('Dũng', MON, LATE, LATE),
      row('Em', MON, RO, RO),
      row('Giang', MON, LATE, A),
    ];
    expect(attendanceGrid(facts, [MON]).rows.map((r) => r.person.fullName)).toEqual(['Em', 'Cúc', 'Dũng', 'Bình', 'Giang', 'An']);
  });

  test('summary đếm người, ngày, ca Ro và ca muộn; không có ai thì emptyText', () => {
    const facts = [row('An', MON, RO, LATE), row('Bình', TUE, LATE, RO)];
    const section = gridSection('Grid', attendanceGrid(facts, [MON, TUE]), 'Empty');
    expect(section.summary).toBe(C.gridSummary(2, 2, 2, 2));
    expect(section.summary).toBe('2 members, 2 days: 2 missing-data shifts, 2 late shifts.');

    const none = gridSection('Grid', attendanceGrid([], [MON]), 'Empty');
    expect(none).toMatchObject({ rows: [], emptyText: 'Empty', summary: 'Empty' });
    expect(none.legend).toHaveLength(8);
  });
});
