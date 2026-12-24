// Danh sách thẻ của từng slot: Check-in, Check-out (design mục 8, 10, Q10, Q17, G4).
import type { ShiftName } from '../shared/model/attendance.js';
import type { CardIntent, CardTarget } from '../shared/ports/card-sender.js';
import type { LocalDate } from '../shared/time.js';
import { slotOf } from '../bot/punches.js';
import { coveredByFullDay } from '../domain/absent-shift.js';
import { punchCardRecipients } from './recipients.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

const person = (personnelId: string): CardTarget => ({ kind: 'person', personnelId });

/**
 * Thẻ Check-in, Check-out của ca `shift` cho người nhận theo Q10. Thẻ không mang logwork. Bỏ qua người đã có mốc mà thẻ
 * nhắc: In bấm trước giờ bắt đầu ca (issue #143), Out bấm trước lúc gửi. Thẻ Check-out vẫn gửi cả người chưa In.
 */
export async function punchCardItems(
  ctx: JobContext,
  date: LocalDate,
  card: 'CHECK_IN' | 'CHECK_OUT',
  shift: ShiftName,
): Promise<SendItem[]> {
  const [employees, leaves, requests, records] = await Promise.all([
    ctx.employees.list(),
    ctx.leaves.listInRange(date, date),
    ctx.requests.listInRange(date, date),
    ctx.attendance.listInRange(date, date),
  ]);
  const slot = slotOf(card, shift);
  const punched = new Set(records.filter((r) => r[slot] !== null).map((r) => r.personnelId));
  // Ca vắng quyết "Full day" từ sáng là nghỉ cả ca chiều, như một dòng nghỉ phép (issue #36).
  const recipients = punchCardRecipients(employees, leaves, requests, date, shift, ctx.config.goLiveDate).filter(
    (e) =>
      (shift === 'MORNING' || !coveredByFullDay(requests, e.personnelId)) && !punched.has(e.personnelId),
  );
  return recipients.map((e): SendItem => {
    const target = person(e.personnelId);
    if (card === 'CHECK_IN') return { target, intent: { kind: 'CHECK_IN', workDate: date, shift } };
    const intent: CardIntent = { kind: 'CHECK_OUT', workDate: date, shift };
    return { target, intent };
  });
}
