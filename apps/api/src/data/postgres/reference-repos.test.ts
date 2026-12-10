import { expect, test } from 'vitest';
import { employee } from '../testing/repo-contract.js';
import { parseLocalDate } from '../../shared/time.js';
import { openTestDatabase } from '../testing/pglite.js';
import { PgEmployeeRepo, PgHolidayRepo, PgHrDataWriter, PgLeaveRepo, PgSwapWorkdayRepo } from './reference-repos.js';

const d = parseLocalDate;

async function setup() {
  const db = await openTestDatabase();
  return {
    writer: new PgHrDataWriter(db),
    employees: new PgEmployeeRepo(db),
    leaves: new PgLeaveRepo(db),
    holidays: new PgHolidayRepo(db),
    swapWorkdays: new PgSwapWorkdayRepo(db),
  };
}

test('upsertEmployee hai lần cùng personnelId không nhân đôi và ghi đè cột', async () => {
  const { writer, employees } = await setup();
  const first = await writer.upsertEmployee(employee);
  const second = await writer.upsertEmployee({ ...employee, fullName: 'Tên mới', unit: null, active: false });
  expect(second.id).toBe(first.id);
  expect(await employees.list()).toEqual([{ ...employee, id: first.id, fullName: 'Tên mới', unit: null, active: false }]);
});

test('email đã thuộc người khác thì ném lỗi, so không phân biệt hoa thường', async () => {
  const { writer, employees } = await setup();
  await writer.upsertEmployee(employee);
  await expect(
    writer.upsertEmployee({ ...employee, personnelId: 'TNM002', email: 'A@Tenomad.com' }),
  ).rejects.toThrow('Email đã thuộc về TNM001');
  expect(await employees.list()).toHaveLength(1);
});

test('upsertEmployee ghi đè tên ngắn; tên ngắn đã thuộc người khác thì ném lỗi, so không phân biệt hoa thường', async () => {
  const { writer, employees } = await setup();
  await writer.upsertEmployee({ ...employee, shortName: 'TrisJr' });
  const renamed = await writer.upsertEmployee({ ...employee, shortName: 'Tris2' });
  expect(renamed.shortName).toBe('Tris2');
  await expect(
    writer.upsertEmployee({ ...employee, personnelId: 'TNM002', email: 'b@tenomad.com', shortName: 'tris2' }),
  ).rejects.toThrow('Tên ngắn đã thuộc về TNM001');
  expect((await employees.list()).map((e) => e.shortName)).toEqual(['Tris2']);
});

test('addLeave hai lần cùng một dòng trả bản đã có', async () => {
  const { writer, leaves } = await setup();
  const l = { personnelId: 'TNM001', date: d('2026-12-07'), type: 'P' as const, half: 'MORNING' as const };
  const a = await writer.addLeave(l);
  const b = await writer.addLeave(l);
  expect(b).toEqual(a);
  expect(await leaves.listInRange(d('2026-12-07'), d('2026-12-07'))).toEqual([a]);
});

test('addHoliday trùng ngày thì đổi tên', async () => {
  const { writer, holidays } = await setup();
  const a = await writer.addHoliday({ date: d('2027-01-01'), name: 'Tết' });
  const b = await writer.addHoliday({ date: d('2027-01-01'), name: 'Tết Dương lịch' });
  expect(b).toEqual({ ...a, name: 'Tết Dương lịch' });
  expect(await holidays.listInRange(d('2027-01-01'), d('2027-01-01'))).toEqual([b]);
});

test('addHoliday vào ngày đã là Ngày làm thay thì ném lỗi, không ghi (như API Ngày lễ)', async () => {
  const { writer, holidays, swapWorkdays } = await setup();
  await swapWorkdays.addDate(d('2027-01-09'), 'Làm bù');
  await expect(writer.addHoliday({ date: d('2027-01-09'), name: 'Nghỉ bù' })).rejects.toThrow(
    'Ngày 09/01/2027 đã là Ngày làm thay',
  );
  expect(await holidays.listInRange(d('2027-01-09'), d('2027-01-09'))).toEqual([]);
});

test('removeLeave và removeHoliday xóa đúng dòng, lần hai trả false', async () => {
  const { writer, leaves, holidays } = await setup();
  const keep = { personnelId: 'TNM001', date: d('2026-12-07'), type: 'P' as const, half: 'AFTERNOON' as const };
  const gone = { ...keep, half: 'MORNING' as const };
  const kept = await writer.addLeave(keep);
  await writer.addLeave(gone);
  expect(await writer.removeLeave(gone)).toBe(true);
  expect(await writer.removeLeave(gone)).toBe(false);
  expect(await leaves.listInRange(d('2026-12-07'), d('2026-12-07'))).toEqual([kept]);

  const other = await writer.addHoliday({ date: d('2027-01-02'), name: 'Nghỉ bù' });
  await writer.addHoliday({ date: d('2027-01-01'), name: 'Tết' });
  expect(await writer.removeHoliday(d('2027-01-01'))).toBe(true);
  expect(await writer.removeHoliday(d('2027-01-01'))).toBe(false);
  expect(await holidays.listInRange(d('2027-01-01'), d('2027-01-02'))).toEqual([other]);
});
