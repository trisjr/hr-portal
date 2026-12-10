import { describe, expect, it } from 'vitest';
import type { LogworkStatus } from '../shared/model/attendance.js';
import type { RequestStatus } from '../shared/model/request.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import { computeDay, describeDay } from './evaluate-day.js';
import { D, SCENARIOS, at, d, dayInput, employee, fullDay, leave, record, request } from './fixtures.js';

const AFTER_DEADLINE = at('2026-12-09', '10:00');

/** Ngày đủ mốc đúng giờ với `logworkStatus` và đơn `NO_LOGWORK` tùy chọn. */
function logworkDay(status: LogworkStatus, req: RequestStatus | null, now?: Date): DayInput {
  return dayInput({
    record: fullDay({ logworkStatus: status }),
    requests: req === null ? [] : [request('NO_LOGWORK', req)],
    ...(now ? { now } : {}),
  });
}

const LOGWORK_SCENARIOS: Array<[string, DayInput]> = [
  ['Không, đơn từ chối', logworkDay('MISSING', 'Từ chối')],
  ['Không, đơn chờ, qua hạn', logworkDay('MISSING', 'Chờ duyệt', AFTER_DEADLINE)],
  ['Không, không đơn, qua hạn', logworkDay('MISSING', null, AFTER_DEADLINE)],
  ['Không, không đơn, trước hạn', logworkDay('MISSING', null)],
  ['Lỗi đọc, qua hạn', logworkDay('READ_ERROR', null, AFTER_DEADLINE)],
  ['Lỗi đọc, đơn từ chối', logworkDay('READ_ERROR', 'Từ chối')],
  ['EXPLAINED', logworkDay('EXPLAINED', 'Đã duyệt', AFTER_DEADLINE)],
];

describe('describeDay: logwork', () => {
  it('R29 NO_LOGWORK từ chối vẫn X', () => {
    const rejected = computeDay(logworkDay('MISSING', 'Từ chối'));
    expect(rejected).toMatchObject({ dailyCode: 'X', shortfallMinutes: 0 });
    expect(rejected).toEqual(computeDay(logworkDay('LOGGED', null)));
  });

  it('R29 NO_LOGWORK chờ không thành Chờ', () => {
    const detail = describeDay(logworkDay('MISSING', 'Chờ duyệt'));
    expect([detail.morning.cell, detail.afternoon.cell]).toEqual(['X', 'X']);
    expect(detail.dayViolations).toEqual([]);
  });

  it('R30 vi phạm khi bị từ chối', () => {
    expect(describeDay(logworkDay('MISSING', 'Từ chối')).dayViolations).toEqual(['NO_LOGWORK']);
  });

  it('R30 không nộp đơn thì không vi phạm, dù đã qua ngày hôm sau (ADR 0001: không còn hạn giải trình)', () => {
    expect(describeDay(logworkDay('MISSING', null, AFTER_DEADLINE)).dayViolations).toEqual([]);
  });

  it('R30 Lỗi đọc không vi phạm', () => {
    for (const input of [logworkDay('READ_ERROR', null, AFTER_DEADLINE), logworkDay('READ_ERROR', 'Từ chối')]) {
      expect(describeDay(input).dayViolations).toEqual([]);
      expect(computeDay(input)).toEqual(computeDay(logworkDay('LOGGED', null)));
    }
  });

  it('R30 đang chờ chưa vi phạm', () => {
    expect(describeDay(logworkDay('MISSING', 'Chờ duyệt', AFTER_DEADLINE)).dayViolations).toEqual([]);
  });

  it('R30 ngày thiếu logwork bị từ chối vẫn vi phạm dù người đó đã thôi phải logwork (ADR 0013)', () => {
    const input = { ...logworkDay('MISSING', 'Từ chối'), employee: employee({ logworkRequired: false }) };
    expect(describeDay(input).dayViolations).toEqual(['NO_LOGWORK']);
  });
});

