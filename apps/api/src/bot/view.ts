import type { AttendanceRecord, PunchNote, ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LogworkCategoryOption, LogworkEntry } from '../shared/model/logwork.js';
import type { HrRequest, RequestStatus } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';

export type LatePrompt =
  | { kind: 'none' }
  | { kind: 'askReason'; lateMinutes: number }
  | { kind: 'ineligible'; lateMinutes: number; why: 'TOO_LATE' | 'WEEK_USED' }
  | { kind: 'graceRequested'; lateMinutes: number }
  | { kind: 'reasonSkipped'; lateMinutes: number };

export interface CheckInView {
  personnelId: string;
  workDate: LocalDate;
  shift: ShiftName;
  state:
    /** Ô chưa có mốc, trước giờ mở khung In. `opensAt`: giờ mở khung. */
    | { kind: 'notOpen'; opensAt: Date }
    | { kind: 'open' }
    /** `outAt`: chỉ Out trước khi khung Check-in đóng (Admin chấm hộ về sớm). */
    | { kind: 'expired'; inAt: Date | null; outAt: Date | null }
    /**
     * `note`: ghi chú mốc của In (In muộn không được ân hạn, ADR 0009), `null` khi không có.
     * `acceptsNote`: thẻ còn nhận ghi chú In muộn (`ineligible`, chưa có ghi chú, trước giờ đóng khung In).
     */
    | { kind: 'done'; inAt: Date; late: LatePrompt; outAt: Date | null; note: PunchNote | null; acceptsNote: boolean };
}

/** Logwork người xem nhập ngay trên màn Check-out chiều (ADR 0003). */
export interface LogworkEditor {
  /** Người xem phải logwork; `false` là ghi tự nguyện, không có cảnh báo chưa có logwork (ADR 0013). */
  required: boolean;
  /**
   * Hạng mục đang dùng, theo thứ tự Admin đặt. Dòng đang có hạng mục ngừng dùng (hoặc tên cũ trước khi đổi) vẫn giữ
   * và lưu lại được hạng mục đó khi sửa.
   */
  categories: LogworkCategoryOption[];
  /** Các dòng của ngày, theo giờ. Rỗng mà `required` thì màn hiện cảnh báo chưa có logwork. */
  entries: LogworkEntry[];
}

export interface CheckOutView {
  personnelId: string;
  workDate: LocalDate;
  shift: ShiftName;
  /**
   * Ca chiều, người được nhập logwork (`mayLogwork`): các dòng sửa được ngay trên màn, ở mọi trạng thái
   * và mọi giờ trong ngày. Còn lại `null`: không có form, không có cảnh báo.
   */
  logworkEditor: LogworkEditor | null;
  state:
    /** Ca chưa có In, chưa có Out, trước giờ hết ca. `opensAt`: giờ mở khung Out (giờ hết ca). */
    | { kind: 'notOpen'; opensAt: Date }
    | { kind: 'open' }
    /** Trước giờ hết ca, ca đã có In, chưa có Out: bấm Out sớm, bắt buộc ghi chú mốc (ADR 0009). `endsAt`: giờ hết ca. */
    | { kind: 'early'; endsAt: Date }
    | { kind: 'expired'; outAt: Date | null }
    /** `note`: ghi chú mốc của Out, `null` khi không có. */
    | { kind: 'done'; outAt: Date; note: PunchNote | null };
}

export type ApprovalPunches = Pick<AttendanceRecord, 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

export interface ApprovalView {
  request: HrRequest;
  requester: Pick<Employee, 'personnelId' | 'fullName' | 'unit'>;
  punches: ApprovalPunches | null;
  state:
    /** Đơn còn mở. `heldBy`: Admin đã chọn Pending (đơn `PENDING`), `null` khi chưa ai xử lý. */
    | { kind: 'pending'; approveBlocked: 'WEEK_USED' | null; heldBy: { name: string; at: Date } | null }
    /**
     * `retry`: đơn đã duyệt nhưng chưa cập nhật được bản ghi; bấm lại để thử.
     * `canReopen`: người xem là Admin quyết được đơn này và đơn mở lại được.
     */
    | { kind: 'decided'; status: RequestStatus; decidedByName: string; decidedAt: Date; retry?: boolean; canReopen: boolean }
    | { kind: 'forbidden' };
}

/** Nội dung một lượt hiển thị, không gắn với kênh nào: site dựng HTML từ đây. */
export type View =
  | { kind: 'checkIn'; view: CheckInView }
  | { kind: 'checkOut'; view: CheckOutView }
  | { kind: 'approval'; view: ApprovalView }
  | { kind: 'exportReady'; month: string; url: string }
  | { kind: 'notice'; title: string; lines: string[] };

/**
 * Kết quả một lượt bấm. `view`: trạng thái mới của màn hình đang xem.
 * `message`: thông báo chỉ cho người bấm, màn hình giữ nguyên.
 */
export type ActionResult = { kind: 'view'; view: View } | { kind: 'message'; text: string };

export const viewResult = (view: View): ActionResult => ({ kind: 'view', view });
