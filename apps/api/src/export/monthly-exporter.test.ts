import ExcelJS from 'exceljs';
import { expect, test } from 'vitest';
import { FakeClock } from '../shared/fakes/fake-clock.js';
import { InMemoryExportStore } from '../shared/fakes/in-memory-export-store.js';
import { createInMemoryRepos } from '../shared/fakes/in-memory-repos.js';
import type { ExportStore } from '../shared/ports/export-store.js';
import { parseLocalDate as d } from '../shared/time.js';
import { createReportDatasetLoader } from '../reports/dataset-loader.js';
import { PEOPLE, world } from '../reports/testing/fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';
import { SHIFT, scriptedDay, scriptedRules } from '../reports/testing/scripted-rules.js';
import { SHEET_NAMES, detailColumns } from './columns.js';
import { exportFileName } from './file-name.js';
import { createMonthlyExporter } from './monthly-exporter.js';

const DEC = { year: 2026, month: 12 };
const GO_LIVE = d('2026-12-07');
const T1 = new Date('2027-01-04T03:30:00Z'); // 10:30:00 giờ VN
const T2 = new Date('2027-01-04T03:35:00Z'); // 10:35:00 giờ VN
const an = PEOPLE.an.personnelId;

function setup(store: ExportStore = new InMemoryExportStore()) {
  const repos = createInMemoryRepos(new FakeClock(T1));
  repos.employees.seed(world().employees);
  // Có dòng nghỉ phép của An thì ngày 08/12 ca sáng là P.
  const rules = scriptedRules((input) =>
    input.employee.personnelId === an && input.workDate === d('2026-12-08') && input.leaves.length > 0
      ? scriptedDay(SHIFT.leaveP, SHIFT.onTime)
      : undefined,
  );
  const exporter = createMonthlyExporter({
    loader: createReportDatasetLoader(repos),
    rules,
    shifts: SHIFTS,
    goLiveDate: GO_LIVE,
    store,
  });
  return { repos, exporter, store };
}

async function cellOf(bytes: Uint8Array, personnelId: string, header: string): Promise<unknown> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet(SHEET_NAMES.detail)!;
  const col = detailColumns(31).findIndex((c) => c.header === header) + 1;
  for (let r = 2; r <= sheet.rowCount; r++) {
    if (sheet.getCell(r, 1).value === personnelId) return sheet.getCell(r, col).value;
  }
  throw new Error(`Không có dòng của ${personnelId}`);
}

test('exportFileName: 2027-01-04T03:30:00Z cho 12/2026 ra BangCong_2026-12_20270104-103000.xlsx', () => {
  expect(exportFileName(DEC, T1)).toBe('BangCong_2026-12_20270104-103000.xlsx');
  // Nửa đêm giờ VN: 17:00Z đã sang ngày kế tiếp.
  expect(exportFileName({ year: 2026, month: 11 }, new Date('2026-12-31T17:00:05Z'))).toBe(
    'BangCong_2026-11_20270101-000005.xlsx',
  );
});

test('exporter: file lưu vào store, url khớp', async () => {
  const store = new InMemoryExportStore();
  const { exporter } = setup(store);
  const result = await exporter.export(DEC, T1);
  expect(result.fileName).toBe('BangCong_2026-12_20270104-103000.xlsx');
  expect([...store.files.keys()]).toEqual([result.fileName]);
  expect(result.url).toBe(`memory://HR_Exports/${result.fileName}`);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(store.files.get(result.fileName)!) as unknown as ExcelJS.Buffer);
  expect(workbook.worksheets.map((w) => w.name)).toEqual(Object.values(SHEET_NAMES));
});

test('exporter: chạy lại sau khi HR sửa nghỉ phép ra file thứ hai khác nội dung', async () => {
  const store = new InMemoryExportStore();
  const { repos, exporter } = setup(store);
  const first = await exporter.export(DEC, T1);
  expect(await cellOf(store.files.get(first.fileName)!, an, '08 AM')).toBe('X');

  // HR nhập nghỉ phép muộn rồi chạy lại: tính từ dữ liệu hiện tại.
  repos.leaves.seed([{ personnelId: an, date: d('2026-12-08'), type: 'P', half: 'MORNING' }]);
  const second = await exporter.export(DEC, T2);
  expect(store.files.size).toBe(2);
  expect(second.fileName).not.toBe(first.fileName);
  expect(second.url).not.toBe(first.url);
  expect(await cellOf(store.files.get(second.fileName)!, an, '08 AM')).toBe('P');
  // Bản cũ vẫn giữ nguyên.
  expect(await cellOf(store.files.get(first.fileName)!, an, '08 AM')).toBe('X');
});

test('exporter: đơn duyệt muộn sau cuối tháng vẫn vào Nhat_Ky_Dieu_Chinh', async () => {
  const store = new InMemoryExportStore();
  const { repos, exporter } = setup(store);
  await repos.logs.append([
    {
      at: new Date('2027-01-03T04:00:00Z'), // sửa sau cuối tháng
      actor: PEOPLE.giang.personnelId,
      subject: an,
      source: 'ADMIN_PROXY',
      recordId: 'ATT-20261231-TNM001', // bản ghi của tháng 12
      field: 'OutAfternoon',
      oldValue: null,
      newValue: '17:30',
      reason: 'Quên bấm',
    },
  ]);
  const { fileName } = await exporter.export(DEC, T1);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(store.files.get(fileName)!) as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet(SHEET_NAMES.log)!;
  expect(sheet.getCell(2, 5).value).toBe('ATT-20261231-TNM001');
});

test('exporter: store ném lỗi trùng tên thì exporter ném lại', async () => {
  const store: ExportStore = { save: () => Promise.reject(new Error('trùng tên')) };
  const { exporter } = setup(store);
  await expect(exporter.export(DEC, T1)).rejects.toThrow('trùng tên');
});

test('exporter: đọc dữ liệu trong cửa sổ của tháng', async () => {
  const windows: [string, string][] = [];
  const repos = createInMemoryRepos(new FakeClock(T1));
  const inner = createReportDatasetLoader(repos);
  const exporter = createMonthlyExporter({
    loader: {
      load: (from, to) => {
        windows.push([from, to]);
        return inner.load(from, to);
      },
    },
    rules: scriptedRules(),
    shifts: SHIFTS,
    goLiveDate: GO_LIVE,
    store: new InMemoryExportStore(),
  });
  await exporter.export(DEC, T1);
  expect(windows).toEqual([['2026-12-01', '2027-01-31']]);
});
