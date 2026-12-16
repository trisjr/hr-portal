import { expect, test } from 'vitest';
import { ctxAt, makeLogworkLine, PEOPLE } from '../testing/fixtures.js';
import { makeEmployee, unitOf } from '../../shared/testing/fixtures.js';
import { LABELS } from '../labels.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import type { ReportDocument } from '../../shared/ports/reports.js';
import { parseLocalDate } from '../../shared/time.js';
import { weekDataset, weeklyInput } from '../testing/week.js';
import { adminWeeklyData, renderAdminWeekly } from './admin.js';
import { headWeeklyData, renderHeadWeekly } from './head.js';

const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

function metricsOf(doc: ReportDocument, heading: string): Record<string, string> {
  const s = doc.sections.find((x) => x.heading === heading);
  if (s?.kind !== 'metrics') throw new Error(`Thiếu mục chỉ số ${heading}`);
  return Object.fromEntries(s.items.map((i) => [i.label, i.value]));
}

test('adminWeekly: Σ phút thiếu hụt, lượt muộn và về sớm toàn công ty', () => {
  const data = adminWeeklyData(weeklyInput());
  expect(data.shortfallMinutes).toBe(75);
  expect(data.late).toBe(2);
  expect(data.early).toBe(2);
});

test('adminWeekly: Repeat Violator có tên, đếm theo sự kiện', () => {
  const data = adminWeeklyData(weeklyInput());
  const chi = data.repeatViolators.find((v) => v.personnelId === id('chi'));
  expect(chi).toMatchObject({ fullName: PEOPLE.chi.fullName, count: 2 });
  expect(data.repeatViolators.map((v) => v.personnelId).sort()).toEqual([id('chi'), id('dung')].sort());
  expect(JSON.stringify(renderAdminWeekly(data))).toContain(PEOPLE.chi.fullName);
});

test('adminWeekly: số ngày nghỉ theo loại bằng số ca nhân 0.5', () => {
  const data = adminWeeklyData(weeklyInput());
  expect(data.leaves).toEqual({ P: 0.5, 'Ô': 0, KL: 0 });
});

test('adminWeekly: biến động nhân sự gồm vào làm, nghỉ việc, chuyển Unit', () => {
  const data = adminWeeklyData(weeklyInput({ dataset: weekDataset({ transfer: true }) }));
  expect(data.changes.joined.map((p) => p.fullName)).toEqual(['Lê Vân Nhi']);
  expect(data.changes.left.map((p) => p.fullName)).toEqual(['Bùi Tiến Dũng']);
  expect(data.changes.transferred.map((t) => [t.person.personnelId, t.from?.name, t.to?.name])).toEqual([
    [id('dung'), 'Mountain', 'Ocean'],
  ]);
});

test('adminWeekly: ca Ro thiếu dữ liệu và đơn theo tuần', () => {
  const data = adminWeeklyData(weeklyInput());
  expect(data.missingShifts).toBe(1);
  expect(data.missing[0]).toMatchObject({ personnelId: id('an'), shift: 'MORNING' });
  expect(data.audit).toEqual({ approved: 1, rejected: 1, pending: 2 });
  expect(data.backlog.map((b) => b.request.personnelId).sort()).toEqual([id('chi'), id('dung')].sort());
});

test('adminWeekly: chấm hộ đếm theo recordId, kèm người thực hiện', () => {
  const data = adminWeeklyData(weeklyInput());
  expect(data.adjustments.cases).toBe(3);
  expect(data.adjustments.byActor).toEqual({
    [PEOPLE.giang.fullName]: 2,
    [PEOPLE.em.fullName]: 1,
  });
});

