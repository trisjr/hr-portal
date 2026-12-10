/**
 * UAT #16. Spec gốc mục III: "Admin gõ lệnh /xuatcong → Nhận file Excel 3 Sheet Bảng chấm công sau vài giây để bàn giao
 * cho HR nạp dữ liệu cuối."
 * Design: mục 12 (/xuatcong [MM/YYYY], luôn tính lại từ dữ liệu hiện tại; lưu vào HR_Exports rồi gửi link; tên file
 * BangCong_<tháng>_<giờ tạo VN>.xlsx; 3 sheet Tong_Hop_Cong, Chi_Tiet_Thang, Nhat_Ky_Dieu_Chinh; mỗi ô Chi_Tiet_Thang đúng
 * 1 mã; ngày trước GoLiveDate là —; cuối tuần trống; ca chờ là Chờ, không tính X cũng không tính Ro), mục 9 (/xuatcong chỉ
 * Admin, trả lời "Đang tạo…" ngay rồi gửi link), mục 7 (mã ca), mục 11 (người ngoài phạm vi). HR đã bỏ OT: file không có cột OT.
 * Plan P2 Q1: "sau vài giây" chốt là ≤ 15 giây cho 25 người × 1 tháng, đo bằng đồng hồ thật, trên bộ nhớ và trên Postgres (PGlite)
 * (số đo ghi ở tests/uat/README.md).
 * Spec khác design: file chốt tự động là bản nháp (design 13 #2); cột KL và Công bị trừ tách nhau, tên và thứ tự cột chờ
 * file HR (E5). Dùng `rescanLeaves` thật qua `createHarness`.
 */
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { expectView } from '../../src/bot/testing/views.js';
import { createHarness } from '../../src/jobs/testing/harness.js';
import { parseLocalDate } from '../../src/shared/time.js';
import { detailOf, readWorkbook, SHEETS, SiteSim, summaryOf } from './support.js';
import {
  ADMIN,
  EXPORT_AT,
  GO_LIVE,
  PROXY_LOG,
  SAMPLE_HOLIDAYS,
  SAMPLE_LEAVES,
  SAMPLE_REQUESTS,
  sampleEmployees,
  sampleRecords,
} from './sample-month.js';
import { xuatcongOnPostgres } from './xuatcong-postgres.js';

const FILE = 'BangCong_2026-12_20270104-090000.xlsx';
const LIMIT_MS = 15_000;
const CODES = new Set(['X', 'P', 'Ô', 'KL', 'L', 'Ro', 'Pending', '—']);
/** 25 người phải chấm công: không có CEO (AttendanceRequired = Không) và người Active = Không thiếu EndDate. */
const IN_SCOPE = sampleEmployees()
  .filter((e) => e.attendanceRequired && !(!e.active && e.endDate === null))
  .map((e) => e.personnelId);

async function sampleHarness() {
  const h = createHarness({ now: EXPORT_AT, goLiveDate: GO_LIVE, employees: sampleEmployees() });
  h.repos.leaves.seed(SAMPLE_LEAVES);
  h.repos.holidays.seed(SAMPLE_HOLIDAYS);
  for (const r of sampleRecords(h.people)) await h.repos.attendance.mutate(r.recordId, () => r);
  for (const r of SAMPLE_REQUESTS) {
    await h.repos.requests.create(r);
    await h.repos.requests.mutate(r.requestId, () => r);
  }
  await h.repos.logs.append([PROXY_LOG]);
  return h;
}

