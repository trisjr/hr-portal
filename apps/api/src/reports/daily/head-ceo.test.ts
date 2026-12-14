import { expect, test } from 'vitest';
import type { ReportAudience } from '../../shared/ports/reports.js';
import { formatDate, formatPercent } from '../format.js';
import type { ReportInput } from '../input.js';
import { LABELS } from '../labels.js';
import { violationsOf } from '../metrics/violations.js';
import { buildFacts } from '../facts.js';
import { makeLogworkLine, PEOPLE, world } from '../testing/fixtures.js';
import { SHIFTS, unitOf } from '../../shared/testing/fixtures.js';
import { MATRIX_CTX, MATRIX_DATE, matrixDataset, matrixRules } from '../testing/matrix.js';
import { SHIFT, scriptedDay } from '../testing/scripted-rules.js';
import { ceoDailyData, renderCeoDaily } from './ceo.js';
import { headDailyData, renderHeadDaily } from './head.js';

const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

function input(audience: ReportAudience, over: Partial<ReportInput> = {}): ReportInput {
  return {
    audience,
    dataset: matrixDataset(),
    ctx: MATRIX_CTX,
    rules: matrixRules(),
    shifts: SHIFTS,
    ...over,
  };
}

const head = (unit: string): ReportAudience => ({ role: 'Head', unit: unitOf(unit) });

test('headDaily: chỉ chứa người Mountain', () => {
  const data = headDailyData(input(head('Mountain')), MATRIX_DATE);
  expect(data.members).toBe(3);
  expect(data.present).toBe(3);
  expect(data.checkIn.done).toBe(3);
  expect(data.late.map((l) => l.personnelId)).toEqual([id('chi')]);
  expect(data.absent.map((a) => a.person.personnelId)).toEqual([id('binh')]);
});

test('headDaily: người chưa có dữ liệu điểm danh vào mục Vắng mặt', () => {
  const dataset = matrixDataset();
  dataset.records = dataset.records.filter((r) => r.personnelId !== id('dung'));
  const data = headDailyData(input(head('Ocean'), { dataset }), MATRIX_DATE);
  // Khánh không có bản ghi: chưa check-in nên vào Vắng mặt; Yến vẫn có In chiều.
  expect(data.absent.map((a) => [a.person.personnelId, a.reason])).toEqual([
    [id('dung'), LABELS.headDaily.noPunchData],
  ]);
});

test('headDaily: JSON không chứa tên hay mã của Unit khác', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Mountain')), MATRIX_DATE));
  const json = JSON.stringify(doc);
  for (const other of [PEOPLE.dung, PEOPLE.em]) {
    expect(json).not.toContain(other.fullName);
    expect(json).not.toContain(other.personnelId);
  }
  expect(json).not.toContain('Ocean');
  expect(json).toContain(PEOPLE.an.fullName);
});

test('headDaily: Unit không có thành viên hiện emptyText', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Pixel')), MATRIX_DATE));
  const data = headDailyData(input(head('Pixel')), MATRIX_DATE);
  expect(data.members).toBe(0);
  expect(doc.sections.find((s) => s.heading === LABELS.headDaily.headings.status)).toMatchObject({
    kind: 'breakdown',
    rows: [],
    emptyText: LABELS.headDaily.emptyText.noMembers,
  });
  expect(doc.sections.find((s) => s.heading === LABELS.headDaily.headings.notCheckedOut)).toMatchObject({
    kind: 'list',
    items: [],
    emptyText: LABELS.headDaily.emptyText.noMembers,
  });
  expect(doc.sections.find((s) => s.heading === LABELS.headDaily.headings.late)).toMatchObject({ kind: 'ranking', rows: [] });
});

test('headDaily: Without Logwork liệt kê đúng người của Unit phải logwork mà chưa có dòng nào trong ngày', () => {
  const dataset = matrixDataset();
  dataset.logwork = [
    makeLogworkLine(id('an'), '2026-12-08'),
    // Ngày khác, người của Unit khác: không tính cho Chương, Bích.
    makeLogworkLine(id('chi'), '2026-12-07'),
    makeLogworkLine(id('dung'), '2026-12-08'),
  ];
  const data = headDailyData(input(head('Mountain'), { dataset }), MATRIX_DATE);
  expect(data.noLogwork.map((p) => p.personnelId)).toEqual([id('binh'), id('chi')]);
  const section = renderHeadDaily(data).sections.find((s) => s.heading === LABELS.headDaily.headings.noLogwork);
  expect(section).toMatchObject({ kind: 'list', items: [{ text: PEOPLE.binh.fullName }, { text: PEOPLE.chi.fullName }] });
});

