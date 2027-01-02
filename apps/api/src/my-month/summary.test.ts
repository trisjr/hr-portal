// Khối tóm tắt tháng của trang Công của tôi (#378): số phải bằng bảng công HR xuất cùng lúc.
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../bot/testing/fixtures.js';
import { ADMIN, HEAD, MEMBER } from '../overview/testing.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';
import { FULL_DAY, myMonthSetup, type MyMonthSetup } from './testing.js';

const PERSON = 'TNM001';

/** Dòng của `MEMBER` ở sheet tổng hợp và số ca trong khối "Pending Shifts" của file Admin xuất lúc này, theo tên cột. */
async function exported(s: MyMonthSetup, month = '2026-12') {
  const res = await s.app.request('/api/admin/export', {
    method: 'POST',
    headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json', Cookie: await sessionCookie(s.h.siteDeps, ADMIN) },
    body: JSON.stringify({ month }),
  });
  expect(res.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from([...s.h.exportStore.files.values()].at(-1)!) as unknown as ExcelJS.Buffer);
  const sheet = wb.getWorksheet('Attendance_Summary')!;
  const fullName = s.h.employee(PERSON).fullName;
  const row: Record<string, ExcelJS.CellValue> = {};
  let pendingShifts = 0;
  sheet.eachRow((r) => {
    if (r.getCell(1).text === PERSON) r.eachCell((cell, i) => (row[sheet.getRow(1).getCell(i).text] = cell.value));
    if (r.getCell(1).text === fullName) pendingShifts += 1;
  });
  return { row, pendingShifts };
}

/** `MEMBER` bấm In sáng 08:20 ngày `date` (muộn 20 phút) rồi gửi lý do: tạo đơn Ân hạn. */
async function askGrace(s: MyMonthSetup, date: string) {
  await s.punchDay(date, { inMorning: '08:20' });
  await s.act(MEMBER, { verb: 'lateReason', personnelId: PERSON, workDate: date, shift: 'MORNING', reason: 'Kẹt xe' });
}

