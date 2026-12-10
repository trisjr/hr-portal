// Khối "Right now" của Overview (#204): số của hôm nay, cùng hàm với báo cáo ngày.
import type { OverviewDto, ReportDto, ReportSectionDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { FIXTURE_EMPLOYEES } from '../bot/testing/fixtures.js';
import { emptyRecord } from '../bot/punches.js';
import { unitOf } from '../reports/testing/fixtures.js';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { ADMIN, DAY, HEAD, overviewSetup, type OverviewSetup } from './testing.js';

type Working = Extract<OverviewDto['rightNow'], { kind: 'working' }>;

const working = (o: OverviewDto): Working => {
  if (o.rightNow.kind !== 'working') throw new Error(`không phải ngày làm việc: ${JSON.stringify(o.rightNow)}`);
  return o.rightNow;
};

describe('Right now: ô chưa vào ca đổi nghĩa theo giờ', () => {
  test('trước khi khung In sáng mở (07:30): chưa có danh sách, kèm giờ mở', async () => {
    const s = overviewSetup('07:30');
    const r = working(await s.overview());
    expect(r.notYetIn).toEqual({ phase: 'beforeWindow', opensAt: vn('2026-12-07', '07:45').toISOString() });
    expect(r).toMatchObject({ mustPunch: 8, checkedIn: 0, openShifts: 16, missingEntries: 0 });
    expect(r.absence).toEqual({ P: 0, Ô: 0, KL: 0, Ro: 0 });
  });
});

/** Những người này tự bấm In ca `shift` lúc `t`. */
async function punchIn(s: OverviewSetup, t: string, shift: 'MORNING' | 'AFTERNOON', ids: string[]) {
  for (const id of ids) await s.punchAt(t, id, 'CHECK_IN', shift);
}

const ALL = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];
const except = (...ids: string[]) => ALL.filter((id) => !ids.includes(id));

