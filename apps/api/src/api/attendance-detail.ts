import type {
  AttendanceDetailDto,
  AttendanceTableDayDto,
  AttendanceTableDto,
  AttendanceTableRowDto,
  PunchSlotDto,
} from '@hr-portal/contract';
import { mustPunch } from '../jobs/recipients.js';
import { isHoliday, loadCalendar } from '../shared/calendar.js';
import { punchNoteOf, recordIdOf, type AttendanceRecord } from '../shared/model/attendance.js';
import { hasAdminRights, type Employee } from '../shared/model/employee.js';
import { sameUnit, type Unit } from '../shared/model/unit.js';
import { addDays, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { deviceLabel, deviceSummary } from './device-label.js';
import { byPersonnelId } from './employees.js';

export const ATTENDANCE_DETAIL_FORBIDDEN = 'You do not have permission to view attendance details.';

const SLOTS: PunchSlotDto[] = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'];

export const BAD_RANGE = 'Date range must be from=YYYY-MM-DD&to=YYYY-MM-DD, from not after to, at most 7 days.';

/** Số ngày tối đa của một lượt xem bảng Attendance detail (tuần làm việc kèm cuối tuần). */
const MAX_RANGE_DAYS = 7;

/**
 * Unit người xem tra được trên trang Attendance detail (ADR 0007); `null` là không tra được gì (403). Admin và CEO
 * tra mọi Unit; Head chỉ Unit của mình. Một ngày có bản ghi thì xét Unit lưu trên bản ghi đó (người chuyển Unit vẫn để
 * lại các ngày cũ cho Head cũ); ngày chưa có bản ghi thì xét Unit hiện tại của người. Không dùng `canReadLogwork`.
 */
export function attendanceScope(viewer: Employee | null): ((unit: Unit | null) => boolean) | null {
  if (viewer !== null && hasAdminRights(viewer.role)) return () => true;
  if (viewer?.role === 'Head') {
    const own = viewer.unit;
    // Head không có Unit không tra được gì: danh sách rỗng, không phải 403.
    return (unit) => own !== null && sameUnit(unit, own);
  }
  return null;
}

/** Khoảng ngày [`from`, `to`] của `?from=&to=`; `null` khi thiếu, sai ngày, `from > to` hoặc dài quá 7 ngày. */
export function parseRange(from: string | undefined, to: string | undefined): { from: LocalDate; to: LocalDate } | null {
  try {
    const range = { from: parseLocalDate(from ?? ''), to: parseLocalDate(to ?? '') };
    return range.from <= range.to && range.to <= addDays(range.from, MAX_RANGE_DAYS - 1) ? range : null;
  } catch {
    return null;
  }
}

const EMPTY_PUNCH = { time: null, proxyPunch: false, hasPunchNote: false, device: null };

/** Ngày `date` nằm trong `StartDate`–`EndDate` của người đó (không xét `Active`: người đã nghỉ vẫn có các ngày cũ). */
const employedOn = (e: Employee | undefined, date: LocalDate): boolean =>
  e !== undefined && date >= e.startDate && (e.endDate === null || date <= e.endDate);

/** Ô của một ngày trong phạm vi: 4 mốc (giờ, chấm hộ, có ghi chú mốc, thiết bị rút gọn) và trạng thái 2 ca; không có bản ghi thì trống. */
function dayCell(date: LocalDate, r: AttendanceRecord | undefined, employed: boolean): AttendanceTableDayDto {
  const punch = (slot: PunchSlotDto) => {
    const time = r?.[slot] ?? null;
    if (time === null) return EMPTY_PUNCH;
    const origin = r?.punchOrigins[slot];
    return {
      time: time.toISOString(),
      proxyPunch: origin?.trigger === 'proxy',
      hasPunchNote: punchNoteOf(r, slot) !== null,
      device: deviceSummary(origin?.device?.userAgent ?? null),
    };
  };
  return {
    date,
    outOfScope: false,
    employed,
    punches: { inMorning: punch('inMorning'), outMorning: punch('outMorning'), inAfternoon: punch('inAfternoon'), outAfternoon: punch('outAfternoon') },
    shiftStatus: { MORNING: r?.shift1Status ?? null, AFTERNOON: r?.shift2Status ?? null },
  };
}

/**
 * Bảng Attendance detail của [`from`, `to`]. Mỗi ngày, người có dòng là người phải chấm công ngày làm việc đó (như
 * job làm mới bản ghi, kể cả ngày go-live) cộng người đã có bản ghi ngày đó; ngày cuối tuần, Ngày lễ chỉ người có bản ghi.
 * Người không có ngày nào vừa có dòng vừa trong phạm vi thì không có dòng. Thiết bị bấm chỉ có loại và nhãn, không có IP hay
 * User-Agent thô; kèm giờ ca theo cấu hình.
 */
export async function attendanceTable(
  deps: SiteDeps,
  range: { from: LocalDate; to: LocalDate },
  inScope: (unit: Unit | null) => boolean,
): Promise<AttendanceTableDto> {
  const [employees, records, calendar] = await Promise.all([
    deps.employees.list(),
    deps.attendance.listInRange(range.from, range.to),
    loadCalendar(deps, range.from, range.to),
  ]);
  const dates: LocalDate[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) dates.push(d);
  const working = new Map(dates.map((d) => [d, deps.rules.isWorkingDay(d, calendar)]));
  const byRecordId = new Map(records.map((r) => [r.recordId, r]));
  const byPerson = new Map<string, Employee>(employees.map((e) => [e.personnelId, e]));
  const ids = [...new Set([...employees.map((e) => e.personnelId), ...records.map((r) => r.personnelId)])];

  const rows: AttendanceTableRowDto[] = [];
  for (const personnelId of ids) {
    const employee = byPerson.get(personnelId);
    let listed = false;
    // Bản ghi mới nhất trong phạm vi người xem: Head cũ của người chuyển Unit không thấy tên Unit mới.
    let latest: AttendanceRecord | undefined;
    const days = dates.map((date): AttendanceTableDayDto => {
      const record = byRecordId.get(recordIdOf(date, personnelId));
      const scheduled = employee !== undefined && mustPunch(employee, date, deps.config.goLiveDate, working.get(date)!);
      if (!inScope(record !== undefined ? record.unit : (employee?.unit ?? null))) return { date, outOfScope: true };
      if (record !== undefined) latest = record;
      if (record !== undefined || scheduled) listed = true;
      return dayCell(date, record, employedOn(employee, date));
    });
    if (!listed) continue;
    const unit = (latest ?? employee!).unit?.name ?? null;
    rows.push({ personnelId, fullName: employee?.fullName ?? latest!.fullName, shortName: employee?.shortName ?? null, unit, days });
  }
  const { morning, afternoon } = deps.config.shifts;
  return {
    days: dates.map((date) => ({
      date,
      holiday: isHoliday(date, calendar),
      ...(deps.rules.isWeekend(date, calendar) ? { weekend: true as const } : {}),
    })),
    rows: rows.sort(byPersonnelId),
    shifts: { morning: { start: morning.start, end: morning.end }, afternoon: { start: afternoon.start, end: afternoon.end } },
  };
}

/** 4 mốc của bản ghi, mỗi mốc kèm nguồn, thiết bị bấm và ghi chú mốc. */
export function attendanceDetailDto(r: AttendanceRecord): AttendanceDetailDto {
  return {
    person: { personnelId: r.personnelId, fullName: r.fullName },
    date: r.workDate,
    slots: SLOTS.map((slot) => {
      const time = r[slot];
      if (time === null) return { slot, time: null, source: null, device: null, note: null };
      const origin = r.punchOrigins[slot];
      const device = origin?.device ?? null;
      return {
        slot,
        time: time.toISOString(),
        source: origin?.trigger ?? 'unknown',
        // Mốc tự bấm mà không còn thiết bị bấm: đã bị xóa theo hạn lưu 3 tháng.
        device:
          origin?.trigger === 'self' && device === null
            ? 'expired'
            : device && { ip: device.ip, userAgent: device.userAgent, label: deviceLabel(device.userAgent) },
        note: punchNoteOf(r, slot),
      };
    }),
  };
}
