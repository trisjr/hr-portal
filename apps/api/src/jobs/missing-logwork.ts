// Ngày thiếu logwork từ job cuối ngày (issue #61): tạo việc cho Admin, thẻ vào Nhóm Admin.
import { resolveApprover } from '../bot/approver.js';
import { recordIdOf, type AttendanceRecord, type ShiftStatus } from '../shared/model/attendance.js';
import { mustLogwork } from '../shared/model/employee.js';
import { isOpenRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';
import { isScheduled } from '../domain/schedule.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

/** Ca có làm (mã X): đủ mốc, đúng giờ hoặc muộn. */
const WORKED: (ShiftStatus | null)[] = ['ON_TIME', 'LATE'];
const hasWorkedShift = (r: AttendanceRecord) => WORKED.includes(r.shift1Status) || WORKED.includes(r.shift2Status);

/**
 * Tạo ngày thiếu logwork ngày `date` cho mỗi người phải logwork có ít nhất một ca X mà chưa có dòng logwork nào
 * (`LogworkStatus = MISSING`); trả thẻ cho Nhóm Admin. Nghỉ cả ngày thì không có ca X. Chạy sau khi đã làm mới bản ghi và `LogworkStatus`. Chạy lại an toàn: đơn trùng mã được
 * dùng lại, nhật ký thẻ chặn gửi trùng.
 */
export async function missingLogworkItems(ctx: JobContext, date: LocalDate): Promise<SendItem[]> {
  const [employees, records] = await Promise.all([ctx.employees.list(), ctx.attendance.listInRange(date, date)]);
  const byId = new Map(records.map((r) => [r.recordId, r]));
  const missing = employees
    .filter((e) => {
      const r = byId.get(recordIdOf(date, e.personnelId));
      return (
        r !== undefined &&
        isScheduled(e, date, ctx.config.goLiveDate) &&
        mustLogwork(e) &&
        r.logworkStatus === 'MISSING' &&
        hasWorkedShift(r)
      );
    })
    .sort((a, b) => a.personnelId.localeCompare(b.personnelId));

  const items: SendItem[] = [];
  for (const e of missing) {
    const request = await ctx.requests.create({
      type: 'NO_LOGWORK',
      personnelId: e.personnelId,
      workDate: date,
      shift: null,
      reason: '',
      note: null,
      status: 'OPEN',
      approver: resolveApprover(e, employees)?.personnelId ?? null,
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
    });
    // Người đó vừa thêm dòng logwork: việc đã xong, không gửi thẻ.
    if (!isOpenRequest(request.status)) continue;
    items.push({
      target: { kind: 'adminChat' },
      intent: { kind: 'APPROVAL', workDate: date, requestId: request.requestId, outcome: null },
    });
  }
  return items;
}
