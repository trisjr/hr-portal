import { expect, test } from 'vitest';
import type { AdjustmentLog } from '../../shared/model/adjustment-log.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import { parseLocalDate as d } from '../../shared/time.js';
import { formatDate } from '../format.js';
import type { ReportInput } from '../input.js';
import { LABELS } from '../labels.js';
import { ctxAt, makeRecord, makeRequest, PEOPLE, punch, world } from '../testing/fixtures.js';
import { SHIFTS } from '../../shared/testing/fixtures.js';
import { MATRIX_CTX, MATRIX_DATE, matrixDataset, matrixRules } from '../testing/matrix.js';
import { SHIFT, scriptedDay, scriptedRules } from '../testing/scripted-rules.js';
import { adminDailyData, renderAdminDaily } from './admin.js';

const L = LABELS.adminDaily;
const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

function matrixInput(over: Partial<ReportInput> = {}): ReportInput {
  return {
    audience: { role: 'Admin' },
    dataset: matrixDataset(),
    ctx: MATRIX_CTX,
    rules: matrixRules(),
    shifts: SHIFTS,
    ...over,
  };
}

const names = (people: { fullName: string }[]) => people.map((p) => p.fullName);

test('adminDaily: sections đúng thứ tự và đúng kind, bỏ hai list Check-in, Check-out cũ', () => {
  const H = L.headings;
  const doc = renderAdminDaily(adminDailyData(matrixInput(), MATRIX_DATE));
  expect(doc.title).toBe(L.title('08/12/2026'));
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([
    ['metrics', H.activeCount],
    ['metrics', H.checkInOut],
    ['metrics', H.rates],
    ['breakdown', H.shiftStatus],
    ['ranking', H.late],
    ['list', H.actions],
    ['list', H.pending],
    ['list', H.absentShifts],
    ['list', H.missingLogwork],
    ['list', H.notCheckedIn],
    ['list', H.notCheckedOut],
    ['list', H.leaves],
    ['list', H.missing],
    ['metrics', H.exceptions],
    ['list', H.dataErrors],
    ['list', H.notifications],
  ]);
  expect(Object.values(H)).toHaveLength(doc.sections.length);
});

const sectionOf = (data: ReturnType<typeof adminDailyData>, heading: string) => {
  const section = renderAdminDaily(data).sections.find((s) => s.heading === heading);
  if (!section) throw new Error(`Thiếu mục ${heading}`);
  return section;
};
const metricsOf = (section: ReturnType<typeof sectionOf>) => {
  if (section.kind !== 'metrics') throw new Error('Không phải metrics');
  return Object.fromEntries(section.items.map((i) => [i.label, i]));
};

test('adminDaily: Checked in / Checked out là meter done trên tổng, giá trị dạng x/y', () => {
  const items = metricsOf(sectionOf(adminDailyData(matrixInput(), MATRIX_DATE), L.headings.checkInOut));
  expect(items[L.metric.checkedIn]).toEqual({ label: L.metric.checkedIn, value: '5/5', figure: { value: 5, max: 5 } });
  // Khánh còn ca chiều đang mở: 3 người đã check-out trên 4 người đã có mặt.
  expect(items[L.metric.checkedOut]).toEqual({ label: L.metric.checkedOut, value: '3/4', figure: { value: 3, max: 4 } });
});

test('adminDaily: Rates có On-time và Attendance, figure là tỷ lệ 0..1 không tone, vạch so sánh là ngày làm việc trước', () => {
  const items = metricsOf(sectionOf(adminDailyData(matrixInput(), MATRIX_DATE), L.headings.rates));
  expect(Object.keys(items)).toEqual([L.metric.onTime, L.metric.attendance]);
  expect(items[L.metric.onTime]!.value).toBe(LABELS.common.rateDetail({ numerator: 6, denominator: 8 }, '75.0%'));
  expect(items[L.metric.attendance]!.value).toBe(
    LABELS.common.attendanceDetail('60.0%', { numerator: 6, denominator: 10 }, 1),
  );
  expect(items[L.metric.attendance]!.value).toBe('60.0% (6/10 shifts, 1 open)');

  const attendance = items[L.metric.attendance]!.figure!;
  expect(attendance).toMatchObject({ value: 0.6, max: 1 });
  expect(attendance).not.toHaveProperty('tone');
  // 5 ngày làm việc kết thúc ở thứ 3 08/12: thứ 4, 5, 6 trước GoLiveDate (chưa có tỷ lệ), thứ 2 (ngày trước đó), thứ 3.
  expect(attendance.trend?.map((t) => t.label)).toEqual(
    ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'].map((x) => formatDate(d(x))),
  );
  expect(attendance.trend?.map((t) => t.value)).toEqual([null, null, null, 1, 0.6]);
  expect(attendance.compare).toEqual({ label: LABELS.charts.prevDay, value: 1, display: '100.0%' });

  // Thứ 2 chưa có lượt In nào nên On-time Rate của kỳ trước chưa có: không có vạch so sánh.
  const onTime = items[L.metric.onTime]!.figure!;
  expect(onTime).toMatchObject({ value: 0.75, max: 1 });
  expect(onTime.compare).toBeUndefined();
});

