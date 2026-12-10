import type { AdjustmentLog } from '../model/adjustment-log.js';
import type { AttendanceRecord } from '../model/attendance.js';
import type { Employee } from '../model/employee.js';
import type { Holiday, Leave, SwapWorkday } from '../model/leave.js';
import type { LogworkEntry } from '../model/logwork.js';
import type { NotificationEntry } from '../model/notification.js';
import type { HrRequest } from '../model/request.js';
import type { Unit } from '../model/unit.js';
import type { IsoWeek, LocalDate } from '../time.js';

/** Cấu trúc chung của mọi báo cáo; trang báo cáo trên site dựng từ cấu trúc này. */
export interface ReportDocument {
  title: string;
  sections: ReportSection[];
}

/** Nghĩa trạng thái do server quyết; web đổi sang màu, luôn kèm chữ. */
export type ReportTone = 'neutral' | 'good' | 'warning' | 'critical';

/** Phần số của một ô chỉ số để vẽ meter và sparkline; chữ hiển thị vẫn là `value` của ô. */
export interface ReportFigure {
  /** Số thô; tỷ lệ là 0..1. `null` khi chưa có (mẫu số 0). */
  value: number | null;
  /** Có thì vẽ meter trên thang 0..max (tỷ lệ: 1). */
  max?: number;
  /** Có thì số và meter mang màu trạng thái. */
  tone?: ReportTone;
  /** Vạch so sánh trên meter, vd kỳ trước. */
  compare?: { label: string; value: number; display: string };
  /** Sparkline, cũ trước; điểm cuối là kỳ đang xem. */
  trend?: { label: string; value: number | null; display: string }[];
}

export type ReportSection =
  | { kind: 'metrics'; heading: string; items: { label: string; value: string; figure?: ReportFigure }[] }
  | {
      kind: 'list';
      heading: string;
      emptyText: string;
      /** `approvalRequestId` khác null thì thẻ có nút duyệt 1 chạm cho đơn đó. */
      items: { text: string; approvalRequestId: string | null }[];
    }
  | { kind: 'table'; heading: string; columns: string[]; rows: string[][] }
  /** Tổng chia phần: một hàng là một thanh xếp chồng (vd cơ cấu ca), nhiều hàng là theo ngày. */
  | {
      kind: 'breakdown';
      heading: string;
      /** Câu tóm tắt, hiện dưới chart và cho trình đọc màn hình. */
      summary: string;
      /** Hiện khi `rows` rỗng. */
      emptyText: string;
      /** Các phần theo thứ tự vẽ; `values` của mỗi hàng theo đúng thứ tự này. */
      parts: { label: string; tone: ReportTone }[];
      /** Nhãn phần chưa có kết quả (vd ca đang mở), vẽ thành rãnh trống. */
      openLabel: string;
      rows: { label: string; values: number[]; open: number }[];
    }
  /** Thanh ngang xếp hạng; server sắp sẵn thứ tự. */
  | {
      kind: 'ranking';
      heading: string;
      summary: string;
      emptyText: string;
      /** Thang chung của các thanh; không có thì lấy giá trị lớn nhất. */
      max?: number;
      rows: { label: string; value: number; display: string; note?: string; tone?: ReportTone }[];
    }
  /** Lưới hàng × cột có mã chữ trong ô (vd người × ngày, ca). */
  | {
      kind: 'matrix';
      heading: string;
      summary: string;
      emptyText: string;
      /**
       * `group` gom các cột liền nhau dưới một đầu chung (vd ngày); `label` là đầu cột (vd AM).
       * `upcoming`: cột của ngày chưa tới, chỉ giữ chỗ cho đủ tuần; mọi ô của cột là `null`.
       */
      columns: { group: string; label: string; upcoming?: boolean }[];
      /** Ô `null`: chưa tới hoặc không tính công. `title` là nghĩa đầy đủ của ô. */
      rows: { label: string; cells: ({ code: string; tone: ReportTone; title: string } | null)[] }[];
      legend: { code: string; label: string; tone: ReportTone }[];
    };

export type ReportAudience = { role: 'Admin' } | { role: 'Head'; unit: Unit } | { role: 'CEO' };

export interface ReportDataset {
  from: LocalDate;
  to: LocalDate;
  employees: Employee[];
  records: AttendanceRecord[];
  leaves: Leave[];
  holidays: Holiday[];
  swapWorkdays: SwapWorkday[];
  requests: HrRequest[];
  logs: AdjustmentLog[];
  notifications: NotificationEntry[];
  /** Các dòng logwork nhập trên site trong [`from`, `to`] (ADR 0003). Báo cáo không đọc ClickUp. */
  logwork: LogworkEntry[];
}

export interface ReportContext {
  now: Date;
  goLiveDate: LocalDate;
}

/** Hàm thuần, cài bởi `reports-export`. */
export interface ReportBuilder {
  daily(
    audience: ReportAudience,
    dataset: ReportDataset,
    date: LocalDate,
    ctx: ReportContext,
  ): ReportDocument;
  /**
   * `dataset` phải phủ tuần đang báo cáo và 2 tuần liền trước. Phần trước `goLiveDate`
   * coi là chưa có dữ liệu.
   */
  weekly(
    audience: ReportAudience,
    dataset: ReportDataset,
    week: IsoWeek,
    ctx: ReportContext,
  ): ReportDocument;
}

/** Cài bởi `reports-export`, đọc qua các repo. */
export interface ReportDatasetLoader {
  load(from: LocalDate, to: LocalDate): Promise<ReportDataset>;
}

/** Cài bởi `reports-export`: đọc dữ liệu, sinh Excel, lưu qua `ExportStore`. */
export interface MonthlyExporter {
  export(month: { year: number; month: number }, now: Date): Promise<{ fileName: string; url: string }>;
}