describe('UAT #16: xuất công 25 người × tháng 12/2026', () => {
  it('Admin nhận link file trong ≤ 15 giây (đồng hồ thật); file lưu trong HR_Exports đúng tên', async () => {
    const h = await sampleHarness();
    expect(IN_SCOPE).toHaveLength(25);
    const sim = new SiteSim(h);

    const started = performance.now();
    const result = await sim.exportMonth(ADMIN, '12/2026');
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThanOrEqual(LIMIT_MS);
    expect(expectView(result, 'exportReady')).toEqual({ kind: 'exportReady', month: '12/2026', url: `memory://HR_Exports/${FILE}` });
    expect([...h.exportStore.files.keys()]).toEqual([FILE]);
  });

  it('file đủ 3 sheet; Chi_Tiet_Thang có đúng 25 người, mỗi ô 1 mã, ngày 01–06 (trước GoLiveDate) là —, cuối tuần trống', async () => {
    const h = await sampleHarness();
    await new SiteSim(h).exportMonth(ADMIN, '12/2026');
    const wb = await readWorkbook(h.exportStore.files.get(FILE)!);

    expect(wb.worksheets.map((w) => w.name)).toEqual([...SHEETS]);
    // HR đã bỏ OT: không sheet nào có cột OT.
    for (const ws of wb.worksheets) {
      const headers: string[] = [];
      ws.getRow(1).eachCell((c) => headers.push(c.text));
      expect(headers.filter((h) => /\bOT\b|overtime/i.test(h)), ws.name).toEqual([]);
    }
    const detail = wb.getWorksheet('Monthly_Detail')!;
    const ids: unknown[] = [];
    for (let r = 2; r <= detail.rowCount; r++) ids.push(detail.getRow(r).getCell(1).value);
    expect(ids.sort()).toEqual([...IN_SCOPE].sort());

    for (const pid of IN_SCOPE) {
      const cells = detailOf(wb, pid, 31);
      expect(Object.keys(cells)).toHaveLength(62);
      for (const [key, value] of Object.entries(cells)) {
        if (value !== null) expect(CODES.has(value), `${pid} ${key} = ${value}`).toBe(true);
        const day = Number(key.slice(0, 2));
        if (day <= 6) expect(value, `${pid} ${key}`).toBe('—');
        // Thứ 7, CN từ 12/12 (sau GoLiveDate): ô trống, kể cả ngày có mốc.
        if ([12, 13, 19, 20, 26, 27].includes(day)) expect(value, `${pid} ${key}`).toBeNull();
      }
    }
  });

  it('ô của từng tình huống: lễ L, P, Ô nửa ngày, KL, Ro (cả ca thiếu Out ngày 31/12), Chờ (ân hạn chờ duyệt), vào/nghỉ giữa tháng là —', async () => {
    const h = await sampleHarness();
    await new SiteSim(h).exportMonth(ADMIN, '12/2026');
    const wb = await readWorkbook(h.exportStore.files.get(FILE)!);
    const cell = (pid: string, key: string) => detailOf(wb, pid, 31)[key];

    expect([cell('TNM101', '25-S'), cell('TNM101', '25-C')]).toEqual(['L', 'L']);
    expect([cell('TNM101', '07-S'), cell('TNM101', '07-C')]).toEqual(['X', 'X']);
    expect([cell('TNM104', '10-S'), cell('TNM104', '10-C')]).toEqual(['P', 'P']);
    expect([cell('TNM105', '11-S'), cell('TNM105', '11-C')]).toEqual(['Ô', 'X']);
    expect([cell('TNM106', '14-S'), cell('TNM106', '14-C')]).toEqual(['KL', 'KL']);
    expect([cell('TNM302', '15-S'), cell('TNM302', '15-C')]).toEqual(['Ro', 'Ro']);
    expect([cell('TNM204', '17-S'), cell('TNM204', '17-C')]).toEqual(['Pending', 'X']);
    expect([cell('TNM205', '31-S'), cell('TNM205', '31-C')]).toEqual(['X', 'Ro']);
    expect([cell('TNM406', '14-S'), cell('TNM406', '15-S')]).toEqual(['—', 'X']);
    expect([cell('TNM206', '18-C'), cell('TNM206', '21-S')]).toEqual(['X', '—']);
  });

  it('Tong_Hop_Cong: số công theo mã, Chờ không tính X, phút thiếu hụt, mốc cuối tuần và Out muộn không thêm gì; khối Ca chờ xử lý', async () => {
    const h = await sampleHarness();
    await new SiteSim(h).exportMonth(ADMIN, '12/2026');
    const wb = await readWorkbook(h.exportStore.files.get(FILE)!);
    // 18 ngày làm việc từ 07/12 tới 31/12, trừ ngày lễ 25/12.
    expect(summaryOf(wb, 'TNM101')).toMatchObject({ totalWork: 18, x: 18, l: 1, p: 0, ro: 0, shortfallMinutes: 0 });
    expect(summaryOf(wb, 'TNM104')).toMatchObject({ x: 17, p: 1 });
    expect(summaryOf(wb, 'TNM105')).toMatchObject({ x: 17.5, sick: 0.5 });
    expect(summaryOf(wb, 'TNM106')).toMatchObject({ x: 17, kl: 1 });
    expect(summaryOf(wb, 'TNM302')).toMatchObject({ x: 17, ro: 1 });
    expect(summaryOf(wb, 'TNM204')).toMatchObject({ x: 17.5, lateCount: 1, shortfallMinutes: 25 });
    expect(summaryOf(wb, 'TNM205')).toMatchObject({ x: 17.5 });
    expect(summaryOf(wb, 'TNM102')).toMatchObject({ lateCount: 1, shortfallMinutes: 20, deduction: 0 });
    expect(summaryOf(wb, 'TNM103')).toMatchObject({ lateCount: 1, shortfallMinutes: 40, deduction: 0 });
    expect(summaryOf(wb, 'TNM202')).toMatchObject({ x: 18, lateCount: 0, shortfallMinutes: 0 });
    expect(summaryOf(wb, 'TNM203')).toMatchObject({ x: 18, shortfallMinutes: 0, compensatedCount: 0 });
    expect(summaryOf(wb, 'TNM406')).toMatchObject({ x: 12, l: 1 });
    expect(summaryOf(wb, 'TNM206')).toMatchObject({ x: 10, l: 0 });

    const summary = wb.getWorksheet('Attendance_Summary')!;
    const texts: string[] = [];
    summary.eachRow((row) => texts.push(row.values ? JSON.stringify(row.values) : ''));
    const all = texts.join('\n');
    expect(all).toContain('Pending Shifts');
    expect(all).toContain('"Member Ocean 4","17/12/2026","Morning"');
    expect(all).not.toContain('"Member Ocean 5","31/12/2026","Afternoon"');

    const log = wb.getWorksheet('Adjustment_Log')!;
    const logText: string[] = [];
    log.eachRow((row) => logText.push(JSON.stringify(row.values)));
    expect(logText.join('\n')).toContain('ATT-20261221-TNM303');
    for (const r of SAMPLE_REQUESTS) expect(logText.join('\n')).toContain(r.requestId);
  });

  it('HR sửa HR_Leaves và HR_Holidays ngay trước /xuatcong: rescanLeaves thật làm mới cache, file phản ánh đúng trong ≤ 15 giây', async () => {
    const h = await sampleHarness();
    // Làm nóng cache và snapshot trước khi HR sửa SharePoint.
    await h.jobs.rescanLeaves();

    // HR thêm nghỉ phép P cả ngày cho TNM302 ngày 15/12 (trước đó là Ro) và thêm ngày lễ 24/12.
    h.repos.leaves.seed([{ personnelId: 'TNM302', date: parseLocalDate('2026-12-15'), type: 'P', half: 'FULL_DAY' }]);
    h.repos.holidays.seed([{ date: parseLocalDate('2026-12-24'), name: 'Nghỉ bổ sung' }]);

    const started = performance.now();
    const result = await new SiteSim(h).exportMonth(ADMIN, '12/2026');
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThanOrEqual(LIMIT_MS);
    expect(result.kind).toBe('view');
    const wb = await readWorkbook(h.exportStore.files.get(FILE)!);
    const cell = (pid: string, key: string) => detailOf(wb, pid, 31)[key];

    // TNM302 từ Ro thành P, cộng thêm ngày lễ 24/12 nên còn 16 ngày X và 2 ngày L. Tháng 12 đã chốt lúc 10:30 01/01
    // (ADR 0001) nên rescanLeaves không ghi lại bản ghi tháng 12; file vẫn tính lại từ dữ liệu hiện tại.
    expect([cell('TNM302', '15-S'), cell('TNM302', '15-C')]).toEqual(['P', 'P']);
    expect(summaryOf(wb, 'TNM302')).toMatchObject({ totalWork: 16, x: 16, p: 1, l: 2, ro: 0 });

    // Ngày lễ mới 24/12: người đang làm thành L, người đã nghỉ trước 24/12 (TNM206, endDate 18/12) vẫn là —.
    expect([cell('TNM101', '24-S'), cell('TNM101', '24-C')]).toEqual(['L', 'L']);
    expect([cell('TNM406', '24-S'), cell('TNM406', '24-C')]).toEqual(['L', 'L']);
    expect([cell('TNM206', '24-S'), cell('TNM206', '24-C')]).toEqual(['—', '—']);
    expect(summaryOf(wb, 'TNM101')).toMatchObject({ totalWork: 17, x: 17, l: 2 });
  });

  it('một lần /xuatcong trên Postgres, cùng dữ liệu: file lưu trong exports/ đúng tên, trong ≤ 15 giây (README)', async () => {
    const { result, records, elapsedMs, exportReader } = await xuatcongOnPostgres();

    expect(expectView(result, 'exportReady').month).toBe('12/2026');
    expect(await exportReader.read(FILE)).not.toBeNull();
    expect(records.length).toBeGreaterThan(400);
    expect(elapsedMs).toBeLessThanOrEqual(LIMIT_MS);
  });

  it.skip('cần E5: tên và thứ tự cột của 3 sheet khớp file bảng công HR đang dùng', () => {});});