test('adminDaily: Shift Status là một hàng cơ cấu ca, tổng values + open bằng số ca theo lịch', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  const section = sectionOf(data, L.headings.shiftStatus);
  if (section.kind !== 'breakdown') throw new Error('Không phải breakdown');
  // Nam 2 đúng giờ; Bích P + đúng giờ; Chương Ro + đúng giờ; Khánh đúng giờ + mở; Yến Ro + Muộn (chờ ân hạn); Thắng KL, KL.
  expect(section.rows).toEqual([{ label: formatDate(MATRIX_DATE), values: [5, 1, 3, 2], open: 1 }]);
  expect(section.parts.map((p) => p.label)).toEqual(['On time', 'Late', 'Leave', 'Missing']);
  expect(data.shiftMix).toEqual({ onTime: 5, late: 1, leave: 3, holiday: 0, missing: 2, open: 1 });
});

test('adminDaily: Shift Status có phần Holiday khi có ca L, người nghỉ lễ không tính vào Leave', () => {
  const rules = matrixRules((i) =>
    i.employee.personnelId === id('an') && i.workDate === MATRIX_DATE ? scriptedDay(SHIFT.holiday) : undefined,
  );
  const section = sectionOf(adminDailyData(matrixInput({ rules }), MATRIX_DATE), L.headings.shiftStatus);
  if (section.kind !== 'breakdown') throw new Error('Không phải breakdown');
  expect(section.parts.map((p) => p.label)).toEqual(['On time', 'Late', 'Leave', 'Holiday', 'Missing']);
  expect(section.rows[0]).toEqual({ label: formatDate(MATRIX_DATE), values: [3, 1, 3, 2, 2], open: 1 });
});

test('adminDaily: Late là ranking phút giảm dần, có note ca', () => {
  const section = sectionOf(adminDailyData(matrixInput(), MATRIX_DATE), L.headings.late);
  expect(section).toMatchObject({
    kind: 'ranking',
    emptyText: L.emptyText.late,
    rows: [
      { label: PEOPLE.chi.fullName, value: 20, display: '20 min', note: 'morning shift', tone: 'warning' },
      { label: PEOPLE.em.fullName, value: 20, display: '20 min', note: 'afternoon shift', tone: 'warning' },
    ],
  });
});

test('adminDaily: không ai muộn thì Late là ranking rỗng với emptyText cũ', () => {
  const rules = matrixRules((i) => (i.workDate === MATRIX_DATE ? scriptedDay(SHIFT.onTime) : undefined));
  const dataset = matrixDataset();
  dataset.records = [];
  const section = sectionOf(adminDailyData(matrixInput({ rules, dataset }), MATRIX_DATE), L.headings.late);
  expect(section).toMatchObject({ kind: 'ranking', rows: [], emptyText: 'No late arrivals' });
});

test('adminDaily: Not Checked In, Not Checked Out chỉ liệt kê tên, trống thì emptyText', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(sectionOf(data, L.headings.notCheckedIn)).toMatchObject({
    kind: 'list',
    items: [],
    emptyText: L.emptyText.notCheckedIn,
  });
  expect(sectionOf(data, L.headings.notCheckedOut)).toMatchObject({
    kind: 'list',
    items: [{ text: PEOPLE.dung.fullName, approvalRequestId: null }],
    emptyText: L.emptyText.notCheckedOut,
  });
});

