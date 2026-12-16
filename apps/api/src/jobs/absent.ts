// Ca vắng lúc 08:30 và 14:00 (issue #36): tạo việc cho Admin, thẻ vào Nhóm Admin, tin gộp cho Head.
import { createAbsentShift } from '../bot/handlers/absence.js';
import { absentCardIntent } from '../bot/handlers/approval.js';
import { isAbsentShift } from '../domain/absent-shift.js';
import type { ShiftName } from '../shared/model/attendance.js';
import { sameUnit } from '../shared/model/unit.js';
import type { LocalDate } from '../shared/time.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

/**
 * Tạo ca vắng ca `shift` ngày `date` cho mỗi người phải chấm công chưa có In, không nghỉ P/KL và chưa được quyết
 * "Full day" từ sáng; trả thẻ cho Nhóm Admin và một tin gộp cho mỗi Head có Unit có ca vắng. Chạy lại an toàn: đơn
 * trùng mã được dùng lại, nhật ký thẻ chặn gửi trùng. Nơi gọi chỉ gọi cho ngày làm việc.
 */
export async function absentShiftItems(ctx: JobContext, date: LocalDate, shift: ShiftName): Promise<SendItem[]> {
  const [employees, leaves, records, requests] = await Promise.all([
    ctx.employees.list(),
    ctx.leaves.listInRange(date, date),
    ctx.attendance.listInRange(date, date),
    ctx.requests.listInRange(date, date),
  ]);
  const absent = employees
    .filter((e) => isAbsentShift(e, date, shift, { leaves, records, requests }, ctx.config.goLiveDate))
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId));

  const items: SendItem[] = [];
  for (const e of absent) {
    const request = await createAbsentShift(ctx.requests, e, employees, date, shift);
    items.push({ target: { kind: 'adminChat' }, intent: absentCardIntent(request, employees, null) });
  }

  const heads = employees.filter((e) => e.active && e.role === 'Head' && e.unit !== null);
  for (const head of heads.sort((a, b) => a.personnelId.localeCompare(b.personnelId))) {
    const names = absent.filter((e) => sameUnit(e.unit, head.unit)).map((e) => e.fullName);
    if (names.length === 0) continue;
    items.push({
      target: { kind: 'person', personnelId: head.personnelId },
      intent: { kind: 'ABSENT_DIGEST', workDate: date, shift, unit: head.unit!.name, names },
    });
  }
  return items;
}