describe('Right now: Chưa check-in rồi ca vắng', () => {
  test('khung In sáng đã mở, trước 08:30: Chưa check-in là người chưa có mốc In', async () => {
    const s = overviewSetup('07:45');
    await punchIn(s, '07:50', 'MORNING', ['TNM001', 'TNM010']);
    const r = working(await s.overview());
    expect(r).toMatchObject({ mustPunch: 8, checkedIn: 2 });
    expect(r.notYetIn).toMatchObject({ phase: 'notCheckedIn', until: vn(DAY, '08:30').toISOString(), total: 6 });
    expect(r.notYetIn.phase === 'notCheckedIn' && r.notYetIn.people.map((p) => p.personnelId).sort()).toEqual(except('TNM001', 'TNM010'));
    // Trước 08:30 chỉ ca sáng có khung In mở: cùng danh sách với mục "Not Checked In" của báo cáo ngày.
    const report = await s.report();
    expect(report.sections.find((x) => x.heading === 'Not Checked In')).toMatchObject({ items: { length: 6 } });
  });

  test('từ 08:30: ô là ca vắng chờ quyết, kể cả Pending; quyết P, KL rời danh sách sang nghỉ, quyết Ro sang Ro', async () => {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM001', 'TNM002', 'TNM003', 'TNM021'));
    await s.at('08:30');
    let r = working(await s.overview());
    expect(r.notYetIn).toEqual({
      phase: 'absent',
      total: 4,
      people: [
        { personnelId: 'TNM021', fullName: 'Bùi Admin 2', shift: 'MORNING' },
        { personnelId: 'TNM003', fullName: 'Lê Văn C', shift: 'MORNING' },
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', shift: 'MORNING' },
        { personnelId: 'TNM002', fullName: 'Trần Thị B', shift: 'MORNING' },
      ],
    });
    expect(r.absence).toEqual({ P: 0, Ô: 0, KL: 0, Ro: 0 });

    s.h.clock.set(vn(DAY, '09:00'));
    await s.decideAbsence('TNM021', 'MORNING', 'pending');
    await s.decideAbsence('TNM001', 'MORNING', 'P');
    await s.decideAbsence('TNM002', 'MORNING', 'KL');
    await s.decideAbsence('TNM003', 'MORNING', 'Ro');
    r = working(await s.overview());
    expect(r.notYetIn).toEqual({ phase: 'absent', total: 1, people: [{ personnelId: 'TNM021', fullName: 'Bùi Admin 2', shift: 'MORNING' }] });
    expect(r.absence).toEqual({ P: 1, Ô: 0, KL: 1, Ro: 1 });
    // Nghỉ cả ca sáng mà ca chiều vẫn phải làm: vẫn là người phải chấm công.
    expect(r.mustPunch).toBe(8);
  });

  test('bấm In sau thẻ ca vắng: rời danh sách và thành đã check-in', async () => {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM003'));
    await s.at('08:30');
    expect(working(await s.overview()).notYetIn).toMatchObject({ phase: 'absent', total: 1 });
    await s.punchAt('08:45', 'TNM003', 'CHECK_IN', 'MORNING');
    const r = working(await s.overview());
    expect(r.notYetIn).toEqual({ phase: 'absent', total: 0, people: [] });
    expect(r.checkedIn).toBe(8);
  });

  test('ca chiều: Chưa check-in từ khi khung In chiều mở tới 14:00 (kể cả người đã làm ca sáng), rồi ca vắng của cả hai ca', async () => {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM003'));
    await s.at('08:30');
    // Giữa hai ca: vẫn là ca vắng sáng chờ quyết.
    s.h.clock.set(vn(DAY, '13:00'));
    expect(working(await s.overview()).notYetIn).toMatchObject({ phase: 'absent', total: 1 });

    await punchIn(s, '13:16', 'AFTERNOON', ['TNM001']);
    s.h.clock.set(vn(DAY, '13:20'));
    let r = working(await s.overview());
    // Theo GLOSSARY: chưa có In ca chiều là Chưa check-in, dù đã làm ca sáng (TNM010...); TNM001 đã In chiều.
    expect(r.notYetIn).toMatchObject({ phase: 'notCheckedIn', until: vn(DAY, '14:00').toISOString(), total: 7 });
    expect(r.notYetIn.phase === 'notCheckedIn' && r.notYetIn.people.map((p) => p.personnelId).sort()).toEqual(except('TNM001'));
    // "Checked in x/y" vẫn đếm như báo cáo: có In ở bất kỳ ca nào.
    expect(r).toMatchObject({ mustPunch: 8, checkedIn: 7 });
    // Báo cáo ngày chỉ liệt kê người chưa có In cả ngày: chênh lệch này đã được chấp nhận.
    expect((await s.report()).sections.find((x) => x.heading === 'Not Checked In')).toMatchObject({ items: { length: 1 } });

    await punchIn(s, '13:35', 'AFTERNOON', ['TNM010']);
    await s.at('14:00');
    r = working(await s.overview());
    expect(r.notYetIn.phase).toBe('absent');
    expect(r.notYetIn.phase === 'absent' && r.notYetIn.total).toBe(7);
    expect(r.notYetIn.phase === 'absent' && r.notYetIn.people.map((p) => `${p.personnelId} ${p.shift}`)).toEqual([
      'TNM003 MORNING',
      'TNM021 AFTERNOON',
      'TNM012 AFTERNOON',
      'TNM020 AFTERNOON',
      'TNM003 AFTERNOON',
      'TNM002 AFTERNOON',
      'TNM011 AFTERNOON',
    ]);
  });

  test('danh sách quá 8 người cắt còn 8 kèm tổng; ai cũng đã vào thì danh sách rỗng', async () => {
    const extra = ['TNM004', 'TNM005', 'TNM006', 'TNM007'].map((personnelId, i) => ({
      ...FIXTURE_EMPLOYEES[0]!,
      personnelId,
      fullName: `Thêm ${i + 1}`,
      email: `${personnelId.toLowerCase()}@tenomad.test`,
    }));
    const s = overviewSetup('08:00', { employees: [...FIXTURE_EMPLOYEES, ...extra] });
    let r = working(await s.overview());
    expect(r.notYetIn).toMatchObject({ phase: 'notCheckedIn', total: 12 });
    expect(r.notYetIn.phase === 'notCheckedIn' && r.notYetIn.people).toHaveLength(8);

    await punchIn(s, '08:05', 'MORNING', [...ALL, ...extra.map((e) => e.personnelId)]);
    r = working(await s.overview());
    expect(r.notYetIn).toMatchObject({ phase: 'notCheckedIn', total: 0, people: [] });
  });
});