test('mọi số bằng đúng bảng công xuất cùng lúc, gồm P, Ô, KL, L, Ro và ca Pending', async () => {
  const s = myMonthSetup('2026-12-01', '08:00', { goLiveDate: '2026-12-01' });
  s.h.repos.holidays.seed([{ date: parseLocalDate('2026-12-07'), name: 'Nghỉ bù' }]);
  s.h.repos.swapWorkdays.seed([{ date: parseLocalDate('2026-12-12'), name: 'Làm thay' }]);
  s.h.repos.leaves.seed([
    { personnelId: PERSON, date: parseLocalDate('2026-12-03'), type: 'P', half: 'FULL_DAY' },
    { personnelId: PERSON, date: parseLocalDate('2026-12-04'), type: 'Ô', half: 'MORNING' },
    { personnelId: PERSON, date: parseLocalDate('2026-12-08'), type: 'KL', half: 'FULL_DAY' },
  ]);
  await s.h.cache.refresh();
  await s.punchDay('2026-12-01', FULL_DAY);
  await s.punchDay('2026-12-02', { ...FULL_DAY, inMorning: '08:16' });
  await s.punchDay('2026-12-04', { inAfternoon: '13:30', outAfternoon: '17:00' }, { outAfternoon: 'Đón con' });
  // Ca sáng thiếu Out thành Ro: 40 phút muộn không vào lũy kế.
  await s.punchDay('2026-12-09', { inMorning: '08:40', inAfternoon: '13:30', outAfternoon: '17:30' });
  // Cả ngày vắng, Admin chưa quyết.
  await s.jumpTo('2026-12-10', '08:30');
  await s.jumpTo('2026-12-10', '14:00');
  // Muộn 20 phút, đơn Ân hạn còn chờ.
  await askGrace(s, '2026-12-11');
  await s.punchDay('2026-12-11', { outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' });
  await s.punchDay('2026-12-12', FULL_DAY);
  // Hôm nay: ca chiều còn mở.
  await s.punchDay('2026-12-14', { inMorning: '08:00', outMorning: '12:00' });

  const { summary, days } = await s.myMonth();
  expect(summary).toMatchObject({
    workdays: { X: 5, P: 1, 'Ô': 0.5, KL: 1, L: 1, Ro: 0.5 },
    pendingShifts: 4,
    monthlyShortfall: 66,
    monthlyDeduction: 0.25,
  });
  const { row, pendingShifts } = await exported(s);
  expect({ ...summary!.workdays }).toEqual({ X: row.X, P: row.P, 'Ô': row['Ô'], KL: row.KL, L: row.L, Ro: row.Ro });
  expect(summary).toMatchObject({ pendingShifts, monthlyShortfall: row['Monthly Shortfall (min)'], monthlyDeduction: row['Deducted Work'] });
  expect(days.reduce((sum, d) => sum + d.shortfallMinutes, 0)).toBe(summary!.monthlyShortfall);
});

test.each([
  { ins: ['08:00'], monthlyShortfall: 0, monthlyDeduction: 0, minutesToNextDeduction: 60 },
  { ins: ['08:59'], monthlyShortfall: 59, monthlyDeduction: 0, minutesToNextDeduction: 1 },
  { ins: ['09:00'], monthlyShortfall: 60, monthlyDeduction: 0.25, minutesToNextDeduction: 120 },
  { ins: ['10:00', '08:59'], monthlyShortfall: 179, monthlyDeduction: 0.25, minutesToNextDeduction: 1 },
  { ins: ['10:00', '09:00'], monthlyShortfall: 180, monthlyDeduction: 0.5, minutesToNextDeduction: 120 },
])('$monthlyShortfall phút thiếu hụt: trừ $monthlyDeduction công, còn $minutesToNextDeduction phút tới bậc sau; X không bị trừ', async ({ ins, ...expected }) => {
  const s = myMonthSetup('2026-12-07', '07:50');
  for (const [i, inMorning] of ins.entries()) await s.punchDay(`2026-12-0${7 + i}`, { ...FULL_DAY, inMorning });
  expect((await s.myMonth()).summary).toMatchObject({ ...expected, workdays: { X: ins.length } });
});

test('tháng trước còn số phút tới bậc sau tới 10:29 ngày 1; chốt lúc 10:30 thì không, các số khác giữ nguyên', async () => {
  const s = myMonthSetup('2026-12-31', '07:50');
  await s.punchDay('2026-12-31', { ...FULL_DAY, inMorning: '08:59' });
  s.h.clock.set(vn('2027-01-01', '10:29'));
  expect((await s.myMonth('2026-12')).summary).toMatchObject({ monthlyShortfall: 59, minutesToNextDeduction: 1 });
  s.h.clock.set(vn('2027-01-01', '10:30'));
  expect((await s.myMonth('2026-12')).summary).toMatchObject({ monthlyShortfall: 59, minutesToNextDeduction: null });
});

test('chưa có công (ngày 1 là ngày nghỉ): mọi số là 0, không lỗi; tháng trước ngày vào làm không có tóm tắt', async () => {
  const employees = FIXTURE_EMPLOYEES.map((e) => (e.personnelId === PERSON ? { ...e, startDate: parseLocalDate('2026-11-02') } : e));
  // 01/11/2026 là Chủ nhật, 02/11 là ngày vào làm.
  const s = myMonthSetup('2026-11-01', '09:00', { goLiveDate: '2026-10-01', employees });
  expect(await s.myMonth('2026-11')).toMatchObject({
    summary: {
      workdays: { X: 0, P: 0, 'Ô': 0, KL: 0, L: 0, Ro: 0 },
      pendingShifts: 0,
      monthlyShortfall: 0,
      monthlyDeduction: 0,
      minutesToNextDeduction: 60,
      weeklyGrace: 'AVAILABLE',
    },
    days: [],
  });
  expect(await s.myMonth('2026-10')).toMatchObject({ summary: null, days: [] });
});

describe('Ân hạn của tuần này', () => {
  const graceOf = async (s: MyMonthSetup, month = '2026-12', upn = MEMBER) => (await s.myMonth(month, upn)).summary!.weeklyGrace;

  /** Admin quyết đơn Ân hạn ngày `date` của `MEMBER` qua site. */
  async function decideGrace(s: MyMonthSetup, date: string, decision: 'approve' | 'pending' | 'reject') {
    const day = parseLocalDate(date);
    const request = (await s.h.repos.requests.listInRange(day, day)).find((r) => r.type === 'LATE_GRACE')!;
    await s.act(ADMIN, { verb: 'decide', requestId: request.requestId, decision, note: '', from: 'approval', version: String(request.version) });
  }

  test('chưa có đơn là còn; đơn mở hay Pending là đang chờ; được duyệt là đã dùng; sang tuần sau thì còn lại', async () => {
    const s = myMonthSetup('2026-12-07', '07:50');
    expect(await graceOf(s)).toBe('AVAILABLE');
    await askGrace(s, '2026-12-07');
    expect(await graceOf(s)).toBe('WAITING');
    await decideGrace(s, '2026-12-07', 'pending');
    expect(await graceOf(s)).toBe('WAITING');
    await decideGrace(s, '2026-12-07', 'approve');
    expect(await graceOf(s)).toBe('USED');
    s.h.clock.set(vn('2026-12-13', '23:59'));
    expect(await graceOf(s)).toBe('USED');
    s.h.clock.set(vn('2026-12-14', '00:00'));
    expect(await graceOf(s)).toBe('AVAILABLE');
  });

  test('đơn bị từ chối thì còn lại; đơn của người khác không tính', async () => {
    const s = myMonthSetup('2026-12-07', '07:50');
    await askGrace(s, '2026-12-07');
    expect(await graceOf(s, '2026-12', HEAD)).toBe('AVAILABLE');
    await decideGrace(s, '2026-12-07', 'reject');
    expect(await graceOf(s)).toBe('AVAILABLE');
  });

  test('tuần vắt hai tháng: đơn 30/12 vẫn tính cho 01/01; chỉ tháng này có trạng thái, kể cả khi tháng trước chưa chốt', async () => {
    const s = myMonthSetup('2026-12-30', '07:50');
    await askGrace(s, '2026-12-30');
    await decideGrace(s, '2026-12-30', 'approve');
    s.h.clock.set(vn('2027-01-01', '09:00'));
    expect(await graceOf(s, '2027-01')).toBe('USED');
    expect(await graceOf(s, '2026-12')).toBeNull();
  });
});
