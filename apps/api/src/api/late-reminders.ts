import type { LateReminderMonthDto } from '@hr-portal/contract';
import { firstDayOf, lastDayOf } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import { latePeople } from '../late-reminder/late-people.js';
import type { Employee } from '../shared/model/employee.js';
import { sameUnit } from '../shared/model/unit.js';
import type { SiteDeps } from '../site/deps.js';

/** Người được CC Mail nhắc đi muộn: Head `Active` của Unit hiện tại. Head của chính Unit đó và người không có Unit thì không có. */
function ccOf(person: Employee, employees: Employee[]): Employee[] {
  if (person.unit === null || person.role === 'Head') return [];
  return employees.filter((e) => e.active && e.role === 'Head' && sameUnit(e.unit, person.unit));
}

/** Trang Late reminders của tháng `month`. */
export async function lateReminderMonth(deps: SiteDeps, month: MonthRef): Promise<LateReminderMonthDto> {
  const first = firstDayOf(month);
  const [people, employees] = await Promise.all([latePeople(deps, first, lastDayOf(month)), deps.employees.list()]);
  return {
    month: first.slice(0, 7),
    onTimeWindowMinutes: deps.config.shifts.onTimeWindowMinutes,
    people: people.map(({ employee, lines }) => ({
      personnelId: employee.personnelId,
      fullName: employee.fullName,
      unit: employee.unit?.name ?? null,
      email: employee.email,
      cc: ccOf(employee, employees).map(({ fullName, email }) => ({ fullName, email })),
      graceWaiting: lines.some((l) => l.grace === 'pending'),
      lines: lines.map((l) => ({ ...l, checkIn: l.checkIn.toISOString() })),
    })),
  };
}
