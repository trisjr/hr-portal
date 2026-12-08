// Danh sách thẻ của từng slot: Check-in, Check-out (design mục 8, 10, Q10, Q17, G4).
import { recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import type { CardIntent, CardTarget } from '../shared/ports/card-sender.js';
import type { LocalDate } from '../shared/time.js';
import { coveredByFullDay, IN_SLOT } from './absent.js';
import { punchCardRecipients } from './recipients.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

const person = (personnelId: string): CardTarget => ({ kind: 'person', personnelId });

/**
 * Thẻ Check-in, Check-out của ca `shift` cho người nhận theo Q10. Thẻ không mang logwork. Thẻ Check-in bỏ qua người đã có
 * mốc In của ca đó, ví dụ bấm trong Khung bấm trước giờ bắt đầu ca (issue #143); thẻ Check-out vẫn gửi cả người chưa In.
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
    card === 'CHECK_IN' ? ctx.attendance.listInRange(date, date) : [],
  ]);
  const hasIn = (personnelId: string) =>
    records.find((r) => r.recordId === recordIdOf(date, personnelId))?.[IN_SLOT[shift]] != null;
  // Ca vắng quyết "Full day" từ sáng là nghỉ cả ca chiều, như một dòng nghỉ phép (issue #36).
  const recipients = punchCardRecipients(employees, leaves, requests, date, shift, ctx.config.goLiveDate).filter(
    (e) => (shift === 'Sáng' || !coveredByFullDay(requests, e.personnelId)) && !hasIn(e.personnelId),
  );
  return recipients.map((e): SendItem => {
    const target = person(e.personnelId);
    if (card === 'CHECK_IN') return { target, intent: { kind: 'CHECK_IN', workDate: date, shift } };
    const intent: CardIntent = { kind: 'CHECK_OUT', workDate: date, shift };
    return { target, intent };
  });
}