describe('Right now: ca vắng sáng chờ quyết trong khung Chưa check-in chiều', () => {
  /** Sáng vắng: TNM001, TNM002, TNM003, TNM011, TNM021; quyết TNM021 Pending, TNM002 P, TNM003 KL, TNM011 Ro. */
  async function morningAbsences() {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM001', 'TNM002', 'TNM003', 'TNM011', 'TNM021'));
    await s.at('08:30');
    s.h.clock.set(vn(DAY, '09:00'));
    await s.decideAbsence('TNM021', 'MORNING', 'pending');
    await s.decideAbsence('TNM002', 'MORNING', 'P');
    await s.decideAbsence('TNM003', 'MORNING', 'KL');
    await s.decideAbsence('TNM011', 'MORNING', 'Ro');
    return s;
  }

  test('13:20: ô riêng liệt kê ca vắng sáng còn chờ quyết (kể cả Pending); ca đã quyết P, KL, Ro không có', async () => {
    const s = await morningAbsences();
    s.h.clock.set(vn(DAY, '13:20'));
    const r = working(await s.overview());
    expect(r.notYetIn.phase).toBe('notCheckedIn');
    expect(r.morningAbsences).toEqual({
      total: 2,
      people: [
        { personnelId: 'TNM021', fullName: 'Bùi Admin 2', shift: 'MORNING' },
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', shift: 'MORNING' },
      ],
    });
  });

  test('13:20: Head chỉ thấy ca vắng sáng của Unit mình', async () => {
    const s = await morningAbsences();
    s.h.clock.set(vn(DAY, '13:20'));
    const r = working(await s.overview(HEAD));
    expect(r.morningAbsences).toEqual({ total: 1, people: [{ personnelId: 'TNM001', fullName: 'Nguyễn Văn A', shift: 'MORNING' }] });
  });

  test('ngoài khung 13:15 tới 14:00 (13:14, 14:00): không có ô này', async () => {
    const s = await morningAbsences();
    s.h.clock.set(vn(DAY, '13:14'));
    expect(working(await s.overview())).not.toHaveProperty('morningAbsences');
    await s.at('14:00');
    expect(working(await s.overview())).not.toHaveProperty('morningAbsences');
  });
});

describe('Right now: Ca thiếu mốc tách khỏi Vắng không phép', () => {
  test('15:00: ca có In thiếu Out đã đóng là Ca thiếu mốc; ca vắng quyết Ro là Ro; ca vắng còn chờ không thuộc cả hai', async () => {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM002', 'TNM003'));
    await s.at('08:30');
    for (const id of except('TNM001', 'TNM002', 'TNM003')) await s.punchAt('12:00', id, 'CHECK_OUT', 'MORNING');
    await s.decideAbsence('TNM003', 'MORNING', 'Ro');
    await punchIn(s, '13:30', 'AFTERNOON', except('TNM002', 'TNM003'));
    await s.at('15:00');
    const r = working(await s.overview());
    expect(r.missingEntries).toBe(1);
    expect(r.absence).toEqual({ P: 0, Ô: 0, KL: 0, Ro: 1 });
    expect(r.notYetIn.phase === 'absent' && r.notYetIn.people.map((p) => `${p.personnelId} ${p.shift}`)).toEqual([
      'TNM002 MORNING',
      'TNM003 AFTERNOON',
      'TNM002 AFTERNOON',
    ]);
  });
});

