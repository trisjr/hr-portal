import { isCounted, type Employee } from '../../shared/model/employee.js';
import { sameUnit, type Unit } from '../../shared/model/unit.js';
import { addDays, isoWeekOf, mondayOfIsoWeek, type LocalDate } from '../../shared/time.js';
import type { DayFact, PersonRef } from '../facts.js';

export interface PersonnelChange {
  joined: PersonRef[];
  left: PersonRef[];
  transferred: { person: PersonRef; from: Unit | null; to: Unit | null }[];
}

const refOf = (e: Employee): PersonRef => ({
  personnelId: e.personnelId,
  fullName: e.fullName,
  unit: e.unit,
});

/**
 * Biến động nhân sự của tuần. `weekDates` là thứ 2 đến thứ 6 cộng Ngày làm thay; vào làm hoặc nghỉ việc tính tới
 * hết chủ nhật. Chuyển Unit: `unit` của cùng một người khác nhau giữa các ngày của tuần.
 */
export function personnelChanges(
  facts: DayFact[],
  employees: Employee[],
  weekDates: LocalDate[],
): PersonnelChange {
  const first = weekDates[0];
  const last = weekDates[weekDates.length - 1];
  if (first === undefined || last === undefined) return { joined: [], left: [], transferred: [] };
  // Ngày cuối là Ngày làm thay Thứ 7 thì `last + 2` sang tuần sau: không vượt chủ nhật của tuần.
  const weekEnd = addDays(mondayOfIsoWeek(isoWeekOf(first)), 6);
  const sunday = addDays(last, 2) < weekEnd ? addDays(last, 2) : weekEnd;
  const counted = employees.filter(isCounted);

  const byPerson = new Map<string, DayFact[]>();
  for (const f of facts) {
    const list = byPerson.get(f.personnelId);
    if (list) list.push(f);
    else byPerson.set(f.personnelId, [f]);
  }
  const transferred: PersonnelChange['transferred'] = [];
  for (const list of byPerson.values()) {
    const days = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const from = days[0]!.unit;
    const to = days[days.length - 1]!.unit;
    if (!sameUnit(from, to)) {
      transferred.push({
        person: { personnelId: days[0]!.personnelId, fullName: days[0]!.fullName, unit: to },
        from,
        to,
      });
    }
  }

  return {
    joined: counted.filter((e) => e.startDate >= first && e.startDate <= sunday).map(refOf),
    left: counted.filter((e) => e.endDate !== null && e.endDate >= first && e.endDate <= sunday).map(refOf),
    transferred,
  };
}