test('adminWeekly: dòng Xóa mốc không tính vào chấm hộ, kể cả theo người thực hiện', () => {
  const dataset = weekDataset();
  const proxyLine = dataset.logs[0]!;
  dataset.logs.push({
    ...proxyLine,
    id: 'removal',
    actor: id('chi'),
    subject: id('chi'),
    recordId: recordIdOf(parseLocalDate('2026-12-09'), id('chi')),
    oldValue: '2026-12-09T01:00:00.000Z',
    newValue: null,
  });
  const data = adminWeeklyData(weeklyInput({ dataset }));
  expect(data.adjustments.cases).toBe(3);
  expect(data.adjustments.byActor).toEqual({
    [PEOPLE.giang.fullName]: 2,
    [PEOPLE.em.fullName]: 1,
  });
});

test('adminWeekly: giữa tuần chỉ tính ngày đã tới', () => {
  // Thứ 3 18:00: chỉ còn thứ 2 và thứ 3. Lỗi về sớm thứ 4, thứ 5 chưa tới.
  const data = adminWeeklyData(weeklyInput({ ctx: ctxAt('2026-12-08T11:00:00Z') }));
  expect(data.early).toBe(0);
  expect(data.late).toBe(2);
  expect(data.shortfallMinutes).toBe(30);
});

const section = (doc: ReportDocument, heading: string) => {
  const s = doc.sections.find((x) => x.heading === heading);
  if (!s) throw new Error(`Thiếu mục ${heading}`);
  return s;
};
const metrics = (doc: ReportDocument, heading: string) => {
  const s = section(doc, heading);
  if (s.kind !== 'metrics') throw new Error(`${heading} không phải metrics`);
  return Object.fromEntries(s.items.map((i) => [i.label, i]));
};

test('adminWeekly: sections đúng thứ tự và kind, bỏ Data Anomalies', () => {
  const H = LABELS.adminWeekly.headings;
  const doc = renderAdminWeekly(adminWeeklyData(weeklyInput()));
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([
    ['metrics', H.personnel],
    ['metrics', H.rates],
    ['metrics', H.attendance],
    ['metrics', H.compliance],
    ['metrics', H.leaves],
    ['breakdown', H.byDay],
    ['ranking', H.repeat],
    ['matrix', H.grid],
    ['list', H.backlog],
    ['metrics', H.audit],
    ['metrics', H.adjustments],
  ]);
  expect(Object.values(H)).toHaveLength(doc.sections.length);
});

test('adminWeekly: Rates có figure 3 tuần; tuần đầu tiên chưa có tuần trước thì không có vạch so sánh', () => {
  const doc = renderAdminWeekly(adminWeeklyData(weeklyInput()));
  const items = metrics(doc, LABELS.adminWeekly.headings.rates);
  const M = LABELS.adminWeekly.metric;
  expect(Object.keys(items)).toEqual([M.attendanceRate, M.onTimeRate]);
  const attendance = items[M.attendanceRate]!;
  // 74 ca theo lịch (6 người cả tuần, Bùi Tiến Dũng tới 10/12, Lê Vân Nhi từ 09/12), trừ 1 ca nghỉ P; ca Ro vẫn ở mẫu số.
  expect(attendance.value).toBe(
    LABELS.common.attendanceDetail('98.6%', { numerator: 72, denominator: 73 }, 0),
  );
  expect(attendance.figure).toMatchObject({ value: 72 / 73, max: 1 });
  expect(attendance.figure).not.toHaveProperty('tone');
  expect(attendance.figure?.trend?.map((t) => t.label)).toEqual(['W48/2026', 'W49/2026', 'W50/2026']);
  // Hai tuần trước nằm trước GoLiveDate (07/12): chưa có dữ liệu để so sánh.
  expect(attendance.figure?.trend?.map((t) => t.value)).toEqual([null, null, 72 / 73]);
  expect(attendance.figure?.compare).toBeUndefined();
  expect(items[M.onTimeRate]!.figure?.compare).toBeUndefined();
});