describe('Right now: Ca thiếu mốc', () => {
  test('18:00, không ai bấm mốc nào: mọi ca đã có ca vắng phủ nên không có Ca thiếu mốc', async () => {
    const s = overviewSetup('07:55');
    await s.at('08:30');
    await s.at('14:00');
    await s.at('18:00');
    const r = working(await s.overview());
    expect(r.missingEntries).toBe(0);
    expect(r.notYetIn).toMatchObject({ phase: 'absent', total: 16 });
    expect((await s.report()).sections.find((x) => x.heading === 'Missing Data')).toMatchObject({ items: { length: 0 } });
  });

  test('23:59: In cả hai ca mà không Out ca nào là 2 Ca thiếu mốc, báo cáo một mục; người có ca vắng không thuộc đây', async () => {
    const s = overviewSetup('07:55');
    await punchIn(s, '08:00', 'MORNING', except('TNM003'));
    await s.at('08:30');
    for (const id of except('TNM001', 'TNM003')) await s.punchAt('12:00', id, 'CHECK_OUT', 'MORNING');
    await punchIn(s, '13:30', 'AFTERNOON', except('TNM003'));
    await s.at('14:00');
    for (const id of except('TNM001', 'TNM003')) await s.punchAt('17:30', id, 'CHECK_OUT', 'AFTERNOON');
    await s.at('23:59');
    const r = working(await s.overview());
    expect(r.missingEntries).toBe(2);
    expect(r.notYetIn).toMatchObject({ phase: 'absent', total: 2 });
    expect((await s.report()).sections.find((x) => x.heading === 'Missing Data')).toMatchObject({ items: { length: 1 } });
  });
});

describe('Right now: ngày không làm việc', () => {
  test('Ngày lễ: chỉ có lý do kèm tên ngày lễ', async () => {
    const s = overviewSetup('09:00');
    s.h.repos.holidays.seed([{ date: parseLocalDate(DAY), name: 'Nghỉ bù' }]);
    await s.h.cache.refresh();
    expect((await s.overview()).rightNow).toEqual({ kind: 'nonWorking', reason: 'holiday', holidayName: 'Nghỉ bù' });
  });

  test('cuối tuần: chỉ có lý do', async () => {
    const s = overviewSetup('09:00', { date: '2026-12-12' });
    expect((await s.overview()).rightNow).toEqual({ kind: 'nonWorking', reason: 'weekend', holidayName: null });
  });
});

