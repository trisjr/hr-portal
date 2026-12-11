import { punchNoteOf, recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import { mayLogwork, mustLogwork, type Employee } from '../shared/model/employee.js';
import { activeCategoryOptions } from '../shared/model/logwork.js';
import type { CardIntent } from '../shared/ports/card-sender.js';
import type { LocalDate } from '../shared/time.js';
import type { BotDeps } from './deps.js';
import { approvalStateOf, approvalView } from './handlers/approval.js';
import { assessLate, checkInDoneView } from './handlers/late.js';
import { slotOf } from './punches.js';
import type { CheckOutView, LogworkEditor, View } from './view.js';
import { punchWindow } from './windows.js';

/** Phần `BotDeps` đủ để dựng view; không gửi thông báo, không xuất file. */
export type ViewDeps = Omit<BotDeps, 'cards' | 'exporter' | 'rescanLeaves'>;

/** Các intent có view riêng; báo cáo, link file và cảnh báo vận hành không có view. */
export type ViewIntent = Extract<CardIntent, { kind: 'CHECK_IN' | 'CHECK_OUT' | 'APPROVAL' }>;

function requirePerson(personnelId: string | null, kind: ViewIntent['kind']): string {
  if (personnelId === null) throw new Error(`Màn ${kind} phải dành cho một người`);
  return personnelId;
}

/**
 * Khối nhập logwork của màn Check-out (ADR 0003, ADR 0013): ca chiều, người được nhập logwork; còn lại `null`.
 * Mọi nơi dựng `CheckOutView` lấy khối này từ đây, ở mọi trạng thái của màn và mọi giờ trong ngày.
 */
export async function logworkEditorOf(
  deps: Pick<ViewDeps, 'config' | 'logworkEntries' | 'logworkCategories'>,
  employee: Employee,
  workDate: LocalDate,
  shift: ShiftName,
): Promise<LogworkEditor | null> {
  if (shift !== 'AFTERNOON' || !mayLogwork(employee)) return null;
  const [categories, entries] = await Promise.all([
    deps.logworkCategories.list(),
    deps.logworkEntries.listDay(employee.personnelId, workDate),
  ]);
  return { required: mustLogwork(employee), categories: activeCategoryOptions(categories), entries };
}

/** Dựng view của một intent từ dữ liệu hiện tại; chỉ đọc. */
export async function viewOfIntent(deps: ViewDeps, personnelId: string | null, intent: ViewIntent, now: Date): Promise<View> {
  const shifts = deps.config.shifts;
  switch (intent.kind) {
    case 'CHECK_IN': {
      const pid = requirePerson(personnelId, intent.kind);
      const base = { personnelId: pid, workDate: intent.workDate, shift: intent.shift };
      const record = await deps.attendance.get(recordIdOf(intent.workDate, pid));
      const inAt = record?.[slotOf('CHECK_IN', intent.shift)] ?? null;
      if (record === null || inAt === null) {
        const w = punchWindow(intent.workDate, 'CHECK_IN', intent.shift, shifts);
        return {
          kind: 'checkIn',
          view: { ...base, state: now >= w.end ? { kind: 'expired', inAt: null, outAt: null } : { kind: 'open' } },
        };
      }
      const late = await assessLate(deps, { personnelId: pid, workDate: intent.workDate, shift: intent.shift, inAt });
      return checkInDoneView(deps, { ...base, record, late });
    }
    case 'CHECK_OUT': {
      const pid = requirePerson(personnelId, intent.kind);
      const employee = (await deps.employees.list()).find((e) => e.personnelId === pid);
      const editor = employee === undefined ? null : await logworkEditorOf(deps, employee, intent.workDate, intent.shift);
      const checkOut = (state: CheckOutView['state']): View => ({
        kind: 'checkOut',
        view: {
          personnelId: pid,
          workDate: intent.workDate,
          shift: intent.shift,
          logworkEditor: editor,
          state,
        },
      });
      const record = await deps.attendance.get(recordIdOf(intent.workDate, pid));
      const slot = slotOf('CHECK_OUT', intent.shift);
      const outAt = record?.[slot] ?? null;
      if (outAt !== null) return checkOut({ kind: 'done', outAt, note: punchNoteOf(record, slot) });
      const w = punchWindow(intent.workDate, 'CHECK_OUT', intent.shift, shifts);
      if (now >= w.end) return checkOut({ kind: 'expired', outAt: null });
      // Trước giờ hết ca mà ca đã có In: Out sớm kèm ghi chú mốc (ADR 0009).
      const inAt = record?.[slotOf('CHECK_IN', intent.shift)] ?? null;
      if (now < w.start && inAt !== null) return checkOut({ kind: 'early', endsAt: w.start });
      return checkOut({ kind: 'open' });
    }
    case 'APPROVAL': {
      const [request, employees] = await Promise.all([deps.requests.get(intent.requestId), deps.employees.list()]);
      if (request === null) return { kind: 'notice', title: 'Approval', lines: ['Request not found.'] };
      return approvalView(deps, request, employees, await approvalStateOf(deps, request, employees, false));
    }
  }
}