test('headDaily: Without Logwork bỏ người không phải logwork và người nghỉ cả ngày', () => {
  const dataset = matrixDataset();
  dataset.employees = dataset.employees.map((e) => (e.personnelId === id('binh') ? { ...e, logworkRequired: false } : e));
  const rules = matrixRules((i) =>
    i.employee.personnelId === id('chi') && i.workDate === MATRIX_DATE ? scriptedDay(SHIFT.leaveP, SHIFT.leaveP) : undefined,
  );
  const data = headDailyData(input(head('Mountain'), { dataset, rules }), MATRIX_DATE);
  expect(data.noLogwork.map((p) => p.personnelId)).toEqual([id('an')]);
});

test('headDaily: Without Logwork bỏ người có ngày lễ hoặc ngày ngoài phạm vi tính công', () => {
  const rules = matrixRules((i) => {
    if (i.workDate !== MATRIX_DATE) return undefined;
    if (i.employee.personnelId === id('an')) return scriptedDay(SHIFT.holiday, SHIFT.holiday);
    if (i.employee.personnelId === id('binh')) return scriptedDay(SHIFT.outOfScope, SHIFT.outOfScope);
    return undefined;
  });
  const data = headDailyData(input(head('Mountain'), { rules }), MATRIX_DATE);
  expect(data.noLogwork.map((p) => p.personnelId)).toEqual([id('chi')]);
});

test('headDaily: Unit ai cũng có logwork thì Without Logwork rỗng', () => {
  const dataset = matrixDataset();
  dataset.logwork = [id('an'), id('binh'), id('chi')].map((p) => makeLogworkLine(p, '2026-12-08'));
  const doc = renderHeadDaily(headDailyData(input(head('Mountain'), { dataset }), MATRIX_DATE));
  expect(doc.sections.find((s) => s.heading === LABELS.headDaily.headings.noLogwork)).toMatchObject({
    kind: 'list',
    items: [],
    emptyText: LABELS.headDaily.emptyText.noLogwork,
  });
});

test('headDaily: sections đúng thứ tự, bỏ list Attendance cũ', () => {
  const H = LABELS.headDaily.headings;
  const doc = renderHeadDaily(headDailyData(input(head('Mountain')), MATRIX_DATE));
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([
    ['metrics', H.members],
    ['metrics', H.onTime],
    ['breakdown', H.status],
    ['ranking', H.late],
    ['list', H.absent],
    ['list', H.notCheckedOut],
    ['list', H.noLogwork],
    ['list', H.exceptions],
  ]);
});

test('headDaily: On-time Rate tính trên fact của Unit, kèm figure 5 ngày làm việc', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Mountain')), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === LABELS.headDaily.headings.onTime);
  if (section?.kind !== 'metrics') throw new Error('Thiếu mục On-time');
  // Mountain có 5 lượt In, chỉ lượt In sáng 08:20 của Chương muộn.
  const item = section.items[0]!;
  expect(item.label).toBe(LABELS.headDaily.metric.onTime);
  expect(item.value).toBe(LABELS.common.rateDetail({ numerator: 4, denominator: 5 }, '80.0%'));
  expect(item.figure).toMatchObject({ value: 0.8, max: 1 });
  expect(item.figure).not.toHaveProperty('tone');
  expect(item.figure?.trend?.map((t) => t.label)).toEqual(
    ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'].map((x) => formatDate(x as typeof MATRIX_DATE)),
  );
  // Trước GoLiveDate và ngày không có bản ghi In: chưa có tỷ lệ, nên không có vạch so sánh.
  expect(item.figure?.trend?.map((t) => t.value)).toEqual([null, null, null, null, 0.8]);
  expect(item.figure?.compare).toBeUndefined();
});

test('headDaily: cơ cấu người của Unit, mỗi người đúng một nhóm', () => {
  const data = headDailyData(input(head('Mountain')), MATRIX_DATE);
  // Nam, Bích đúng giờ (Bích nghỉ nửa ngày nhưng có In ca chiều); Chương có In sáng 08:20 nên là Late.
  expect(data.memberMix).toEqual({ onTime: 2, late: 1, leave: 0, missing: 0, open: 0 });
  const doc = renderHeadDaily(data);
  const section = doc.sections.find((s) => s.heading === LABELS.headDaily.headings.status);
  if (section?.kind !== 'breakdown') throw new Error('Thiếu mục Member Status');
  expect(section.rows).toEqual([{ label: formatDate(MATRIX_DATE), values: [2, 1, 0, 0], open: 0 }]);
  expect(section.openLabel).toBe(LABELS.charts.memberOpen);
  expect(section.parts.map((p) => p.label)).not.toContain(LABELS.charts.shiftParts.holiday);
});