describe('Right now: cùng số với báo cáo ngày hôm nay', () => {
  const TUE = '2026-12-08';

  /**
   * Thứ 3 lúc 15:00, ghi thẳng bản ghi (không chạy job, nên không có ca vắng). Thứ 2 TNM001 có In chiều mà không có Out.
   * TNM003 (hồ sơ Pixel) có bản ghi Thứ 3 mang Unit Ocean.
   */
  async function seededDay() {
    const s = overviewSetup('15:00', { date: TUE });
    const seed = (id: string, date: string, patch: Partial<AttendanceRecord>) => {
      const base = emptyRecord(s.h.people.find((p) => p.personnelId === id)!, parseLocalDate(date));
      return s.h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    };
    await seed('TNM001', DAY, { inMorning: vn(DAY, '08:00'), outMorning: vn(DAY, '12:00'), inAfternoon: vn(DAY, '13:30') });
    await seed('TNM001', TUE, { inMorning: vn(TUE, '08:10'), outMorning: vn(TUE, '12:00'), inAfternoon: vn(TUE, '13:30') });
    await seed('TNM002', TUE, { inMorning: vn(TUE, '08:00'), outMorning: vn(TUE, '12:00'), inAfternoon: vn(TUE, '13:50') });
    await seed('TNM003', TUE, { inMorning: vn(TUE, '08:20'), unit: unitOf('Ocean') });
    await seed('TNM010', TUE, { inMorning: vn(TUE, '08:40'), outMorning: vn(TUE, '12:00'), inAfternoon: vn(TUE, '13:30') });
    // TNM010 vào muộn 40 phút có đơn ân hạn đã duyệt.
    await s.h.repos.requests.create({
      type: 'LATE_GRACE',
      personnelId: 'TNM010',
      workDate: parseLocalDate(TUE),
      shift: 'MORNING',
      reason: 'Kẹt xe',
      note: null,
      status: 'Đã duyệt',
      approver: 'TNM020',
      decidedBy: 'TNM020',
      decidedAt: vn(TUE, '09:00'),
      submitDeadline: null,
    });
    s.h.repos.leaves.seed([
      { personnelId: 'TNM011', date: parseLocalDate(TUE), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM012', date: parseLocalDate(TUE), type: 'KL', half: 'MORNING' },
    ]);
    await s.h.cache.refresh();
    return s;
  }

  const sectionOf = <K extends ReportSectionDto['kind']>(r: ReportDto, kind: K, heading: string) => {
    const found = r.sections.find((x) => x.kind === kind && x.heading === heading);
    if (found === undefined) throw new Error(`báo cáo không có ${kind} "${heading}"`);
    return found as Extract<ReportSectionDto, { kind: K }>;
  };

  test('Admin: mọi số bằng số của báo cáo ngày Admin', async () => {
    const s = await seededDay();
    const r = working(await s.overview(ADMIN));
    expect(r).toMatchObject({
      mustPunch: 7,
      checkedIn: 4,
      notCheckedOut: 3,
      absence: { P: 1, Ô: 0, KL: 1, Ro: 0 },
      // TNM001 Out chiều Thứ 2; TNM003 Out sáng; TNM020, TNM021 cả ca sáng.
      missingEntries: 4,
      openShifts: 7,
    });
    // TNM001 vào 08:10 vẫn trong 15 phút đúng giờ; muộn: TNM002 chiều, TNM003, TNM010 (được ân hạn).
    expect(r.late).toEqual({ total: 3, graced: 1 });

    const report = await s.report(ADMIN);
    const checkedIn = sectionOf(report, 'metrics', 'Check-in / Check-out').items.find((i) => i.label === 'Checked in')!;
    expect(checkedIn.figure).toEqual({ value: r.checkedIn, max: r.mustPunch });
    expect(sectionOf(report, 'metrics', 'Total Active Personnel').items.find((i) => i.label === 'Open shifts')!.value).toBe(String(r.openShifts));
    expect(sectionOf(report, 'list', 'Not Checked Out').items).toHaveLength(r.notCheckedOut);
    const late = sectionOf(report, 'ranking', 'Late').rows;
    expect(late).toHaveLength(r.late.total);
    expect(late.filter((row) => row.tone === 'neutral')).toHaveLength(r.late.graced);
    expect(sectionOf(report, 'list', 'Leave').items).toHaveLength(r.absence.P + r.absence.Ô + r.absence.KL);
    // Mỗi mục "Missing Data" ở đây thiếu đúng một ca, nên số mục bằng số ca.
    expect(sectionOf(report, 'list', 'Missing Data').items).toHaveLength(r.missingEntries);
  });

  test('Head: chỉ Unit mình theo Unit trên bản ghi của ngày, số bằng báo cáo ngày Head', async () => {
    const s = await seededDay();
    const r = working(await s.overview(HEAD));
    // Ocean: TNM001, TNM010 và TNM003 (bản ghi Thứ 3 mang Ocean).
    expect(r).toMatchObject({
      mustPunch: 3,
      checkedIn: 3,
      notCheckedOut: 2,
      absence: { P: 0, Ô: 0, KL: 0, Ro: 0 },
      missingEntries: 2,
      openShifts: 3,
    });
    expect(r.late).toEqual({ total: 2, graced: 1 });

    const report = await s.report(HEAD);
    expect(sectionOf(report, 'list', 'Not Checked Out').items).toHaveLength(r.notCheckedOut);
    const late = sectionOf(report, 'ranking', 'Late').rows;
    expect(late).toHaveLength(r.late.total);
    expect(late.filter((row) => row.tone === 'neutral')).toHaveLength(r.late.graced);
  });
});
