import { expect, test } from 'vitest';
import { parseLocalDate } from '../../shared/time.js';
import { PgEmployeeRepo, PgHolidayRepo, PgHrDataWriter, PgLeaveRepo, PgSwapWorkdayRepo } from '../postgres/reference-repos.js';
import { openTestDatabase } from '../testing/pglite.js';
import { employee } from '../testing/repo-contract.js';
import { applyHrImport, swapWorkdayClash, type HrImport } from './hr-import.js';

const d = parseLocalDate;
const ALL = [d('2000-01-01'), d('2099-12-31')] as const;

async function setup() {
  const db = await openTestDatabase();
  const swapWorkdays = new PgSwapWorkdayRepo(db);
  await swapWorkdays.addDate(d('2027-02-20'), 'Làm bù Tết');
  return {
    writer: new PgHrDataWriter(db),
    swapWorkdays,
    employees: new PgEmployeeRepo(db),
    leaves: new PgLeaveRepo(db),
    holidays: new PgHolidayRepo(db),
  };
}

const input = (holidays: HrImport['holidays']): HrImport => ({
  employees: [employee],
  leaves: [{ personnelId: employee.personnelId, date: d('2027-02-19'), type: 'P', half: 'FULL_DAY' }],
  holidays,
  deleteLeaves: [],
  deleteHolidays: [],
});

test('Ngày lễ trong file trùng Ngày làm thay: từ chối trước khi ghi, không ghi nhân viên, nghỉ phép hay Ngày lễ nào', async () => {
  const s = await setup();
  const result = await applyHrImport(
    s.writer,
    s.swapWorkdays,
    input([
      { date: d('2027-02-17'), name: 'Tết' },
      { date: d('2027-02-20'), name: 'Tết' },
    ]),
  );
  expect('refused' in result && result.refused).toContain('20/02/2027');
  expect(await s.employees.list()).toEqual([]);
  expect(await s.leaves.listInRange(...ALL)).toEqual([]);
  expect(await s.holidays.listInRange(...ALL)).toEqual([]);
});

test('không trùng: ghi đủ nhân viên, nghỉ phép, Ngày lễ', async () => {
  const s = await setup();
  const result = await applyHrImport(s.writer, s.swapWorkdays, input([{ date: d('2027-02-17'), name: 'Tết' }]));
  expect(result).toEqual({ leavesRemoved: 0, holidaysRemoved: 0, warnings: [] });
  expect((await s.employees.list()).map((e) => e.personnelId)).toEqual([employee.personnelId]);
  expect((await s.leaves.listInRange(...ALL)).map((l) => l.date)).toEqual(['2027-02-19']);
  expect((await s.holidays.listInRange(...ALL)).map((h) => h.date)).toEqual(['2027-02-17']);
});

test('swapWorkdayClash chỉ đọc, nên chạy thử gọi được: liệt kê ngày trùng, không trùng thì null', async () => {
  const s = await setup();
  expect(await swapWorkdayClash([{ date: d('2027-02-20') }, { date: d('2027-02-21') }], s.swapWorkdays)).toContain('20/02/2027');
  expect(await swapWorkdayClash([{ date: d('2027-02-21') }], s.swapWorkdays)).toBeNull();
  expect(await swapWorkdayClash([], s.swapWorkdays)).toBeNull();
});