test('adminWeekly: tuần sau có dữ liệu tuần trước thì có vạch so sánh', () => {
  const input = weeklyInput();
  const next = { ...input, week: { year: 2026, week: 51 }, ctx: ctxAt('2026-12-18T11:15:00Z') };
  const items = metrics(renderAdminWeekly(adminWeeklyData(next)), LABELS.adminWeekly.headings.rates);
  const figure = items[LABELS.adminWeekly.metric.attendanceRate]!.figure!;
  expect(figure.compare).toMatchObject({ label: LABELS.charts.prevWeek, value: 72 / 73, display: '98.6%' });
  expect(figure.trend?.map((t) => t.label)).toEqual(['W49/2026', 'W50/2026', 'W51/2026']);
});

test('adminWeekly: Missing-data shifts có tone critical khi > 0, bằng 0 thì không có figure', () => {
  const H = LABELS.adminWeekly.headings;
  const M = LABELS.adminWeekly.metric;
  const some = metrics(renderAdminWeekly(adminWeeklyData(weeklyInput())), H.attendance);
  expect(some[M.missingShifts]).toEqual({ label: M.missingShifts, value: '1', figure: { value: 1, tone: 'critical' } });
  expect(some[M.checkIns]).not.toHaveProperty('figure');
  // Thứ 3: ca Ro của thứ 4 chưa tới.
  const none = metrics(renderAdminWeekly(adminWeeklyData(weeklyInput({ ctx: ctxAt('2026-12-08T11:00:00Z') }))), H.attendance);
  expect(none[M.missingShifts]).toEqual({ label: M.missingShifts, value: '0' });
});

test('adminWeekly: Shifts by Day mỗi ngày đã tới một hàng, tổng bằng số ca theo lịch', () => {
  const data = adminWeeklyData(weeklyInput());
  const s = section(renderAdminWeekly(data), LABELS.adminWeekly.headings.byDay);
  if (s.kind !== 'breakdown') throw new Error('Không phải breakdown');
  expect(s.rows.map((r) => r.label)).toEqual(['Mon 07/12', 'Tue 08/12', 'Wed 09/12', 'Thu 10/12', 'Fri 11/12']);
  expect(s.parts.map((p) => p.label)).toEqual(['On time', 'Late', 'Leave', 'Missing']);
  // Thứ 2: 7 người (Lê Vân Nhi chưa vào làm): Chương muộn ca sáng, Bích nghỉ P ca sáng.
  expect(s.rows[0]).toEqual({ label: 'Mon 07/12', values: [12, 1, 1, 0], open: 0 });
  // Thứ 4: Nam ca sáng Ro; thêm Lê Vân Nhi (8 người).
  expect(s.rows[2]).toEqual({ label: 'Wed 09/12', values: [15, 0, 0, 1], open: 0 });
  const total = s.rows.reduce((sum, r) => sum + r.values.reduce((a, b) => a + b, 0) + r.open, 0);
  expect(total).toBe(74);
});

test('adminWeekly: giữa tuần Shifts by Day chỉ có ngày đã tới, Attendance Grid đủ 5 ngày với ngày chưa tới là cột upcoming', () => {
  const doc = renderAdminWeekly(adminWeeklyData(weeklyInput({ ctx: ctxAt('2026-12-08T11:00:00Z') })));
  const s = section(doc, LABELS.adminWeekly.headings.byDay);
  expect(s.kind === 'breakdown' && s.rows.map((r) => r.label)).toEqual(['Mon 07/12', 'Tue 08/12']);
  const grid = section(doc, LABELS.adminWeekly.headings.grid);
  if (grid.kind !== 'matrix') throw new Error('Không phải matrix');
  expect(grid.columns.map((c) => [c.group, c.upcoming === true])).toEqual([
    ['Mon 07/12', false], ['Mon 07/12', false], ['Tue 08/12', false], ['Tue 08/12', false],
    ['Wed 09/12', true], ['Wed 09/12', true], ['Thu 10/12', true], ['Thu 10/12', true], ['Fri 11/12', true], ['Fri 11/12', true],
  ]);
  for (const row of grid.rows) expect(row.cells.slice(4)).toEqual([null, null, null, null, null, null]);
  expect(grid.summary).toMatch(/, 2 days:/);
});

