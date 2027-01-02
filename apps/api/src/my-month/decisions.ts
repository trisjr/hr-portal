import type { MyMonthDecisionDto } from '@hr-portal/contract';
import { absenceFor } from '../domain/evaluate-day.js';
import type { DayFact } from '../reports/facts.js';
import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import type { ShiftName } from '../shared/model/attendance.js';
import { isOpenRequest, type AbsenceDecision, type HrRequest } from '../shared/model/request.js';

/**
 * Ghi chú của lần từ chối đang có hiệu lực. Đọc từ dòng log của đúng lần đó, không từ `request.note`: ghi chú của các lần
 * từ chối trước vẫn nằm ở đó sau khi mở lại.
 */
function rejectionNoteOf(request: HrRequest, logs: AdjustmentLog[]): string | null {
  if (request.status !== 'REJECTED') return null;
  const at = request.decidedAt?.getTime();
  const log = logs.findLast((l) => l.recordId === request.requestId && l.source === 'ADMIN_DECISION' && l.at.getTime() === at);
  return log?.reason ?? null;
}

function graceResult(request: HrRequest): MyMonthDecisionDto['result'] | null {
  if (isOpenRequest(request.status)) return 'GRACE_WAITING';
  if (request.status === 'ACCEPTED') return 'GRACE_APPROVED';
  return request.status === 'REJECTED' ? 'GRACE_REJECTED' : null;
}

const ABSENCE_RESULT = { P: 'LEAVE_P', KL: 'LEAVE_KL', Ro: 'ABSENT_UNEXCUSED' } as const satisfies Record<
  AbsenceDecision['code'],
  MyMonthDecisionDto['result']
>;

/**
 * Điều Admin đã quyết về một ngày, theo ca, việc của cả ngày ở cuối. Ca vắng và ngày thiếu logwork chỉ có ở đây khi đã quyết
 * và còn tính cho ngày đó; đơn ân hạn có cả lúc còn chờ.
 */
export function decisionsOf(fact: DayFact, logs: AdjustmentLog[]): MyMonthDecisionDto[] {
  const decisions: MyMonthDecisionDto[] = [];
  const [morningAbsence, afternoonAbsence] = fact.shifts.map((s) => (s.absenceCovered ? absenceFor(fact.requests, s.shift) : null));
  // Ca sáng quyết "Full day" phủ cả ca chiều: một việc, chỉ ghi một lần.
  const fullDay = morningAbsence != null && morningAbsence === afternoonAbsence;

  const addGrace = (shift: ShiftName) => {
    const request = fact.requests.find((r) => r.type === 'LATE_GRACE' && r.shift === shift);
    const result = request && graceResult(request);
    if (request && result) decisions.push({ result, shift, note: rejectionNoteOf(request, logs) });
  };
  const addAbsence = (request: HrRequest | null | undefined, shift: ShiftName | null) => {
    if (!request?.absence) return;
    decisions.push({ result: ABSENCE_RESULT[request.absence.code], shift, note: null });
    if (request.absence.ruleBreach) decisions.push({ result: 'TIME_RULE_BREACH', shift, note: null });
  };

  addGrace('MORNING');
  addAbsence(morningAbsence, fullDay ? null : 'MORNING');
  addGrace('AFTERNOON');
  if (!fullDay) addAbsence(afternoonAbsence, 'AFTERNOON');
  const missingLogwork = fact.requests.find((r) => r.type === 'NO_LOGWORK');
  if (missingLogwork && fact.dayViolations.includes('NO_LOGWORK')) {
    decisions.push({ result: 'NO_LOGWORK', shift: null, note: rejectionNoteOf(missingLogwork, logs) });
  }
  return decisions;
}
