import { describe, expect, test } from 'vitest';
import { attendanceRules } from '../domain/index.js';
import { buildMonthRows } from '../export/month-rows.js';
import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import { recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { calendarWithin } from '../shared/calendar.js';
import { datasetCalendar } from './dataset-loader.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import type { ReportDataset } from '../shared/ports/reports.js';
import { addDays, isoWeekOf, localDateOf, parseLocalDate as d, type LocalDate } from '../shared/time.js';
import { ceoDailyData } from './daily/ceo.js';
import { adminDailyData, renderAdminDaily } from './daily/admin.js';
import { buildFacts } from './facts.js';
import type { ReportInput } from './input.js';
import { LABELS } from './labels.js';
import { attendanceRate } from './metrics/rates.js';
import { violationsOf } from './metrics/violations.js';
import { ctxAt, GO_LIVE, makeDataset, makeRecord, makeRequest, punch } from './testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { MATRIX_CTX, MATRIX_DATE, matrixDataset, matrixRules } from './testing/matrix.js';
import { adminWeeklyData } from './weekly/admin.js';

/**
 * Kiểm báo cáo và Excel bằng `attendanceRules` thật (`src/domain/`), thay cho `scriptedRules`:
 * các giả định 2 và 3 của plan, và việc Excel khớp `dailyCode` của `computeDay`.
 */
describe('attendanceRules thật', () => {
  const rules = attendanceRules;

  /** Bản ghi đủ 4 mốc đúng giờ; `over` ghi đè mốc hoặc trường khác. */
  function fullDay(personnelId: string, date: string, over: Partial<AttendanceRecord> = {}): AttendanceRecord {
    return makeRecord(personnelId, date, {
      inMorning: punch(date, '08:00'),
      outMorning: punch(date, '12:00'),
      inAfternoon: punch(date, '13:30'),
      outAfternoon: punch(date, '17:30'),
      ...over,
    });
  }

  function facts(dataset: ReportDataset, dates: string[], now: string) {
    return buildFacts({ dataset, dates: dates.map(d), ctx: ctxAt(now), rules, shifts: SHIFTS });
  }

  test('domain thật: ngày trước GoLiveDate và ngoài StartDate–EndDate có cell —', () => {
    const joiner = makeEmployee({ personnelId: 'TNM801', unit: unitOf('Mountain'), startDate: d('2026-12-09') });
    const leaver = makeEmployee({ personnelId: 'TNM802', unit: unitOf('Mountain'), active: false, endDate: d('2026-12-10') });
    const regular = makeEmployee({ personnelId: 'TNM803', unit: unitOf('Mountain') });
    const dataset = makeDataset({ employees: [joiner, leaver, regular] });
    const now = '2026-12-11T13:00:00Z';

    const beforeGoLive = facts(dataset, ['2026-12-04'], now);
    expect(beforeGoLive).toHaveLength(3);
    expect(beforeGoLive.flatMap((f) => f.shifts.map((s) => s.cell))).toEqual(Array(6).fill('—'));
    const rate = attendanceRate(beforeGoLive);
    expect([rate.numerator, rate.denominator, rate.openShifts]).toEqual([0, 0, 0]);

    const cellsOf = (personnelId: string, date: string) =>
      facts(dataset, [date], now)
        .find((f) => f.personnelId === personnelId)!
        .shifts.map((s) => s.cell);
    expect(cellsOf('TNM801', '2026-12-08')).toEqual(['—', '—']); // trước StartDate
    expect(cellsOf('TNM802', '2026-12-11')).toEqual(['—', '—']); // sau EndDate
    expect(cellsOf('TNM802', '2026-12-10')).not.toContain('—'); // EndDate lấy cả hai đầu
    expect(cellsOf('TNM803', '2026-12-07')).not.toContain('—'); // đúng GoLiveDate
  });

  test('domain thật: mỗi vi phạm xuất hiện đúng một lần giữa shift.violations và dayViolations', () => {
    const ids = ['TNM811', 'TNM812', 'TNM813', 'TNM814', 'TNM815'] as const;
    const [late, early, waiting, absent, noLogwork] = ids;
    const dataset = makeDataset({
      employees: ids.map((personnelId) => makeEmployee({ personnelId, unit: unitOf('Mountain') })),
      records: ids.flatMap((id) => [
        fullDay(id, '2026-12-07'),
        fullDay(id, '2026-12-10'),
      ]).map((r) => {
        const id = r.personnelId;
        if (r.workDate === d('2026-12-07')) {
          if (id === late) return { ...r, inMorning: punch('2026-12-07', '08:20') };
          if (id === early) return { ...r, outAfternoon: punch('2026-12-07', '17:00') };
          if (id === absent) return { ...r, inMorning: null, outMorning: null };
          if (id === noLogwork) return { ...r, logworkStatus: 'MISSING' as const };
        }
        if (r.workDate === d('2026-12-10') && id === waiting) return { ...r, inMorning: null, outMorning: null };
        return r;
      }),
      requests: [
        makeRequest({ personnelId: noLogwork, workDate: d('2026-12-07'), type: 'NO_LOGWORK', shift: null, status: 'REJECTED' }),
      ],
    });
    // Thứ 5 20:00 giờ VN: ca sáng thứ 2 và thứ 5 thiếu mốc đều đã đóng nên là Ro, không phải vi phạm (ADR 0001).
    // Thiếu logwork chỉ là vi phạm khi đơn NO_LOGWORK bị từ chối.
    const all = facts(dataset, ['2026-12-07', '2026-12-10'], '2026-12-10T13:00:00Z');

    const items = violationsOf(all);
    const key = (i: (typeof items)[number]) => `${i.personnelId}|${i.date}|${i.shift ?? '-'}|${i.kind}`;
    expect(items.map(key).sort()).toEqual(
      [
        `${late}|2026-12-07|MORNING|LATE_NOT_GRACED`,
        `${early}|2026-12-07|AFTERNOON|EARLY_LEAVE`,
        `${noLogwork}|2026-12-07|-|NO_LOGWORK`,
      ].sort(),
    );
    expect(new Set(items.map(key)).size).toBe(items.length);

    const shiftOf = (personnelId: string, date: string) =>
      all.find((f) => f.personnelId === personnelId && f.date === d(date))!.shifts[0];
    expect(shiftOf(waiting, '2026-12-10')).toMatchObject({ status: 'Ro', cell: 'Ro', violations: [] });
    expect(shiftOf(absent, '2026-12-07')).toMatchObject({ status: 'Ro', cell: 'Ro', violations: [] });
  });

  test('domain thật: người vi phạm lặp lại chỉ đếm vi phạm mới; hai ca thiếu Out không tính, Reject ngày thiếu logwork thì tính', () => {
    const missingOut = makeEmployee({ personnelId: 'TNM831', unit: unitOf('Mountain') });
    const lateAndLogwork = makeEmployee({ personnelId: 'TNM832', unit: unitOf('Mountain') });
    const dataset = makeDataset({
      employees: [missingOut, lateAndLogwork],
      records: [
        fullDay(missingOut.personnelId, '2026-12-07', { outMorning: null }),
        fullDay(missingOut.personnelId, '2026-12-08', { outAfternoon: null }),
        fullDay(missingOut.personnelId, '2026-12-09'),
        fullDay(lateAndLogwork.personnelId, '2026-12-07', { inMorning: punch('2026-12-07', '08:20') }),
        fullDay(lateAndLogwork.personnelId, '2026-12-08', { logworkStatus: 'MISSING' }),
        fullDay(lateAndLogwork.personnelId, '2026-12-09'),
      ],
      requests: [
        makeRequest({
          personnelId: lateAndLogwork.personnelId,
          workDate: d('2026-12-08'),
          type: 'NO_LOGWORK',
          shift: null,
          status: 'REJECTED',
        }),
      ],
    });
    // Thứ 6 18:00: ca thiếu Out của thứ 2, thứ 3 đã đóng nên là Ro.
    const data = adminWeeklyData({
      audience: { role: 'Admin' },
      dataset,
      ctx: ctxAt('2026-12-11T11:00:00Z'),
      rules,
      shifts: SHIFTS,
      week: isoWeekOf(d('2026-12-11')),
    });
    expect(data.repeatViolators.map((v) => [v.personnelId, v.count])).toEqual([[lateAndLogwork.personnelId, 2]]);
  });

  test('domain thật: Missing Data bỏ ca Ro của ca vắng (cả ca chiều khi quyết "Full day"), giữ ca Ro thiếu Out', () => {
    const absent = makeEmployee({ personnelId: 'TNM851', unit: unitOf('Mountain') });
    const pending = makeEmployee({ personnelId: 'TNM852', unit: unitOf('Mountain') });
    const missingOut = makeEmployee({ personnelId: 'TNM853', unit: unitOf('Mountain') });
    const day = '2026-12-08';
    const dataset = makeDataset({
      employees: [absent, pending, missingOut],
      records: [
        fullDay(pending.personnelId, day, { inMorning: null, outMorning: null }),
        fullDay(missingOut.personnelId, day, { outAfternoon: null }),
      ],
      requests: [
        makeRequest({
          personnelId: absent.personnelId,
          workDate: d(day),
          type: 'ABSENT_SHIFT',
          shift: 'MORNING',
          status: 'ACCEPTED',
          absence: { code: 'Ro', fullDay: true, ruleBreach: false },
        }),
        makeRequest({ personnelId: pending.personnelId, workDate: d(day), type: 'ABSENT_SHIFT', shift: 'MORNING', status: 'PENDING' }),
      ],
    });
    // 24:00: mọi ca đã đóng.
    const data = adminDailyData(
      { audience: { role: 'Admin' }, dataset, ctx: ctxAt('2026-12-08T17:00:00Z'), rules, shifts: SHIFTS },
      d(day),
    );
    expect(data.missing.map((m) => [m.person.personnelId, m.missingPunches])).toEqual([
      [missingOut.personnelId, [LABELS.common.punch('Out', LABELS.common.afternoon)]],
    ]);
  });

  test('domain thật: ca Muộn có LATE_GRACE chờ có cell Chờ nhưng status Muộn', () => {
    const em = makeEmployee({ personnelId: 'TNM821', unit: unitOf('Mountain') });
    const dataset = makeDataset({
      employees: [em],
      records: [fullDay(em.personnelId, '2026-12-08', { inAfternoon: punch('2026-12-08', '13:50'), outAfternoon: punch('2026-12-08', '17:40') })],
      requests: [
        makeRequest({
          personnelId: em.personnelId,
          type: 'LATE_GRACE',
          shift: 'AFTERNOON',
          workDate: d('2026-12-08'),
          status: 'OPEN',
          approver: 'TNM900',
        }),
      ],
    });
    const [fact] = facts(dataset, ['2026-12-08'], '2026-12-08T11:00:00Z');
    expect(fact!.shifts[0]).toMatchObject({ status: 'ON_TIME', cell: 'X' });
    expect(fact!.shifts[1]).toMatchObject({ status: 'LATE', cell: 'PENDING', lateMinutes: 20 });
    // Vẫn là ca đã làm: vào tử số Attendance Rate (giả định 2).
    const rate = attendanceRate([fact!]);
    expect([rate.numerator, rate.denominator]).toEqual([2, 2]);

    const rows = buildMonthRows({
      dataset,
      month: { year: 2026, month: 12 },
      now: new Date('2026-12-08T11:00:00Z'),
      rules,
      shifts: SHIFTS,
      goLiveDate: GO_LIVE,
    });
    expect(rows.pendingShifts).toEqual([{ person: em.fullName, date: d('2026-12-08'), shift: 'AFTERNOON' }]);
    expect(rows.detail[0]!.cells['08-C']?.code).toBe('Pending');
  });

  /** Đếm số ca theo mã từ `dailyCode`: `X`, `0.5X+0.5P`, `0.5Ro`. */
  function shiftsByCode(code: string | null): Record<string, number> {
    if (code === null) return {};
    const compound = /^0\.5(.+)\+0\.5(.+)$/.exec(code);
    if (compound) return { [compound[1]!]: 1, [compound[2]!]: 1 };
    const single = /^0\.5(.+)$/.exec(code);
    if (single) return { [single[1]!]: 1 };
    return { [code]: 2 };
  }

  test('domain thật: tổng mã theo ca bằng dailyCode của computeDay', () => {
    const [an, binh, chi, em] = ['TNM831', 'TNM832', 'TNM833', 'TNM834'].map((personnelId) =>
      makeEmployee({ personnelId, unit: unitOf('Mountain') }),
    );
    const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
    const leave = (personnelId: string, date: string, type: 'P' | 'Ô' | 'KL', half: 'FULL_DAY' | 'MORNING' | 'AFTERNOON') => ({
      id: `L-${personnelId}-${date}`,
      personnelId,
      date: d(date),
      type,
      half,
    });
    const people = [an!, binh!, chi!, em!];
    const records = people.flatMap((e) =>
      week.map((date) => {
        const id = e.personnelId;
        if (id === binh!.personnelId && date === '2026-12-08') return fullDay(id, date, { inMorning: null, outMorning: null });
        if (id === binh!.personnelId && date === '2026-12-09') return makeRecord(id, date);
        if (id === binh!.personnelId && date === '2026-12-10') return fullDay(id, date, { inAfternoon: null, outAfternoon: null });
        if (id === chi!.personnelId && (date === '2026-12-07' || date === '2026-12-10')) {
          return fullDay(id, date, { inMorning: null, outMorning: null });
        }
        if (id === em!.personnelId && date === '2026-12-07') return fullDay(id, date, { inMorning: punch(date, '08:20') });
        return fullDay(id, date);
      }),
    );
    const dataset = makeDataset({
      employees: people,
      records,
      leaves: [
        leave(binh!.personnelId, '2026-12-08', 'P', 'MORNING'),
        leave(binh!.personnelId, '2026-12-09', 'Ô', 'FULL_DAY'),
        leave(binh!.personnelId, '2026-12-10', 'KL', 'AFTERNOON'),
      ],
      holidays: [{ id: 'H1', date: d('2026-12-11'), name: 'Nghỉ lễ thử' }],
    });
    // Thứ 6 20:00 giờ VN: ca sáng thiếu mốc thứ 2 và thứ 5 của Chi đều là Ro.
    const now = new Date('2026-12-11T13:00:00Z');
    const rows = buildMonthRows({
      dataset,
      month: { year: 2026, month: 12 },
      now,
      rules,
      shifts: SHIFTS,
      goLiveDate: GO_LIVE,
    });

    const today = localDateOf(now);
    const dayInput = (e: Employee, date: LocalDate): DayInput => ({
      now,
      workDate: date,
      goLiveDate: GO_LIVE,
      employee: e,
      record: dataset.records.find((r) => r.personnelId === e.personnelId && r.workDate === date) ?? null,
      leaves: dataset.leaves.filter((l) => l.personnelId === e.personnelId && l.date === date),
      calendar: calendarWithin(datasetCalendar(dataset), date, addDays(date, 31)),
      requests: dataset.requests.filter((r) => r.personnelId === e.personnelId && r.workDate === date),
      shifts: SHIFTS,
    });

    for (const e of people) {
      const expected: Record<string, number> = {};
      for (const date of week.map(d).filter((x) => x <= today)) {
        for (const [code, n] of Object.entries(shiftsByCode(rules.computeDay(dayInput(e, date)).dailyCode))) {
          expected[code] = (expected[code] ?? 0) + n;
        }
      }
      const s = rows.summary.find((r) => r.personnelId === e.personnelId)!;
      const half = (code: string) => (expected[code] ?? 0) * 0.5;
      expect({ x: s.x, p: s.p, sick: s.sick, kl: s.kl, l: s.l, ro: s.ro }).toEqual({
        x: half('X'),
        p: half('P'),
        sick: half('Ô'),
        kl: half('KL'),
        l: half('L'),
        ro: half('Ro'),
      });
    }
    // Vài giá trị cụ thể để chắc rằng so sánh không rỗng.
    const pick = (e: Employee | undefined) => rows.summary.find((r) => r.personnelId === e!.personnelId)!;
    expect([pick(an).x, pick(an).l]).toEqual([4, 1]);
    expect([pick(binh).x, pick(binh).p, pick(binh).sick, pick(binh).kl]).toEqual([2, 0.5, 1, 0.5]);
    // Chi: thứ 2 sáng và thứ 5 sáng Ro.
    expect([pick(chi).x, pick(chi).ro]).toEqual([3, 1]);
    expect(rows.pendingShifts).toEqual([]);
  });

  test('domain thật: Σ shortfallMinutes trong tháng đưa vào monthlyDeduction cho đúng bậc 59, 60, 179, 180', () => {
    // Về sớm ca chiều N phút = N phút thiếu hụt của ngày đó (Out 17:30 − N).
    const earlyOn = (personnelId: string, date: string, minutes: number) =>
      fullDay(personnelId, date, {
        outAfternoon: new Date(punch(date, '17:30').getTime() - minutes * 60_000),
      });
    const cases: { total: number; days: number[]; deduction: number }[] = [
      { total: 59, days: [59], deduction: 0 },
      { total: 60, days: [60], deduction: 0.25 },
      { total: 179, days: [60, 60, 59], deduction: 0.25 },
      { total: 180, days: [60, 60, 60], deduction: 0.5 },
    ];
    const employees = cases.map((_, i) => makeEmployee({ personnelId: `TNM84${i}`, unit: unitOf('Mountain') }));
    const dates = ['2026-12-08', '2026-12-09', '2026-12-10'];
    const dataset = makeDataset({
      employees,
      records: cases.flatMap((c, i) =>
        c.days.map((minutes, k) => earlyOn(employees[i]!.personnelId, dates[k]!, minutes)),
      ),
    });
    const rows = buildMonthRows({
      dataset,
      month: { year: 2026, month: 12 },
      now: new Date('2027-01-04T03:30:00Z'),
      rules,
      shifts: SHIFTS,
      goLiveDate: GO_LIVE,
    });
    cases.forEach((c, i) => {
      const s = rows.summary.find((r) => r.personnelId === employees[i]!.personnelId)!;
      expect(s.shortfallMinutes).toBe(c.total);
      expect(s.deduction).toBe(c.deduction);
      expect(s.deduction).toBe(rules.monthlyDeduction(c.total));
    });
  });

  test('domain thật: ma trận của test báo cáo ngày khớp ca và ô với attendanceRules thật', () => {
    const run = (r: typeof rules) =>
      buildFacts({ dataset: matrixDataset(), dates: [MATRIX_DATE], ctx: MATRIX_CTX, rules: r, shifts: SHIFTS }).map(
        (f) => [f.personnelId, ...f.shifts.map((s) => `${s.status}/${s.cell}`)],
      );
    expect(run(matrixRules())).toEqual(run(rules));
  });

  describe('báo cáo ngày 18:00 chạy trên domain thật', () => {
    const day = '2026-12-08';
    const mk = (personnelId: string, over: Partial<Employee> = {}) => makeEmployee({ personnelId, unit: unitOf('Mountain'), ...over });
    const [nam, bich, khanh, yen, thao, minh, head, admin] = [
      mk('TNM851'),
      mk('TNM852'),
      mk('TNM853'),
      mk('TNM854'),
      mk('TNM855'),
      mk('TNM856', { attendanceRequired: false }),
      mk('TNM857', { role: 'Head' }),
      mk('TNM858', { role: 'Admin', unit: null }),
    ] as [Employee, Employee, Employee, Employee, Employee, Employee, Employee, Employee];

    const log = (over: Partial<AdjustmentLog>): AdjustmentLog => ({
      id: 'LOG',
      at: new Date('2026-12-08T04:00:00Z'),
      actor: admin.personnelId,
      subject: khanh.personnelId,
      source: 'ADMIN_PROXY',
      recordId: recordIdOf(d(day), khanh.personnelId),
      field: 'InMorning',
      oldValue: null,
      newValue: '08:00',
      reason: 'Họp khách hàng',
      ...over,
    });

    const dataset = makeDataset({
      employees: [nam, bich, khanh, yen, thao, minh, head, admin],
      records: [
        fullDay(nam.personnelId, day),
        // Muộn 20 phút ca sáng, không xin ân hạn.
        fullDay(bich.personnelId, day, { inMorning: punch(day, '08:20') }),
        // Ca chiều đang mở: In 13:31, chưa Out.
        fullDay(khanh.personnelId, day, { outAfternoon: null, inAfternoon: punch(day, '13:31') }),
        // Ca sáng thiếu cả In và Out: Ro.
        fullDay(yen.personnelId, day, { inMorning: null, outMorning: null }),
        // Nghỉ P ca sáng, ca chiều đủ.
        fullDay(thao.personnelId, day, { inMorning: null, outMorning: null }),
        fullDay(head.personnelId, day),
        fullDay(admin.personnelId, day),
      ],
      leaves: [{ id: 'LV-1', personnelId: thao.personnelId, date: d(day), type: 'P', half: 'MORNING' }],
      requests: [
        // Không có người duyệt: Admin xử lý.
        makeRequest({ personnelId: nam.personnelId, type: 'NO_LOGWORK', shift: null, approver: null }),
        makeRequest({ personnelId: bich.personnelId, type: 'NO_LOGWORK', shift: null, approver: head.personnelId }),
      ],
      logs: [
        log({ id: 'a' }),
        log({ id: 'b', recordId: recordIdOf(d(day), yen.personnelId), subject: yen.personnelId }),
      ],
    });

    const input = (role: 'Admin' | 'CEO', now: string): ReportInput => ({
      audience: { role },
      dataset,
      ctx: ctxAt(now),
      rules,
      shifts: SHIFTS,
    });
    const names = (people: { fullName: string }[]) => people.map((p) => p.fullName);

    test('Admin 18:00: chưa check-out tách khỏi thiếu dữ liệu, các chỉ số đúng', () => {
      const data = adminDailyData(input('Admin', '2026-12-08T11:00:00Z'), d(day));
      expect(data.activeCount).toBe(7); // bỏ người có AttendanceRequired = Không
      expect(names(data.checkOut.notYet)).toEqual([khanh.fullName]);
      expect(data.missing.map((m) => [m.person.fullName, m.missingPunches])).toEqual([
        [
          yen.fullName,
          [LABELS.common.punch('In', LABELS.common.morning), LABELS.common.punch('Out', LABELS.common.morning)],
        ],
      ]);
      expect(names(data.missing.map((m) => m.person))).not.toContain(khanh.fullName);
      expect(data.checkIn.done).toBe(7);
      expect(data.checkOut.done).toBe(6); // mọi người trừ Khánh (ca chiều đang mở)
      expect(data.openShifts).toBe(1);
      expect([data.onTime.numerator, data.onTime.denominator]).toEqual([11, 12]);
      expect(data.late).toMatchObject([{ fullName: bich.fullName, shift: 'MORNING', lateMinutes: 20 }]);
      expect(data.leaves.map((l) => [l.person.fullName, l.type, l.half])).toEqual([[thao.fullName, 'P', 'MORNING']]);
      expect(data.exceptions).toMatchObject({ proxyCases: 2 });
      // Ngày thiếu logwork chưa quyết nằm ở mục riêng, không ở đơn chờ.
      expect(data.pending).toEqual([]);
      expect(data.missingLogwork.map((p) => p.requesterName)).toEqual([bich.fullName, nam.fullName].sort());
      expect(data.actionItems).toContain(
        LABELS.adminDaily.actionMissing(yen.fullName, data.missing[0]!.missingPunches),
      );
    });

    test('Admin 18:00: cơ cấu ca, tỷ lệ 5 ngày làm việc và vạch so sánh với domain thật', () => {
      const data = adminDailyData(input('Admin', '2026-12-08T11:00:00Z'), d(day));
      // 14 ca: Bích Muộn, Thảo nghỉ P, Yến Ro, Khánh ca chiều đang mở, còn lại đúng giờ.
      expect(data.shiftMix).toEqual({ onTime: 10, late: 1, leave: 1, holiday: 0, missing: 1, open: 1 });
      const section = renderAdminDaily(data).sections.find((s) => s.heading === LABELS.adminDaily.headings.shiftStatus);
      if (section?.kind !== 'breakdown') throw new Error('Thiếu mục Shift Status');
      expect(section.rows).toEqual([{ label: '08/12/2026', values: [10, 1, 1, 1], open: 1 }]);

      const rates = renderAdminDaily(data).sections.find((s) => s.heading === LABELS.adminDaily.headings.rates);
      if (rates?.kind !== 'metrics') throw new Error('Thiếu mục Rates');
      const attendance = rates.items.find((i) => i.label === LABELS.adminDaily.metric.attendance)!.figure!;
      // Trước GoLiveDate (07/12) chưa có tỷ lệ; 07/12 không ai chấm công nên mọi ca đã đóng là Ro (0%, vẫn là dữ liệu để so sánh).
      expect(attendance.trend?.map((t) => t.value)).toEqual([null, null, null, 0, 11 / 12]);
      expect(attendance.compare).toEqual({ label: LABELS.charts.prevDay, value: 0, display: '0.0%' });
      const onTime = rates.items.find((i) => i.label === LABELS.adminDaily.metric.onTime)!.figure!;
      expect(onTime.compare).toBeUndefined();
    });

    test('Admin 24:00: ca chiều đã đóng nên Khánh chuyển từ chưa check-out sang thiếu dữ liệu', () => {
      const data = adminDailyData(input('Admin', '2026-12-08T17:00:00Z'), d(day));
      expect(data.checkOut.notYet).toEqual([]);
      expect(data.openShifts).toBe(0);
      const missing = data.missing.find((m) => m.person.personnelId === khanh.personnelId);
      expect(missing?.missingPunches).toEqual([LABELS.common.punch('Out', LABELS.common.afternoon)]);
    });

    test('CEO 18:00: Attendance, On-time, Absence và ngoại lệ', () => {
      const data = ceoDailyData(input('CEO', '2026-12-08T11:00:00Z'), d(day));
      // 14 ca − 1 ca nghỉ P − 1 ca đang mở = 12 ca phải làm; đã hoàn thành 11 (Yến ca sáng Ro).
      expect([data.attendance.numerator, data.attendance.denominator, data.attendance.openShifts]).toEqual([11, 12, 1]);
      expect([data.onTime.numerator, data.onTime.denominator]).toEqual([11, 12]);
      expect(data.absence).toEqual({ shifts: 2, people: 2 }); // Thảo nghỉ P, Yến Ro
      expect(data.exceptions).toBe(1); // Bích muộn không ân hạn; ca Ro của Yến không phải vi phạm
    });
  });
});
