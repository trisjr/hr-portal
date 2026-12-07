import type { AttendanceDetailDto, AttendanceDetailPersonDto, PunchSlotDto } from '@hr-portal/contract';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { proxyLabel } from './admin.js';

export const ATTENDANCE_DETAIL_FORBIDDEN = 'You do not have permission to view attendance details.';

const SLOTS: PunchSlotDto[] = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'];

/**
 * Bản ghi chấm công người xem tra được trên trang Attendance detail (ADR 0007); `null` là không tra được bản ghi nào
 * (403). Admin và CEO tra mọi bản ghi.
 */
export function attendanceScope(viewer: Employee | null): ((r: AttendanceRecord) => boolean) | null {
  if (viewer?.role === 'Admin' || viewer?.role === 'CEO') return () => true;
  return null;
}

/** Người có bản ghi chấm công ngày `date` trong phạm vi người xem, sắp theo mã nhân viên. */
export async function attendancePeople(
  deps: SiteDeps,
  date: LocalDate,
  inScope: (r: AttendanceRecord) => boolean,
): Promise<AttendanceDetailPersonDto[]> {
  return (await deps.attendance.listInRange(date, date))
    .filter(inScope)
    .sort((a, b) => (a.personnelId < b.personnelId ? -1 : a.personnelId > b.personnelId ? 1 : 0))
    .map((r) => ({ personnelId: r.personnelId, label: proxyLabel(r) }));
}

/** 4 mốc của bản ghi, mỗi mốc kèm nguồn và thiết bị bấm. */
export function attendanceDetailDto(r: AttendanceRecord): AttendanceDetailDto {
  return {
    person: { personnelId: r.personnelId, fullName: r.fullName },
    date: r.workDate,
    slots: SLOTS.map((slot) => {
      const time = r[slot];
      if (time === null) return { slot, time: null, source: null, device: null };
      const origin = r.punchOrigins[slot];
      const device = origin?.device ?? null;
      return {
        slot,
        time: time.toISOString(),
        source: origin?.trigger ?? 'unknown',
        // Mốc tự bấm mà không còn thiết bị bấm: đã bị xóa theo hạn lưu 3 tháng.
        device: origin?.trigger === 'self' && device === null ? 'expired' : device && { ip: device.ip, userAgent: device.userAgent },
      };
    }),
  };
}