describe('describeDay: ô và vi phạm từng ca', () => {
  const cells = (input: DayInput) => {
    const r = describeDay(input);
    return [r.morning.cell, r.afternoon.cell];
  };
  const morning = (input: DayInput) => describeDay(input).morning;

  it('R33 ô ngoài phạm vi là —', () => {
    const now = at('2027-01-31', '09:00');
    const lateNoLogwork = fullDay({ in1: '08:40', logworkStatus: 'MISSING' });
    const inputs = [
      dayInput({ workDate: d('2026-12-04'), now }),
      dayInput({ employee: employee({ startDate: d('2026-12-09') }), record: lateNoLogwork, now }),
      dayInput({ employee: employee({ endDate: d('2026-12-07') }), record: lateNoLogwork, now }),
      dayInput({ employee: employee({ attendanceRequired: false }), record: lateNoLogwork, now }),
    ];
    for (const input of inputs) {
      const r = describeDay(input);
      expect(r.morning).toMatchObject({ cell: '—', violations: [] });
      expect(r.afternoon).toMatchObject({ cell: '—', violations: [] });
      expect(r.dayViolations).toEqual([]);
    }
  });

  it('R33 ô từng ca', () => {
    expect(cells(dayInput({ workDate: d('2026-12-12') }))).toEqual([null, null]);
    expect(cells(dayInput({ workDate: d('2026-12-12'), holidays: [d('2026-12-12')] }))).toEqual(['L', 'L']);
    expect(
      cells(dayInput({ record: record({ in1: '08:00', out1: '12:00' }), leaves: [leave('Chiều', 'P')] })),
    ).toEqual(['X', 'P']);
    expect(
      cells(
        dayInput({
          record: fullDay({ in1: '08:20' }),
          requests: [request('LATE_GRACE', 'Chờ duyệt', { shift: 'Sáng' })],
        }),
      ),
    ).toEqual(['PENDING', 'X']);
    expect(cells(dayInput())).toEqual(['Ro', 'Ro']);
    expect(cells(dayInput({ record: record({ in1: '08:05' }), now: at(D, '10:00') }))).toEqual([null, null]);
    expect(cells(dayInput({ holidays: [D] }))).toEqual(['L', 'L']);
    expect(cells(dayInput({ leaves: [leave('Sáng', 'KL'), leave('Chiều', 'Ô')] }))).toEqual(['KL', 'Ô']);
  });

  it('R33 vi phạm từng ca', () => {
    const graced = (status: RequestStatus) => [request('LATE_GRACE', status, { shift: 'Sáng' })];

    expect(morning(dayInput({ record: fullDay({ in1: '08:20' }) })).violations).toEqual(['LATE_NOT_GRACED']);
    expect(morning(dayInput({ record: fullDay({ in1: '08:20' }), requests: graced('Từ chối') })).violations).toEqual([
      'LATE_NOT_GRACED',
    ]);

    const approvedShort = morning(
      dayInput({ record: fullDay({ in1: '08:20', out2: '17:40' }), requests: graced('Đã duyệt') }),
    );
    expect(approvedShort).toMatchObject({ violations: [], graced: true, lateMinutes: 20 });

    expect(morning(dayInput({ record: fullDay({ in1: '08:20' }), requests: graced('Chờ duyệt') }))).toMatchObject({
      violations: [],
      graced: false,
    });

    expect(describeDay(dayInput({ record: fullDay({ out2: '17:00' }) })).afternoon).toMatchObject({
      violations: ['EARLY_LEAVE'],
      earlyMinutes: 30,
    });

    // Ca thiếu mốc là Ro nhưng không phải vi phạm (ADR 0001).
    expect(morning(dayInput({ record: record({ in1: '08:00', in2: '13:30', out2: '17:30' }) }))).toMatchObject({
      cell: 'Ro',
      violations: [],
    });

    const lateThenRo = morning(dayInput({ record: record({ in1: '08:20', in2: '13:30', out2: '17:30' }) }));
    expect(lateThenRo).toMatchObject({ cell: 'Ro', violations: [], lateMinutes: 20 });

    const noPunches = describeDay(dayInput());
    expect(noPunches.morning).toMatchObject({ cell: 'Ro', violations: [] });
    expect(noPunches.afternoon).toMatchObject({ cell: 'Ro', violations: [] });
  });

  it('R33 LATE_GRACE chờ: ô Chờ nhưng status Muộn', () => {
    const input = dayInput({
      record: fullDay({ in1: '08:20' }),
      requests: [request('LATE_GRACE', 'Chờ duyệt', { shift: 'Sáng' })],
    });
    expect(describeDay(input).morning.cell).toBe('PENDING');
    expect(computeDay(input)).toMatchObject({ shift1Status: 'LATE', dailyCode: 'X' });
  });

  it.each([...SCENARIOS, ...LOGWORK_SCENARIOS])('R33 vi phạm nằm đúng một chỗ: %s', (_name, input) => {
    const r = describeDay(input);
    for (const s of [r.morning, r.afternoon]) expect(s.violations).not.toContain('NO_LOGWORK');
    for (const v of ['LATE_NOT_GRACED', 'EARLY_LEAVE'] as const) {
      expect(r.dayViolations).not.toContain(v);
    }
  });

  it('R33 Out 19:30 không sinh trường OT nào', () => {
    const detail = describeDay(dayInput({ record: fullDay({ out2: '19:30' }) }));
    expect(Object.keys(detail).sort()).toEqual(['afternoon', 'dayViolations', 'morning']);
  });

  it.each(SCENARIOS)('R33 khớp computeDay: %s', (_name, input) => {
    const detail = describeDay(input);
    const result = computeDay(input);
    expect(detail.morning.lateMinutes + detail.afternoon.lateMinutes).toBe(result.lateMinutes);
    expect(detail.morning.earlyMinutes + detail.afternoon.earlyMinutes).toBe(result.earlyMinutes);
  });
});