test('adminWeekly: tuần có Ngày làm thay Thứ 7: Shifts by Day và Attendance Grid thêm Thứ 7 cuối với số liệu của ngày đó', () => {
  const dataset = weekDataset();
  dataset.swapWorkdays = [{ id: 'S1', date: parseLocalDate('2026-12-12'), name: 'Làm bù' }];
  // Vào làm Thứ 2 tuần sau: không phải biến động của tuần này dù tuần có Thứ 7.
  dataset.employees.push(makeEmployee({ personnelId: 'TNM903', fullName: 'Ngô Tuần Sau', unit: unitOf('Mountain'), startDate: parseLocalDate('2026-12-14') }));
  // Thứ 7 18:15 giờ VN.
  const data = adminWeeklyData(weeklyInput({ dataset, ctx: ctxAt('2026-12-12T11:15:00Z') }));
  const doc = renderAdminWeekly(data);
  const byDay = section(doc, LABELS.adminWeekly.headings.byDay);
  if (byDay.kind !== 'breakdown') throw new Error('Không phải breakdown');
  expect(byDay.rows.map((r) => r.label)).toEqual(['Mon 07/12', 'Tue 08/12', 'Wed 09/12', 'Thu 10/12', 'Fri 11/12', 'Sat 12/12']);
  // Thứ 7: 7 người (Bùi Tiến Dũng đã nghỉ việc 10/12), mọi ca đúng giờ.
  expect(byDay.rows[5]).toEqual({ label: 'Sat 12/12', values: [14, 0, 0, 0], open: 0 });
  const grid = section(doc, LABELS.adminWeekly.headings.grid);
  if (grid.kind !== 'matrix') throw new Error('Không phải matrix');
  expect(grid.columns).toHaveLength(12);
  expect(grid.columns.slice(10)).toEqual([
    { group: 'Sat 12/12', label: 'AM' },
    { group: 'Sat 12/12', label: 'PM' },
  ]);
  const binh = grid.rows.find((r) => r.label === PEOPLE.binh.fullName)!.cells;
  expect(binh[10]).toEqual({ code: 'X', tone: 'good', title: 'Sat 12/12, morning: on time' });
  expect(grid.summary).toBe(LABELS.charts.gridSummary(grid.rows.length, 6, 1, 2));
  expect(data.changes.joined.map((p) => p.fullName)).toEqual(['Lê Vân Nhi']);
});

test('adminWeekly: Follow-up Next Week là ranking, số vi phạm giảm dần rồi theo tên', () => {
  const s = section(renderAdminWeekly(adminWeeklyData(weeklyInput())), LABELS.adminWeekly.headings.repeat);
  expect(s).toMatchObject({
    kind: 'ranking',
    emptyText: LABELS.adminWeekly.emptyText.repeat,
    rows: [
      { label: PEOPLE.chi.fullName, value: 2, display: '2 violations', tone: 'warning' },
      { label: PEOPLE.dung.fullName, value: 2, display: '2 violations', tone: 'warning' },
    ],
  });
});

