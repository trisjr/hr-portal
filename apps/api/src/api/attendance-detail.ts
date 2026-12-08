import type { AttendanceDetailDto, AttendanceDetailPersonDto, PunchSlotDto } from '@hr-portal/contract';
import { punchNoteOf, type AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { sameUnit } from '../shared/model/unit.js';
import type { LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { proxyLabel } from './admin.js';
import { deviceLabel } from './device-label.js';
import { byPersonnelId } from './employees.js';

export const ATTENDANCE_DETAIL_FORBIDDEN = 'You do not have permission to view attendance details.';

const SLOTS: PunchSlotDto[] = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'];

/**
 * Bản ghi chấm công người xem tra được trên trang Attendance detail (ADR 0007); `null` là không tra được bản ghi nào
 * (403). Admin và CEO tra mọi bản ghi; Head tra bản ghi có Unit (lưu trên bản ghi của ngày đó) là Unit của mình, không dùng
 * Unit hiện tại của người nên người chuyển Unit vẫn để lại các ngày cũ cho Head cũ. Không dùng `canReadLogwork`.
 */
export function attendanceScope(viewer: Employee | null): ((r: AttendanceRecord) => boolean) | null {
  if (viewer?.role === 'Admin' || viewer?.role === 'CEO') return () => true;
  if (viewer?.role === 'Head') {
    const unit = viewer.unit;
    // Head không có Unit không tra được bản ghi nào: danh sách rỗng, không phải 403.
    return (r) => unit !== null && sameUnit(r.unit, unit);
  }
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
    .sort(byPersonnelId)
    .map((r) => ({ personnelId: r.personnelId, label: proxyLabel(r) }));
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
