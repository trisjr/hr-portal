import type { MyMonthDayDto, MyMonthPunchDto, MyMonthShiftDto } from '@hr-portal/contract';
import { slotOf } from '../bot/punches.js';
import { cellKey } from '../export/columns.js';
import type { ShiftFact } from '../reports/facts.js';
import { punchNoteOf, type AttendanceRecord, type PunchSlot } from '../shared/model/attendance.js';
import type { MyMonthContext } from './context.js';
import { decisionsOf } from './decisions.js';

function punchDto(record: AttendanceRecord | undefined, slot: PunchSlot): MyMonthPunchDto {
  return {
    time: record?.[slot]?.toISOString() ?? null,
    proxyPunch: record?.punchOrigins[slot]?.trigger === 'proxy',
    note: punchNoteOf(record, slot),
  };
}

/**
 * Các ngày bảng công có mã hoặc ca `Pending`, mới nhất trước. Ngày ngoài thời gian làm việc, trước `GoLiveDate`, cuối tuần
 * thường và ngày chưa tới thì không.
 */
export function daysBlock(c: MyMonthContext): MyMonthDayDto[] {
  const cells = c.monthRows.detail[0]?.cells ?? {};
  const records = new Map(
    c.dataset.records.filter((r) => r.personnelId === c.employee.personnelId).map((r) => [r.workDate, r]),
  );
  const days: MyMonthDayDto[] = [];
  for (const fact of c.facts) {
    const record = records.get(fact.date);
    const shiftDto = (shift: ShiftFact): MyMonthShiftDto | null => {
      const code = cells[cellKey(Number(fact.date.slice(8)), shift.shift)]?.code ?? null;
      if (code === null || code === '—') return null;
      // Ca nghỉ phép không có phút muộn nào để tính, dù có mốc In; `earlyMinutes` của ca đó vốn đã là 0.
      const onLeave = code === 'P' || code === 'Ô' || code === 'KL';
      return {
        code: code === 'Pending' ? 'PENDING' : code,
        lateMinutes: onLeave ? 0 : shift.lateMinutes,
        earlyMinutes: shift.earlyMinutes,
        in: punchDto(record, slotOf('CHECK_IN', shift.shift)),
        out: punchDto(record, slotOf('CHECK_OUT', shift.shift)),
      };
    };
    const morning = shiftDto(fact.shifts[0]);
    const afternoon = shiftDto(fact.shifts[1]);
    if (morning === null || afternoon === null) continue;
    days.push({
      date: fact.date,
      shifts: { MORNING: morning, AFTERNOON: afternoon },
      shortfallMinutes: fact.shortfallMinutes,
      decisions: decisionsOf(fact, c.dataset.logs),
    });
  }
  return days.reverse();
}