test('adminDaily: Data errors có tone critical khi > 0, bằng 0 thì không có figure', () => {
  const none = metricsOf(sectionOf(adminDailyData(matrixInput(), MATRIX_DATE), L.headings.exceptions));
  expect(none[L.metric.dataErrors]).toEqual({ label: L.metric.dataErrors, value: '0' });
  expect(none[L.metric.proxy]).toEqual({ label: L.metric.proxy, value: '0' });

  const dataset = matrixDataset();
  dataset.records.push(makeRecord(id('giang'), '2026-12-08', { outMorning: punch('2026-12-08', '12:00') }));
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  const some = metricsOf(sectionOf(data, L.headings.exceptions));
  expect(some[L.metric.dataErrors]).toEqual({
    label: L.metric.dataErrors,
    value: String(data.dataErrors.length),
    figure: { value: data.dataErrors.length, tone: 'critical' },
  });
});

test('adminDaily: activeCount bằng số người AttendanceRequired = Có còn trong hạn', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(data.activeCount).toBe(6);
});

test('adminDaily: check-in đếm theo người, người chưa có bản ghi là chưa check-in', () => {
  const full = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(full.checkIn.done).toBe(5);
  expect(full.checkIn.notYet).toEqual([]);

  const dataset = matrixDataset();
  dataset.records = dataset.records.filter((r) => r.personnelId !== id('em'));
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  expect(names(data.checkIn.notYet)).toEqual([PEOPLE.em.fullName]);
  expect(data.checkIn.done).toBe(4);
});

test('adminDaily: người nghỉ cả ngày không nằm trong mẫu số check-in', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(names(data.checkIn.notYet)).not.toContain(PEOPLE.giang.fullName);
  expect(data.checkIn.done + data.checkIn.notYet.length).toBe(5);
});

test('adminDaily: check-out: người còn ca đang mở thiếu Out là chưa check-out', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(names(data.checkOut.notYet)).toEqual([PEOPLE.dung.fullName]);
  // Nam, Bích, Yến đã check-out. Chương có ca sáng Ro thiếu Out nên không đếm là đã check-out.
  expect(data.checkOut.done).toBe(3);
  expect(data.openShifts).toBe(1);
});

test('adminDaily: đúng giờ 6 trên 8 lượt In', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect([data.onTime.numerator, data.onTime.denominator]).toEqual([6, 8]);
});

test('adminDaily: đi muộn kèm số phút và graced', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(data.late).toEqual([
    { personnelId: id('chi'), fullName: PEOPLE.chi.fullName, shift: 'MORNING', lateMinutes: 20, graced: false },
    { personnelId: id('em'), fullName: PEOPLE.em.fullName, shift: 'AFTERNOON', lateMinutes: 20, graced: false },
  ]);
});

test('adminDaily: người nghỉ cả ngày không có bản ghi vẫn vào mục Nghỉ phép', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  // Giang nghỉ KL cả ngày và không có `record`; Bích nghỉ P ca sáng.
  expect(data.leaves.map((l) => [l.person.personnelId, l.type, l.half])).toEqual([
    [id('binh'), 'P', 'MORNING'],
    [id('giang'), 'KL', 'FULL_DAY'],
  ]);
});

test('adminDaily 18:00: chưa check-out không nằm trong thiếu dữ liệu', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  expect(names(data.checkOut.notYet)).toContain(PEOPLE.dung.fullName);
  expect(names(data.missing.map((m) => m.person))).not.toContain(PEOPLE.dung.fullName);
  // Ca sáng Ro: Chương thiếu Out, Yến thiếu cả In và Out.
  expect(data.missing.map((m) => [m.person.fullName, m.missingPunches])).toEqual([
    [PEOPLE.chi.fullName, [LABELS.common.punch('Out', LABELS.common.morning)]],
    [PEOPLE.em.fullName, [LABELS.common.punch('In', LABELS.common.morning), LABELS.common.punch('Out', LABELS.common.morning)]],
  ]);
});

test('adminDaily 00:00 hôm sau: cùng người chuyển sang thiếu dữ liệu', () => {
  // Qua 23:59 ca chiều của Khánh đã đóng: từ "đang mở" thành Ro.
  const rules = matrixRules((input) =>
    input.employee.personnelId === id('dung') && input.workDate === MATRIX_DATE
      ? scriptedDay(SHIFT.onTime, SHIFT.absent)
      : undefined,
  );
  const data = adminDailyData(
    matrixInput({ rules, ctx: ctxAt('2026-12-08T17:00:00Z') }),
    MATRIX_DATE,
  );
  const dung = data.missing.find((m) => m.person.personnelId === id('dung'));
  expect(dung?.missingPunches).toEqual([LABELS.common.punch('Out', LABELS.common.afternoon)]);
  expect(names(data.checkOut.notYet)).not.toContain(PEOPLE.dung.fullName);
});