test('adminWeekly: Attendance Grid sắp Ro rồi ca muộn, mã ô và title đúng, người chưa vào làm là null', () => {
  const doc = renderAdminWeekly(adminWeeklyData(weeklyInput()));
  const s = section(doc, LABELS.adminWeekly.headings.grid);
  if (s.kind !== 'matrix') throw new Error('Không phải matrix');
  expect(s.columns).toHaveLength(10);
  expect(s.columns.slice(0, 2)).toEqual([
    { group: 'Mon 07/12', label: 'AM' },
    { group: 'Mon 07/12', label: 'PM' },
  ]);
  // Nam có 1 ca Ro; Chương và Khánh mỗi người 1 ca muộn.
  expect(s.rows.map((r) => r.label).slice(0, 3)).toEqual([PEOPLE.an.fullName, PEOPLE.chi.fullName, PEOPLE.dung.fullName]);
  const row = (name: string) => s.rows.find((r) => r.label === name)!.cells;
  expect(row(PEOPLE.an.fullName)[4]).toEqual({ code: 'Ro', tone: 'critical', title: 'Wed 09/12, morning: missing data' });
  expect(row(PEOPLE.chi.fullName)[0]).toEqual({ code: '20', tone: 'warning', title: 'Mon 07/12, morning: late 20 min' });
  expect(row(PEOPLE.binh.fullName)[0]).toEqual({ code: 'P', tone: 'neutral', title: 'Mon 07/12, morning: annual leave' });
  expect(row(PEOPLE.binh.fullName)[1]).toEqual({ code: 'X', tone: 'good', title: 'Mon 07/12, afternoon: on time' });
  // Lê Vân Nhi vào làm 09/12: thứ 2, thứ 3 chưa tính công.
  expect(row('Lê Vân Nhi').slice(0, 4)).toEqual([null, null, null, null]);
  expect(row('Lê Vân Nhi')[4]).toMatchObject({ code: 'X' });
  // Bùi Tiến Dũng nghỉ việc 10/12: thứ 6 không tính công.
  expect(row('Bùi Tiến Dũng').slice(8)).toEqual([null, null]);
  expect(s.summary).toBe(LABELS.charts.gridSummary(s.rows.length, 5, 1, 2));
  expect(s.legend).toHaveLength(8);
});

test('adminWeekly: không có người nào thì lưới và cơ cấu theo ngày hiện emptyText', () => {
  const dataset = weekDataset();
  dataset.employees = [];
  const doc = renderAdminWeekly(adminWeeklyData(weeklyInput({ dataset })));
  expect(section(doc, LABELS.adminWeekly.headings.grid)).toMatchObject({
    kind: 'matrix',
    rows: [],
    emptyText: LABELS.adminWeekly.emptyText.noAttendance,
  });
  expect(section(doc, LABELS.adminWeekly.headings.byDay)).toMatchObject({ kind: 'breakdown', rows: [] });
});

test('headWeekly: chỉ chứa Unit của Head', () => {
  const data = headWeeklyData(
    weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } }),
  );
  expect(data.unit.name).toBe('Mountain');
  expect(data.members).toBe(4);
  expect(data.perMember.map((m) => m.person.fullName).sort()).toEqual(
    [PEOPLE.an.fullName, PEOPLE.binh.fullName, PEOPLE.chi.fullName, 'Lê Vân Nhi'].sort(),
  );
  const chi = data.perMember.find((m) => m.person.personnelId === id('chi'))!;
  expect([chi.late, chi.early]).toEqual([1, 1]);
  expect(data.leaves.P).toBe(0.5);
  expect(data.audit).toEqual({ approved: 1, rejected: 1, pending: 1 });
});

test('headWeekly: sections đúng thứ tự và kind, bỏ bảng Member Compliance và list Anomalies cũ', () => {
  const H = LABELS.headWeekly.headings;
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } })));
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([
    ['metrics', H.members],
    ['metrics', H.attendance],
    ['metrics', H.leaves],
    ['metrics', H.logwork],
    ['breakdown', H.byDay],
    ['ranking', H.compliance],
    ['matrix', H.grid],
    ['ranking', H.repeat],
    ['list', H.actions],
    ['metrics', H.audit],
  ]);
  expect(Object.values(H)).toHaveLength(doc.sections.length);
});