test('headDaily: Late là ranking, phút giảm dần, chỉ người của Unit', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Mountain')), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === LABELS.headDaily.headings.late);
  expect(section).toMatchObject({
    kind: 'ranking',
    emptyText: LABELS.headDaily.emptyText.late,
    rows: [
      { label: PEOPLE.chi.fullName, value: 20, display: LABELS.charts.minutes(20), note: LABELS.charts.shiftNote('morning', false), tone: 'warning' },
    ],
  });
});

test('headDaily: Not Checked Out chỉ liệt kê tên', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Ocean')), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === LABELS.headDaily.headings.notCheckedOut);
  expect(section).toMatchObject({ kind: 'list', items: [{ text: PEOPLE.dung.fullName, approvalRequestId: null }] });
});

test('headDaily: Unit không còn ai chưa check-out thì emptyText', () => {
  const doc = renderHeadDaily(headDailyData(input(head('Mountain')), MATRIX_DATE));
  const section = doc.sections.find((s) => s.heading === LABELS.headDaily.headings.notCheckedOut);
  expect(section).toMatchObject({ kind: 'list', items: [], emptyText: LABELS.headDaily.emptyText.notCheckedOut });
});

test('headDaily: người nghỉ P cả ngày vào nhóm Leave, người chưa có mốc nào vào Not yet', () => {
  const dataset = matrixDataset();
  dataset.records = dataset.records.filter((r) => r.personnelId !== id('em'));
  const rules = matrixRules((i) =>
    i.employee.personnelId === id('em') && i.workDate === MATRIX_DATE ? scriptedDay(SHIFT.leaveP) : undefined,
  );
  const leave = headDailyData(input(head('Ocean'), { dataset, rules }), MATRIX_DATE);
  // Yến nghỉ cả ngày (Leave); Khánh có In (On time).
  expect(leave.memberMix).toEqual({ onTime: 1, late: 0, leave: 1, missing: 0, open: 0 });

  const rules2 = matrixRules((i) =>
    i.employee.personnelId === id('em') && i.workDate === MATRIX_DATE ? scriptedDay(SHIFT.open) : undefined,
  );
  const open = headDailyData(input(head('Ocean'), { dataset, rules: rules2 }), MATRIX_DATE);
  expect(open.memberMix).toEqual({ onTime: 1, late: 0, leave: 0, missing: 0, open: 1 });
});

test('headDaily: audience không phải Head thì ném lỗi rõ ràng', () => {
  expect(() => headDailyData(input({ role: 'Admin' }), MATRIX_DATE)).toThrow();
});

test('ceoDaily: 4 chỉ số đúng giá trị của ma trận', () => {
  const data = ceoDailyData(input({ role: 'CEO' }), MATRIX_DATE);
  expect(formatPercent(data.attendance.value)).toBe('60.0%');
  expect(data.attendance.openShifts).toBe(1);
  expect(formatPercent(data.onTime.value)).toBe('75.0%');
  expect(data.absence).toEqual({ shifts: 5, people: 4 }); // Bích P, Chương Ro, Yến Ro, Thắng KL
  const facts = buildFacts({
    dataset: matrixDataset(),
    dates: [MATRIX_DATE],
    ctx: MATRIX_CTX,
    rules: matrixRules(),
    shifts: SHIFTS,
  });
  expect(data.exceptions).toBe(violationsOf(facts).length);
  expect(data.exceptions).toBe(0); // ca Ro của Chương và Yến không phải vi phạm (ADR 0001)

  const doc = renderCeoDaily(data);
  const json = JSON.stringify(doc);
  expect(json).toContain('60.0%');
  expect(json).toContain('75.0%');
});

test('ceoDaily: chỉ có khối tỷ lệ công ty, không có mục đơn chờ', () => {
  const doc = renderCeoDaily(ceoDailyData(input({ role: 'CEO' }), MATRIX_DATE));
  const M = LABELS.ceoDaily.metric;
  expect(doc.sections.map((s) => [s.kind, s.heading])).toEqual([['metrics', LABELS.ceoDaily.headings.kpi]]);
  const kpi = doc.sections[0];
  expect(kpi?.kind === 'metrics' && kpi.items.map((i) => i.label)).toEqual([M.attendance, M.onTime, M.absence, M.exceptions]);
});

test('ceoDaily: không chứa tên nhân viên', () => {
  const json = JSON.stringify(renderCeoDaily(ceoDailyData(input({ role: 'CEO' }), MATRIX_DATE)));
  for (const e of world().employees) {
    expect(json).not.toContain(e.fullName);
    expect(json).not.toContain(e.personnelId);
  }
});