test('adminDaily: chấm hộ đếm theo recordId, không theo dòng log', () => {
  const dataset = world();
  const recordId = recordIdOf(d('2026-12-08'), id('an'));
  const log = (over: Partial<AdjustmentLog>): AdjustmentLog => ({
    id: 'LOG',
    at: new Date('2026-12-08T04:00:00Z'),
    actor: id('giang'),
    subject: id('an'),
    source: 'ADMIN_PROXY',
    recordId,
    field: 'InMorning',
    oldValue: null,
    newValue: '08:00',
    reason: 'Họp khách hàng',
    ...over,
  });
  dataset.logs = [
    log({ id: 'a', field: 'InMorning' }),
    log({ id: 'b', field: 'OutMorning' }),
    log({ id: 'c', field: 'InAfternoon' }),
    // Ngày khác (giờ VN): 2026-12-07T17:00Z là 08/12 nên tính; 2026-12-08T17:00Z là 09/12 nên không.
    log({ id: 'e', recordId: recordIdOf(d('2026-12-08'), id('chi')), at: new Date('2026-12-08T17:00:00Z') }),
    log({ id: 'f', recordId: recordIdOf(d('2026-12-08'), id('dung')), at: new Date('2026-12-07T17:00:00Z') }),
  ];
  const data = adminDailyData(
    { audience: { role: 'Admin' }, dataset, ctx: ctxAt('2026-12-08T11:00:00Z'), rules: scriptedRules(), shifts: SHIFTS },
    d('2026-12-08'),
  );
  expect(data.exceptions.proxyCases).toBe(2);
});

test('adminDaily: dòng Xóa mốc (ADMIN_PROXY, giá trị mới null) không tính là chấm hộ', () => {
  const dataset = world();
  const line = (who: keyof typeof PEOPLE, newValue: string | null): AdjustmentLog => ({
    id: who,
    at: new Date('2026-12-08T04:00:00Z'),
    actor: id('giang'),
    subject: id(who),
    source: 'ADMIN_PROXY',
    recordId: recordIdOf(d('2026-12-08'), id(who)),
    field: 'InMorning',
    oldValue: newValue === null ? '2026-12-08T01:00:00.000Z' : null,
    newValue,
    reason: 'chấm nhầm người',
  });
  dataset.logs = [line('an', '08:00'), line('binh', null)];
  const data = adminDailyData(
    { audience: { role: 'Admin' }, dataset, ctx: ctxAt('2026-12-08T11:00:00Z'), rules: scriptedRules(), shifts: SHIFTS },
    d('2026-12-08'),
  );
  expect(data.exceptions.proxyCases).toBe(1);
});

test('adminDaily: đơn không có người duyệt vào danh sách chờ và Cần xử lý ngay của Admin', () => {
  const dataset = matrixDataset();
  dataset.requests.push(
    // Unit không có đúng 1 Head: đơn do Admin duyệt nhưng `Approver` để trống (design 9).
    makeRequest({
      personnelId: id('binh'),
      type: 'LATE_GRACE',
      shift: 'AFTERNOON',
      approver: null,
      createdAt: new Date('2026-12-08T05:30:00Z'),
    }),
    // `Approver` trỏ tới PersonnelID không còn trong HR_Employees.
    makeRequest({
      personnelId: id('an'),
      type: 'MISSING_PUNCH',
      shift: 'AFTERNOON',
      approver: 'TNM999',
      createdAt: new Date('2026-12-08T05:40:00Z'),
    }),
  );
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  const orphans = data.pending.filter((p) => p.approverRole === null);
  expect(orphans.map((p) => p.requesterName).sort()).toEqual([PEOPLE.an.fullName, PEOPLE.binh.fullName].sort());
  expect(data.pending).toHaveLength(4);
  expect(data.actionItems).toContain(L.actionPending(PEOPLE.binh.fullName, LABELS.common.requestType.LATE_GRACE));

  const section = renderAdminDaily(data).sections.find((s) => s.heading === L.headings.pending);
  if (section?.kind !== 'list') throw new Error('Thiếu mục đơn chờ');
  const ids = section.items.map((i) => i.approvalRequestId);
  for (const p of orphans) expect(ids).toContain(p.request.requestId);
});