test('headWeekly: Attendance có giá trị dạng 95.0% (38/40) và figure 3 tuần trên fact của Unit', () => {
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } })));
  const items = metrics(doc, LABELS.headWeekly.headings.attendance);
  const M = LABELS.headWeekly.metric;
  // Mountain: Nam, Bích, Chương (30 ca) và Lê Vân Nhi (từ 09/12, 6 ca) là 36 ca, trừ 1 ca P; ca Ro của Nam vẫn ở mẫu số.
  expect(items[M.attendance]!.value).toBe(LABELS.common.rateDetail({ numerator: 34, denominator: 35 }, '97.1%'));
  expect(items[M.attendance]!.figure).toMatchObject({ value: 34 / 35, max: 1 });
  expect(items[M.attendance]!.figure?.trend?.map((t) => t.label)).toEqual(['W48/2026', 'W49/2026', 'W50/2026']);
  expect(items[M.attendance]!.figure?.compare).toBeUndefined();
  expect(items[M.onTime]!.value).toMatch(/^\d+\.\d% \(\d+\/\d+\)$/);
  expect(items[M.onTime]!.figure).toMatchObject({ max: 1 });
});

test('headWeekly: Member Compliance là ranking mọi thành viên, muộn + sớm giảm dần rồi theo tên', () => {
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } })));
  const s = section(doc, LABELS.headWeekly.headings.compliance);
  expect(s).toMatchObject({
    kind: 'ranking',
    rows: [
      { label: PEOPLE.chi.fullName, value: 2, display: '1 late, 1 early', tone: 'warning' },
      { label: PEOPLE.an.fullName, value: 0, display: '0 late, 0 early', tone: 'neutral' },
      { label: 'Lê Vân Nhi', value: 0, display: '0 late, 0 early', tone: 'neutral' },
      { label: PEOPLE.binh.fullName, value: 0, display: '0 late, 0 early', tone: 'neutral' },
    ],
  });
});

test('headWeekly: Member Grid và Shifts by Day chỉ có người và ca của Unit', () => {
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } })));
  const grid = section(doc, LABELS.headWeekly.headings.grid);
  if (grid.kind !== 'matrix') throw new Error('Không phải matrix');
  expect(grid.rows.map((r) => r.label)).toEqual([PEOPLE.an.fullName, PEOPLE.chi.fullName, 'Lê Vân Nhi', PEOPLE.binh.fullName]);
  expect(grid.rows[0]!.cells[4]).toMatchObject({ code: 'Ro', tone: 'critical' });
  const byDay = section(doc, LABELS.headWeekly.headings.byDay);
  if (byDay.kind !== 'breakdown') throw new Error('Không phải breakdown');
  expect(byDay.rows[0]).toEqual({ label: 'Mon 07/12', values: [4, 1, 1, 0], open: 0 });
});

test('headWeekly: người đổi Unit chỉ có ô của các ngày thuộc Unit này', () => {
  const dataset = weekDataset({ transfer: true });
  const ocean = headWeeklyData(weeklyInput({ dataset, audience: { role: 'Head', unit: unitOf('Ocean') } }));
  const row = ocean.grid.rows.find((r) => r.person.personnelId === id('dung'))!;
  // Khánh ở Mountain thứ 2, thứ 3 (4 ô null), ở Ocean thứ 4 tới thứ 6.
  expect(row.cells.map((c) => c !== null)).toEqual([false, false, false, false, true, true, true, true, true, true]);
});

test('headWeekly: Unit không có thành viên thì ranking, lưới hiện emptyText và cơ cấu theo ngày rỗng', () => {
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Pixel') } })));
  const noMembers = LABELS.headWeekly.emptyText.noMembers;
  expect(section(doc, LABELS.headWeekly.headings.compliance)).toMatchObject({ kind: 'ranking', rows: [], emptyText: noMembers });
  expect(section(doc, LABELS.headWeekly.headings.grid)).toMatchObject({ kind: 'matrix', rows: [], emptyText: noMembers });
  expect(section(doc, LABELS.headWeekly.headings.byDay)).toMatchObject({ kind: 'breakdown', rows: [] });
});

test('headWeekly: Repeat Violations là ranking', () => {
  const doc = renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } })));
  expect(section(doc, LABELS.headWeekly.headings.repeat)).toMatchObject({
    kind: 'ranking',
    rows: [{ label: PEOPLE.chi.fullName, value: 2, display: '2 violations', tone: 'warning' }],
  });
});

