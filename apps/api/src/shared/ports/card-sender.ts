import type { ShiftName } from '../model/attendance.js';
import type { LocalDate } from '../time.js';
import type { ReportAudience } from './reports.js';

/** `email` cho người không có trong `HR_Employees` (owner). `adminChat`: Nhóm Admin (group chat của các Admin và bot). */
export type CardTarget = { kind: 'person'; personnelId: string } | { kind: 'email'; email: string } | { kind: 'adminChat' };

/**
 * Kết quả hiện trên thẻ đơn trong Nhóm Admin sau mỗi lần xử lý hoặc mở lại: "Accepted by Ngọc at 09:12", hoặc
 * "Has logwork at 09:10" khi người đó thêm dòng logwork trước khi Admin quyết (`by = null`).
 */
export interface ApprovalOutcome {
  status: 'Accepted' | 'Pending' | 'Rejected' | 'Reopened' | 'Has logwork';
  /** Tên người xử lý; `null` khi việc tự xong. */
  by: string | null;
  at: Date;
}

/** Kết quả trên thẻ ca vắng: "Leave (P), full day by Ngọc at 09:12", hoặc "Checked in at 08:40" (`by = null`). */
export interface AbsentOutcome {
  status: string;
  by: string | null;
  at: Date;
}

type WithDate<T> = T & { workDate: LocalDate };

/** Ý định thông báo: nơi gọi nói gửi gì, `NotificationSender` quyết dựng thẻ thế nào. */
export type CardIntent =
  | WithDate<{ kind: 'CHECK_IN'; shift: ShiftName }>
  | WithDate<{ kind: 'CHECK_OUT'; shift: ShiftName }>
  /** Báo cho chính người vừa Check-in bằng điện thoại, nhắc họ báo HR hoặc Head. */
  | WithDate<{ kind: 'PHONE_CHECK_IN'; shift: ShiftName }>
  | WithDate<{ kind: 'APPROVAL'; requestId: string; outcome: ApprovalOutcome | null }>
  | WithDate<{ kind: 'REPORT'; period: 'DAILY' | 'WEEKLY'; audience: ReportAudience }>
  | WithDate<{ kind: 'EXPORT_READY'; month: string; url: string }>
  | WithDate<{ kind: 'ADMIN_ALERT'; alertId: string; message: string }>
  | WithDate<{
      kind: 'ABSENT_SHIFT';
      requestId: string;
      personnelId: string;
      name: string;
      shift: ShiftName;
      outcome: AbsentOutcome | null;
    }>
  /** Tin gộp gửi Head: ca vắng của Unit mình ở một lần kiểm (08:30 hoặc 14:00). `unit` là tên Unit. */
  | WithDate<{ kind: 'ABSENT_DIGEST'; shift: ShiftName; unit: string; names: string[] }>
  /** Tin nhắc đi muộn: các lần In muộn của người nhận trong tuần chứa `workDate` (ngày gửi). */
  | WithDate<{ kind: 'WEEKLY_LATE_REMINDER'; lines: LateReminderLine[] }>;

export interface LateReminderLine {
  date: LocalDate;
  shift: ShiftName;
  checkIn: Date;
  lateMinutes: number;
  grace: 'none' | 'pending' | 'approved';
}

export interface CardSender {
  /** Ném lỗi khi không gửi được, kể cả khi không tìm được email của người nhận. */
  send(target: CardTarget, intent: CardIntent): Promise<void>;
  /** Thay thẻ đã gửi tới `target` có cùng `cardKey` bằng thẻ dựng từ `intent`; chưa gửi thẻ đó thì không làm gì. */
  update(target: CardTarget, intent: CardIntent): Promise<void>;
}

function discriminator(intent: CardIntent): string[] {
  switch (intent.kind) {
    case 'CHECK_IN':
    case 'CHECK_OUT':
    case 'PHONE_CHECK_IN':
      return [intent.shift];
    case 'APPROVAL':
    case 'ABSENT_SHIFT':
      return [intent.requestId];
    case 'ABSENT_DIGEST':
      return [intent.shift];
    case 'REPORT':
      return intent.audience.role === 'Head'
        ? [intent.period, intent.audience.role, intent.audience.unit.id]
        : [intent.period, intent.audience.role];
    case 'EXPORT_READY':
      return [intent.month];
    case 'ADMIN_ALERT':
      return [intent.alertId];
    case 'WEEKLY_LATE_REMINDER':
      return [];
  }
}

/** Mã người nhận trong khóa thẻ, log và cảnh báo: PersonnelID, email viết thường, hoặc `ADMIN_CHAT` (Nhóm Admin). */
export function targetLabel(target: CardTarget): string {
  switch (target.kind) {
    case 'person':
      return target.personnelId;
    case 'email':
      return target.email.toLowerCase();
    case 'adminChat':
      return 'ADMIN_CHAT';
  }
}

/** Khóa chống gửi trùng: `CARD-<workDate>-<kind>[-<phân biệt>]-<người nhận>`; email viết thường. */
export function cardKey(target: CardTarget, intent: CardIntent): string {
  return ['CARD', intent.workDate, intent.kind, ...discriminator(intent), targetLabel(target)].join('-');
}