test('adminDaily: ca Ro thiếu Out vào Cần xử lý ngay với gợi ý chấm hộ, không có hạn giải trình', () => {
  const friday = d('2026-12-11');
  const rules = scriptedRules((input) =>
    input.employee.personnelId === id('an') && input.workDate === friday
      ? scriptedDay(SHIFT.absent, SHIFT.onTime)
      : undefined,
  );
  const dataset = world();
  dataset.records = [
    makeRecord(id('an'), friday, {
      inMorning: punch(friday, '08:00'),
      inAfternoon: punch(friday, '13:30'),
      outAfternoon: punch(friday, '17:30'),
    }),
  ];
  const data = adminDailyData(
    { audience: { role: 'Admin' }, dataset, ctx: ctxAt('2026-12-11T11:00:00Z'), rules, shifts: SHIFTS },
    friday,
  );
  expect(data.actionItems).toContain(
    L.actionMissing(PEOPLE.an.fullName, [LABELS.common.punch('Out', LABELS.common.morning)]),
  );
});

test('adminDaily: ca chiều thiếu Out của ngày làm việc trước (Ro lúc 23:59) vào Missing Data kèm ngày; ca sáng hôm trước thì không lặp lại', () => {
  const monday = '2026-12-07';
  const rules = matrixRules((input) =>
    input.workDate === d(monday) && input.employee.personnelId === id('an') ? scriptedDay(SHIFT.absent, SHIFT.absent) : undefined,
  );
  const dataset = matrixDataset();
  dataset.records.push(
    makeRecord(id('an'), monday, { inMorning: punch(monday, '08:00'), inAfternoon: punch(monday, '13:30'), outAfternoon: null }),
  );
  const data = adminDailyData(matrixInput({ dataset, rules }), MATRIX_DATE);
  const section = sectionOf(data, L.headings.missing);
  if (section.kind !== 'list') throw new Error('Không phải list');
  expect(section.items.map((i) => i.text)).toEqual([
    L.missingLine(PEOPLE.an.fullName, [LABELS.common.punch('Out', LABELS.common.afternoon)], '07/12/2026'),
    L.missingLine(PEOPLE.chi.fullName, [LABELS.common.punch('Out', LABELS.common.morning)], '08/12/2026'),
    L.missingLine(
      PEOPLE.em.fullName,
      [LABELS.common.punch('In', LABELS.common.morning), LABELS.common.punch('Out', LABELS.common.morning)],
      '08/12/2026',
    ),
  ]);
  expect(L.missingLine('A', ['afternoon Check-out'], '07/12/2026')).toBe('A: missing afternoon Check-out on 07/12/2026');
});

