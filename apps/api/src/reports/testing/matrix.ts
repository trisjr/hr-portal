import type { AttendanceRules, DayInput } from '../../shared/ports/attendance-rules.js';
import type { ReportContext, ReportDataset } from '../../shared/ports/reports.js';
import { parseLocalDate } from '../../shared/time.js';
import { ctxAt, makeDataset, makeRecord, makeRequest, PEOPLE, punch, world } from './fixtures.js';
import { SHIFT, scriptedDay, scriptedRules, type ScriptedDay } from './scripted-rules.js';

/**
 * Ma trận của Task 5: thứ 3 2026-12-08, 18:00 giờ VN (11:00Z).
 *
 * | Người | Sáng | Chiều |
 * | Hồ Quang Nam | Đúng giờ, In 08:05 | Đúng giờ, In 13:30 |
 * | Vũ Thị Bích | Nghỉ phép (P) | Đúng giờ, In 13:40 |
 * | Đặng Minh Chương | Vắng (Ro), In 08:20, thiếu Out, MISSING_PUNCH bị từ chối | Đúng giờ, In 13:30 |
 * | Phan Gia Khánh | Đúng giờ, In 08:00 | đang mở, In 13:31, chưa Out |
 * | Lý Hải Yến | Vắng (Ro), chưa In | Muộn, In 13:50, LATE_GRACE đang chờ |
 * | Trịnh Công Thắng | KL | KL |
 * | Ngô Bảo Châu | AttendanceRequired = Không | |
 *
 * Kỳ vọng: Attendance 6/10 (1 ca mở), On-time 6/8, Absence 5/11.
 *
 * Mọi ca ở đây khớp với `attendanceRules` thật (có test đối chiếu trong `domain-integration.test.ts`).
 */
export const MATRIX_DATE = parseLocalDate('2026-12-08');
export const MATRIX_CTX: ReportContext = ctxAt('2026-12-08T11:00:00Z');

/** `override` được hỏi trước: trả `undefined` thì dùng kịch bản của ma trận. */
export function matrixRules(override?: (input: DayInput) => ScriptedDay | undefined): AttendanceRules {
  return scriptedRules((input) => {
    const custom = override?.(input);
    if (custom) return custom;
    if (input.workDate !== MATRIX_DATE) return undefined;
    switch (input.employee.personnelId) {
      case PEOPLE.an.personnelId:
        return scriptedDay(SHIFT.onTime);
      case PEOPLE.binh.personnelId:
        return scriptedDay(SHIFT.leaveP, SHIFT.onTime);
      case PEOPLE.chi.personnelId:
        return scriptedDay(SHIFT.absent, SHIFT.onTime);
      case PEOPLE.dung.personnelId:
        return scriptedDay(SHIFT.onTime, SHIFT.open);
      case PEOPLE.em.personnelId:
        return scriptedDay(SHIFT.absent, SHIFT.lateWaiting);
      case PEOPLE.giang.personnelId:
        return scriptedDay(SHIFT.leaveKl);
      default:
        return undefined;
    }
  });
}

const D = '2026-12-08';

export function matrixDataset(): ReportDataset {
  const base = world();
  const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;
  return makeDataset({
    employees: base.employees,
    records: [
      makeRecord(id('an'), D, {
        inMorning: punch(D, '08:05'),
        outMorning: punch(D, '12:01'),
        inAfternoon: punch(D, '13:30'),
        outAfternoon: punch(D, '17:35'),
      }),
      makeRecord(id('binh'), D, {
        inAfternoon: punch(D, '13:40'),
        outAfternoon: punch(D, '17:32'),
      }),
      makeRecord(id('chi'), D, {
        inMorning: punch(D, '08:20'),
        inAfternoon: punch(D, '13:30'),
        outAfternoon: punch(D, '17:30'),
      }),
      makeRecord(id('dung'), D, {
        inMorning: punch(D, '08:00'),
        outMorning: punch(D, '12:00'),
        inAfternoon: punch(D, '13:31'),
      }),
      makeRecord(id('em'), D, {
        inAfternoon: punch(D, '13:50'),
        outAfternoon: punch(D, '17:40'),
      }),
    ],
    leaves: [
      { id: 'LV-1', personnelId: id('binh'), date: MATRIX_DATE, type: 'P', half: 'MORNING' },
      { id: 'LV-2', personnelId: id('giang'), date: MATRIX_DATE, type: 'KL', half: 'FULL_DAY' },
    ],
    requests: [
      // Chờ Head Mountain
      makeRequest({
        personnelId: id('an'),
        type: 'NO_LOGWORK',
        shift: null,
        approver: id('chi'),
        createdAt: new Date('2026-12-08T04:00:00Z'),
      }),
      // Chờ Head Ocean
      makeRequest({
        personnelId: id('dung'),
        type: 'MISSING_PUNCH',
        shift: 'AFTERNOON',
        approver: id('em'),
        createdAt: new Date('2026-12-08T04:30:00Z'),
      }),
      // Đơn của Head do Admin duyệt
      makeRequest({
        personnelId: id('em'),
        type: 'LATE_GRACE',
        shift: 'AFTERNOON',
        approver: id('giang'),
        createdAt: new Date('2026-12-08T06:50:00Z'),
      }),
      // Đơn MISSING_PUNCH cũ của Chương bị từ chối; ca sáng thiếu mốc nên vẫn là Vắng (Ro)
      makeRequest({
        personnelId: id('chi'),
        type: 'MISSING_PUNCH',
        shift: 'MORNING',
        status: 'REJECTED',
        approver: id('giang'),
        decidedBy: id('giang'),
        decidedAt: new Date('2026-12-08T09:00:00Z'),
        createdAt: new Date('2026-12-08T05:30:00Z'),
      }),
      // Đơn của Admin do CEO duyệt: không vào "Chờ Head" hay "Chờ Admin"
      makeRequest({
        personnelId: id('giang'),
        type: 'NO_LOGWORK',
        shift: null,
        approver: id('hoa'),
        createdAt: new Date('2026-12-08T05:00:00Z'),
      }),
    ],
  });
}
