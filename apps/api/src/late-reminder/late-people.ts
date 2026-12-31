// Ai được nhắc đi muộn trong một khoảng ngày: Mail nhắc đi muộn (tháng) và Tin nhắc đi muộn (tuần) dùng chung quy tắc này.
import type { BotDeps } from '../bot/deps.js';
import { lateCheckIns } from '../domain/late-check-ins.js';
import { loadCalendar } from '../shared/calendar.js';
import type { Employee } from '../shared/model/employee.js';
import type { LateCheckIn } from '../shared/model/late-reminder.js';
import type { LocalDate } from '../shared/time.js';

export type LatePeopleDeps = Pick<
  BotDeps,
  'clock' | 'config' | 'employees' | 'attendance' | 'requests' | 'leaves' | 'holidays' | 'swapWorkdays'
>;

export interface LatePerson {
  employee: Employee;
  /** Mọi lần In muộn từ 1 phút trong khoảng, theo ngày rồi theo ca. */
  lines: LateCheckIn[];
}

/**
 * Người `Active` phải chấm công có ít nhất một ca In muộn quá khung đúng giờ (`onTimeWindowMinutes`) trong
 * [`from`, `to`], kèm mọi lần In muộn của họ trong khoảng đó, sắp theo mã nhân viên.
 */
export async function latePeople(deps: LatePeopleDeps, from: LocalDate, to: LocalDate): Promise<LatePerson[]> {
  const { shifts, goLiveDate } = deps.config;
  const [employees, records, requests, leaves, calendar] = await Promise.all([
    deps.employees.list(),
    deps.attendance.listInRange(from, to),
    deps.requests.listInRange(from, to),
    deps.leaves.listInRange(from, to),
    loadCalendar(deps, from, to),
  ]);
  const now = deps.clock.now();
  records.sort((a, b) => a.workDate.localeCompare(b.workDate));

  const linesOf = (employee: Employee): LateCheckIn[] => {
    const mine = (item: { personnelId: string }) => item.personnelId === employee.personnelId;
    return records.filter(mine).flatMap((record) => {
      const { workDate } = record;
      return lateCheckIns({
        now,
        workDate,
        goLiveDate,
        employee,
        record,
        leaves: leaves.filter((l) => mine(l) && l.date === workDate),
        calendar,
        requests: requests.filter((r) => mine(r) && r.workDate === workDate),
        shifts,
      });
    });
  };

  return employees
    .filter((e) => e.active)
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId))
    .map((employee) => ({ employee, lines: linesOf(employee) }))
    .filter(({ lines }) => lines.some((l) => l.lateMinutes > shifts.onTimeWindowMinutes));
}
