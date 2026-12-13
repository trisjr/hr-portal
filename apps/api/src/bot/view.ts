import type { ApprovalStateDto, CheckInStateDto, CheckOutStateDto, LatePromptDto } from '@hr-portal/contract';
import type { AttendanceRecord, ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LogworkCategoryOption, LogworkEntry } from '../shared/model/logwork.js';
import type { HrRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';

// Hình dạng trạng thái của từng màn hình định nghĩa ở contract; phía API dùng `Date` thay cho chuỗi ISO.
export type LatePrompt = LatePromptDto;
export type CheckInState = CheckInStateDto<Date>;
export type CheckOutState = CheckOutStateDto<Date>;
export type ApprovalState = ApprovalStateDto<Date>;

export interface CheckInView {
  personnelId: string;
  workDate: LocalDate;
  shift: ShiftName;
  state: CheckInState;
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
  state: CheckOutState;
}

export type ApprovalPunches = Pick<AttendanceRecord, 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

export interface ApprovalView {
  request: HrRequest;
  requester: Pick<Employee, 'personnelId' | 'fullName' | 'unit'>;
  punches: ApprovalPunches | null;
  state: ApprovalState;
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
