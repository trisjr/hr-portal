import type { LateReminderMonthDto, LateReminderPreviewDto } from '@hr-portal/contract';
import { firstDayOf, lastDayOf } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import { latePeople } from '../late-reminder/late-people.js';
import { renderLateReminderMail } from '../late-reminder/mail.js';
import { nextWorkingDay } from '../shared/calendar.js';
import { formatDate } from '../shared/format.js';
import type { Employee } from '../shared/model/employee.js';
import { sameUnit } from '../shared/model/unit.js';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

const NO_EMPLOYEE = 'Employee not found.';
const NOT_REMINDED = 'Late reminders only go to active employees who must check in.';

/** Người được CC Mail nhắc đi muộn: Head `Active` của Unit hiện tại. Head của chính Unit đó và người không có Unit thì không có. */
function ccOf(person: Employee, employees: Employee[]): Employee[] {
  if (person.unit === null || person.role === 'Head') return [];
  return employees.filter((e) => e.active && e.role === 'Head' && sameUnit(e.unit, person.unit));
}

const contactOf = ({ fullName, email }: Employee) => ({ fullName, email });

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
      cc: ccOf(employee, employees).map(contactOf),
      graceWaiting: lines.some((l) => l.grace === 'pending'),
      lines: lines.map((l) => ({ ...l, checkIn: l.checkIn.toISOString() })),
    })),
  };
}

/** Mail nhắc đi muộn tháng `month` của `personnelId` nếu gửi hôm nay, hoặc lý do người đó không có mail. */
export async function lateReminderPreview(
  deps: SiteDeps,
  month: MonthRef,
  personnelId: string,
): Promise<{ kind: 'ok'; value: LateReminderPreviewDto } | { kind: 'none'; reason: string }> {
  const { shifts } = deps.config;
  const [first, last] = [firstDayOf(month), lastDayOf(month)];
  const monthLabel = formatDate(first).slice(3);
  const [people, employees] = await Promise.all([latePeople(deps, first, last), deps.employees.list()]);

  const employee = employees.find((e) => e.personnelId === personnelId);
  if (employee === undefined) return { kind: 'none', reason: NO_EMPLOYEE };
  if (!employee.active || !employee.attendanceRequired) return { kind: 'none', reason: NOT_REMINDED };
  const person = people.find((p) => p.employee.personnelId === personnelId);
  if (person === undefined) {
    return { kind: 'none', reason: `${employee.fullName} has no shift more than ${shifts.onTimeWindowMinutes} minutes late in ${monthLabel}.` };
  }

  const today = localDateOf(deps.clock.now());
  const mail = renderLateReminderMail({
    fullName: employee.fullName,
    month: monthLabel,
    asOf: today <= last ? today : null,
    lines: person.lines,
    shifts,
    replyBy: await nextWorkingDay(deps, today),
  });
  return { kind: 'ok', value: { to: contactOf(employee), cc: ccOf(employee, employees).map(contactOf), ...mail } };
}