test.each([
  ['một ngày lễ', ['2026-12-08'], '2026-12-09'],
  ['đợt lễ 5 ngày làm việc', ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'], '2026-12-15'],
])('adminDaily: ngày đầu đi làm lại sau %s thì lấy ca chiều thiếu Out của ngày làm việc trước lễ', (_, holidays, back) => {
  const monday = '2026-12-07';
  const rules = matrixRules((input) =>
    input.workDate === d(monday) && input.employee.personnelId === id('an') ? scriptedDay(SHIFT.onTime, SHIFT.absent) : undefined,
  );
  const dataset = matrixDataset();
  dataset.holidays = holidays.map((date) => ({ id: `HOL-${date}`, date: d(date), name: 'Ngày lễ thử' }));
  dataset.records.push(
    makeRecord(id('an'), monday, {
      inMorning: punch(monday, '08:00'),
      outMorning: punch(monday, '12:00'),
      inAfternoon: punch(monday, '13:30'),
    }),
  );
  const data = adminDailyData(matrixInput({ dataset, rules, ctx: ctxAt(`${back}T11:00:00Z`) }), d(back));
  expect(data.missing.map((m) => [m.person.fullName, m.date, m.missingPunches])).toContainEqual([
    PEOPLE.an.fullName,
    d(monday),
    [LABELS.common.punch('Out', LABELS.common.afternoon)],
  ]);
});

test('adminDaily: ca vắng và ngày thiếu logwork chờ Admin vẫn vào Cần xử lý ngay', () => {
  const dataset = matrixDataset();
  dataset.requests.push(
    makeRequest({ personnelId: id('em'), type: 'ABSENT_SHIFT', shift: 'MORNING', createdAt: new Date('2026-12-08T01:30:00Z') }),
  );
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  expect(data.actionItems).toContain(L.actionPending(PEOPLE.em.fullName, LABELS.common.requestType.ABSENT_SHIFT));
});

test('adminDaily: ca Ro mà domain báo có ca vắng phủ không vào Missing Data; ca Ro thiếu Out thì vào', () => {
  // Ca sáng Ro chưa In của Yến có ca vắng phủ (chưa quyết, Pending hay đã quyết Ro đều vậy, theo domain).
  const rules = matrixRules((input) =>
    input.employee.personnelId === id('em') && input.workDate === MATRIX_DATE
      ? scriptedDay({ ...SHIFT.absent, absenceCovered: true }, SHIFT.lateWaiting)
      : undefined,
  );
  const data = adminDailyData(matrixInput({ rules }), MATRIX_DATE);
  expect(data.missing.map((m) => [m.person.fullName, m.missingPunches])).toEqual([
    [PEOPLE.chi.fullName, [LABELS.common.punch('Out', LABELS.common.morning)]],
  ]);
});

test('adminDaily: Absent Shifts liệt kê ca vắng chưa quyết và Pending, kể cả ngày trước; bỏ ca vắng đã quyết hoặc đã hủy', () => {
  const dataset = matrixDataset();
  const absent = (personnelId: string, workDate: string, shift: 'MORNING' | 'AFTERNOON', over: Parameters<typeof makeRequest>[0] extends infer R ? Partial<R> : never = {}) =>
    makeRequest({ personnelId, type: 'ABSENT_SHIFT', workDate: d(workDate), shift, createdAt: new Date(`${workDate}T01:30:00Z`), ...over });
  const older = absent(id('an'), '2026-12-07', 'AFTERNOON', { status: 'PENDING' });
  const today = absent(id('em'), '2026-12-08', 'MORNING');
  dataset.requests.push(
    today,
    older,
    absent(id('binh'), '2026-12-08', 'AFTERNOON', { status: 'ACCEPTED', absence: { code: 'P', fullDay: false, ruleBreach: false } }),
    absent(id('dung'), '2026-12-08', 'MORNING', { status: 'CANCELLED' }),
  );
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  const section = sectionOf(data, L.headings.absentShifts);
  expect(section).toMatchObject({
    kind: 'list',
    emptyText: L.emptyText.absentShifts,
    items: [
      { text: L.absentLine(PEOPLE.an.fullName, LABELS.common.afternoon, '07/12/2026', L.openStatus.PENDING), approvalRequestId: older.requestId },
      { text: L.absentLine(PEOPLE.em.fullName, LABELS.common.morning, '08/12/2026', L.openStatus.OPEN), approvalRequestId: today.requestId },
    ],
  });
  expect(L.absentLine('A', 'morning', '08/12/2026', 'undecided')).toBe('A: morning shift on 08/12/2026, undecided');
  // Không lặp ở Pending Approvals.
  const pending = sectionOf(data, L.headings.pending);
  if (pending.kind !== 'list') throw new Error('Không phải list');
  expect(pending.items.map((i) => i.approvalRequestId)).not.toContain(today.requestId);
});

test('adminDaily: Missing Logwork liệt kê ngày thiếu logwork chưa quyết và Pending; bỏ đã quyết và đã có logwork', () => {
  const dataset = world();
  const day = (personnelId: string, workDate: string, over: Partial<Parameters<typeof makeRequest>[0]> = {}) =>
    makeRequest({ personnelId, type: 'NO_LOGWORK', shift: null, workDate: d(workDate), createdAt: new Date(`${workDate}T16:59:00Z`), ...over });
  const open = day(id('an'), '2026-12-07');
  const paused = day(id('binh'), '2026-12-07', { status: 'PENDING' });
  dataset.requests = [
    open,
    paused,
    day(id('chi'), '2026-12-07', { status: 'REJECTED' }),
    day(id('dung'), '2026-12-07', { status: 'ACCEPTED' }),
    day(id('em'), '2026-12-07', { status: 'HAS_LOGWORK' }),
  ];
  const data = adminDailyData(
    { audience: { role: 'Admin' }, dataset, ctx: ctxAt('2026-12-08T11:00:00Z'), rules: scriptedRules(), shifts: SHIFTS },
    d('2026-12-08'),
  );
  expect(sectionOf(data, L.headings.missingLogwork)).toMatchObject({
    kind: 'list',
    emptyText: L.emptyText.missingLogwork,
    items: [
      { text: L.missingLogworkLine(PEOPLE.an.fullName, '07/12/2026', L.openStatus.OPEN), approvalRequestId: open.requestId },
      { text: L.missingLogworkLine(PEOPLE.binh.fullName, '07/12/2026', L.openStatus.PENDING), approvalRequestId: paused.requestId },
    ],
  });
  expect(L.missingLogworkLine('A', '07/12/2026', 'Pending')).toBe('A: 07/12/2026, Pending');
  const pending = sectionOf(data, L.headings.pending);
  if (pending.kind !== 'list') throw new Error('Không phải list');
  expect(pending.items).toEqual([]);
});

test('adminDaily: đơn chờ Head có approvalRequestId và đơn chờ CEO không có trong danh sách', () => {
  const data = adminDailyData(matrixInput(), MATRIX_DATE);
  // NO_LOGWORK của An nằm ở mục Missing Logwork, không ở đây.
  expect(data.pending).toHaveLength(2);
  const doc = renderAdminDaily(data);
  const section = doc.sections.find((s) => s.heading === L.headings.pending);
  expect(section?.kind).toBe('list');
  if (section?.kind !== 'list') return;
  expect(section.items.map((i) => i.approvalRequestId).sort()).toEqual(
    data.pending.map((p) => p.request.requestId).sort(),
  );
  // Chỉ đơn chờ Admin vào "Cần xử lý ngay" dưới dạng đơn chờ.
  expect(data.actionItems).toContain(
    L.actionPending(PEOPLE.em.fullName, LABELS.common.requestType.LATE_GRACE),
  );
});

test('adminDaily: mục Thông báo gửi lỗi liệt kê thông báo Lỗi và Chờ gửi quá 15 phút, không còn mục Chưa cài bot', () => {
  const dataset = matrixDataset();
  const base = { workDate: MATRIX_DATE, card: {}, updatedAt: MATRIX_CTX.now, target: 'user' as const };
  dataset.notifications.push(
    { ...base, key: 'k1', recipient: 'an@example.test', kind: 'CHECK_IN', status: 'FAILED', error: 'Teams 502', createdAt: MATRIX_CTX.now },
    { ...base, key: 'k2', recipient: 'binh@example.test', kind: 'APPROVAL', status: 'QUEUED', error: null, createdAt: new Date('2026-12-08T10:45:00Z') },
    { ...base, key: 'k3', recipient: 'chi@example.test', kind: 'CHECK_OUT', status: 'QUEUED', error: null, createdAt: new Date('2026-12-08T10:46:00Z') },
    { ...base, key: 'k4', recipient: 'dung@example.test', kind: 'CHECK_OUT', status: 'SENT', error: null, createdAt: new Date('2026-12-08T01:00:00Z') },
  );
  const doc = renderAdminDaily(adminDailyData(matrixInput({ dataset }), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === 'Failed notifications');
  expect(section?.kind === 'list' && section.items.map((i) => i.text)).toEqual([
    'an@example.test: Check-in (Teams 502)',
    'binh@example.test: Approval (not sent after 15 minutes)',
  ]);
  expect(doc.sections.map((s) => s.heading)).not.toContain('Chưa cài bot');
});

test('adminDaily: mục Failed Notifications trống thì hiện "All notifications sent"', () => {
  const doc = renderAdminDaily(adminDailyData(matrixInput(), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === 'Failed notifications');
  expect(section).toMatchObject({ kind: 'list', emptyText: 'All notifications sent', items: [] });
});

test('adminDaily: lỗi dữ liệu có trong báo cáo', () => {
  const dataset = matrixDataset();
  dataset.records.push(
    makeRecord(id('giang'), '2026-12-08', { outMorning: punch('2026-12-08', '12:00') }),
  );
  const data = adminDailyData(matrixInput({ dataset }), MATRIX_DATE);
  expect(data.dataErrors.map((e) => e.kind)).toContain('PUNCH_ORDER');
  expect(data.exceptions.dataErrors).toBe(data.dataErrors.length);
  expect(data.actionItems).toEqual(expect.arrayContaining(data.dataErrors.map((e) => e.text)));
});