test('headWeekly: JSON không chứa tên hay mã của Unit khác', () => {
  const json = JSON.stringify(
    renderHeadWeekly(headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } }))),
  );
  for (const name of [PEOPLE.dung.fullName, PEOPLE.em.fullName, 'Bùi Tiến Dũng']) {
    expect(json).not.toContain(name);
  }
  for (const code of [id('dung'), id('em'), 'TNM902']) expect(json).not.toContain(code);
  expect(json).not.toContain('Ocean');
  expect(json).toContain(PEOPLE.chi.fullName);
});

test('headWeekly: người đổi Unit chỉ có các ngày thuộc Unit này trong Repeat Violator', () => {
  const dataset = weekDataset({ transfer: true });
  const mountain = headWeeklyData(weeklyInput({ dataset, audience: { role: 'Head', unit: unitOf('Mountain') } }));
  const ocean = headWeeklyData(weeklyInput({ dataset, audience: { role: 'Head', unit: unitOf('Ocean') } }));
  // Khánh có 1 vi phạm ở mỗi Unit (thứ 3 ở Mountain, thứ 5 ở Ocean): không là Repeat Violator ở Unit nào.
  expect(mountain.repeatViolators.map((v) => v.personnelId)).toEqual([id('chi')]);
  expect(ocean.repeatViolators).toEqual([]);
  expect(mountain.members).toBe(5);
  expect(ocean.perMember.map((m) => m.person.personnelId)).toContain(id('dung'));
});

test('headWeekly: đếm số dòng logwork trong tuần ISO, cộng theo Unit, không gộp dòng trùng', () => {
  const dataset = weekDataset();
  dataset.logwork = [
    // Nam: 3 dòng thứ 2 + 2 dòng thứ 5 = 5.
    ...['a', 'b', 'c'].map((c) => makeLogworkLine(id('an'), '2026-12-07', { content: c })),
    ...['d', 'e'].map((c) => makeLogworkLine(id('an'), '2026-12-10', { content: c })),
    // Chương: 2 dòng cùng hạng mục và nội dung vẫn là 2.
    makeLogworkLine(id('chi'), '2026-12-08', { category: 'Dev', content: 'Làm API' }),
    makeLogworkLine(id('chi'), '2026-12-09', { category: 'Dev', content: 'Làm API' }),
    // Ngoài tuần W50: không đếm.
    makeLogworkLine(id('an'), '2026-12-04'),
    makeLogworkLine(id('an'), '2026-12-14'),
    // Unit khác.
    makeLogworkLine(id('dung'), '2026-12-08'),
  ];
  const mountain = headWeeklyData(weeklyInput({ dataset, audience: { role: 'Head', unit: unitOf('Mountain') } }));
  expect(mountain.logworkLines).toBe(7);
  expect(metricsOf(renderHeadWeekly(mountain), LABELS.headWeekly.headings.logwork)).toEqual({
    [LABELS.headWeekly.metric.logworkLines]: '7',
  });
});

test('headWeekly: tuần không có dòng logwork nào đếm 0', () => {
  const data = headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Mountain') } }));
  expect(data.logworkLines).toBe(0);
});

test('headWeekly: tồn đọng gồm đơn chờ Head và người vi phạm lặp lại', () => {
  const data = headWeeklyData(weeklyInput({ audience: { role: 'Head', unit: unitOf('Ocean') } }));
  // Không đổi Unit thì Khánh có 2 vi phạm (thứ 3 và thứ 5) cùng ở Ocean.
  expect(data.actionItems).toEqual([
    LABELS.headWeekly.actionPending(PEOPLE.dung.fullName, LABELS.common.requestType.MISSING_PUNCH),
    LABELS.headWeekly.actionRepeat(PEOPLE.dung.fullName),
  ]);
});
