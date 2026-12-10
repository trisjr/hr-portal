import { REQUEST_STATUS_LABELS, SHIFT_LABELS } from '../bot/labels.js';
import type { AdjustmentLog, AdjustmentSource } from '../shared/model/adjustment-log.js';
import type { ShiftName } from '../shared/model/attendance.js';
import type { HrRequest, RequestStatus } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';
import { formatDate, formatDateTime } from '../reports/format.js';

const SOURCE_LABELS: Record<AdjustmentSource, string> = {
  ADMIN_PROXY: 'Admin proxy',
  ADMIN_DECISION: 'Admin decision',
  REOPENED: 'Reopened',
  ABSENCE_CANCELLED: 'Absent shift closed',
  HAS_LOGWORK: 'Logwork changed',
};

const ABSENCE_PART_LABELS: Record<string, string> = { FULL_DAY: 'full day', RULE_BREACH: 'time-rule breach' };

/**
 * Giá trị log `Status` (trạng thái đơn, ca vắng kèm quyết định như `ACCEPTED (P, FULL_DAY, RULE_BREACH)`) thành nhãn
 * tiếng Anh: "Accepted (P, full day, time-rule breach)". Field khác giữ nguyên giá trị.
 */
function logValueLabel(field: string, value: string | null): string | null {
  if (field !== 'Status' || value === null) return value;
  const match = /^([A-Z_]+)(?: \((.*)\))?$/.exec(value);
  const label = match ? REQUEST_STATUS_LABELS[match[1] as RequestStatus] : undefined;
  if (label === undefined) return value;
  if (match![2] === undefined) return label;
  return `${label} (${match![2].split(', ').map((p) => ABSENCE_PART_LABELS[p] ?? p).join(', ')})`;
}

/**
 * Tên sheet, tên cột và thứ tự cột của file Excel nằm hết ở đây (design 12, 14). Khi có file bảng
 * công HR đang dùng (E5) thì chỉ sửa file này: workbook và dữ liệu từng dòng không khai báo lại
 * tiêu đề hay thứ tự cột.
 */
export const SHEET_NAMES = {
  summary: 'Attendance_Summary',
  detail: 'Monthly_Detail',
  log: 'Adjustment_Log',
} as const;

export interface ColumnDef<Row> {
  key: string;
  header: string;
  width: number;
  numFmt?: string;
  value(row: Row): string | number | null;
}

export interface SummaryRow {
  personnelId: string;
  fullName: string;
  unit: string | null;
  /** Tổng `X` và `0.5X`, chưa trừ công bị trừ. */
  totalWork: number;
  x: number;
  p: number;
  sick: number;
  /** Chỉ ngày nghỉ `KL` thật trong `HR_Leaves`, không gồm công bị trừ. */
  kl: number;
  l: number;
  ro: number;
  lateCount: number;
  /** Tổng phút thiếu hụt của tháng. */
  shortfallMinutes: number;
  /** `monthlyDeduction(shortfallMinutes)`, tính một lần. */
  deduction: number;
  compensatedCount: number;
}

/** Một ô của `Monthly_Detail`: đúng một mã, hoặc trống (`null`). */
export type ExcelCell = {
  code: 'X' | 'P' | 'Ô' | 'KL' | 'L' | 'Ro' | 'Pending' | '—' | null;
  weekend: boolean;
};

export interface DetailRow {
  personnelId: string;
  fullName: string;
  unit: string | null;
  /** Khóa `DD-S` (sáng) và `DD-C` (chiều), ví dụ `07-S`. */
  cells: Record<string, ExcelCell>;
}

export interface PendingShift {
  person: string;
  date: LocalDate;
  shift: ShiftName;
}

export interface MonthRows {
  summary: SummaryRow[];
  detail: DetailRow[];
  pendingShifts: PendingShift[];
  logs: AdjustmentLog[];
  requests: HrRequest[];
  daysInMonth: number;
}

/** Khối "Pending Shifts" ở cuối `Attendance_Summary` (ca ghi `Pending` trong bản nháp). */
export const PENDING_BLOCK = {
  title: 'Pending Shifts',
  headers: ['Full Name', 'Date', 'Shift'],
} as const;

const NUM = '0.0';

export const SUMMARY_COLUMNS: ColumnDef<SummaryRow>[] = [
  { key: 'personnelId', header: 'Employee ID', width: 14, value: (r) => r.personnelId },
  { key: 'fullName', header: 'Full Name', width: 26, value: (r) => r.fullName },
  { key: 'unit', header: 'Unit', width: 14, value: (r) => r.unit },
  { key: 'totalWork', header: 'Total Actual Work', width: 18, numFmt: NUM, value: (r) => r.totalWork },
  { key: 'x', header: 'X', width: 7, numFmt: NUM, value: (r) => r.x },
  { key: 'p', header: 'P', width: 7, numFmt: NUM, value: (r) => r.p },
  { key: 'sick', header: 'Ô', width: 7, numFmt: NUM, value: (r) => r.sick },
  { key: 'kl', header: 'KL', width: 7, numFmt: NUM, value: (r) => r.kl },
  { key: 'l', header: 'L', width: 7, numFmt: NUM, value: (r) => r.l },
  { key: 'ro', header: 'Ro', width: 7, numFmt: NUM, value: (r) => r.ro },
  { key: 'lateCount', header: 'Late Count', width: 16, value: (r) => r.lateCount },
  { key: 'shortfallMinutes', header: 'Monthly Shortfall (min)', width: 22, value: (r) => r.shortfallMinutes },
  { key: 'deduction', header: 'Deducted Work', width: 14, numFmt: '0.00', value: (r) => r.deduction },
  { key: 'compensatedCount', header: 'Compensated Shifts', width: 18, value: (r) => r.compensatedCount },
];

const pad = (n: number) => String(n).padStart(2, '0');

/** Khóa ô của `DetailRow.cells`. */
export const cellKey = (day: number, shift: ShiftName): string => `${pad(day)}-${shift === 'MORNING' ? 'S' : 'C'}`;

/** 3 cột định danh, rồi 2 cột Sáng/Chiều cho mỗi ngày của tháng. */
export function detailColumns(daysInMonth: number): ColumnDef<DetailRow>[] {
  const columns: ColumnDef<DetailRow>[] = [
    { key: 'personnelId', header: 'Employee ID', width: 14, value: (r) => r.personnelId },
    { key: 'fullName', header: 'Full Name', width: 26, value: (r) => r.fullName },
    { key: 'unit', header: 'Unit', width: 14, value: (r) => r.unit },
  ];
  for (let day = 1; day <= daysInMonth; day++) {
    for (const shift of ['MORNING', 'AFTERNOON'] as const) {
      const key = cellKey(day, shift);
      columns.push({
        key,
        header: `${pad(day)} ${shift === 'MORNING' ? 'AM' : 'PM'}`,
        width: 8,
        value: (r) => r.cells[key]?.code ?? null,
      });
    }
  }
  return columns;
}

export const LOG_COLUMNS: ColumnDef<AdjustmentLog>[] = [
  { key: 'at', header: 'Timestamp', width: 18, value: (r) => formatDateTime(r.at) },
  { key: 'actor', header: 'Actor', width: 16, value: (r) => r.actor },
  { key: 'subject', header: 'Subject', width: 16, value: (r) => r.subject },
  { key: 'source', header: 'Source', width: 20, value: (r) => SOURCE_LABELS[r.source] ?? r.source },
  { key: 'recordId', header: 'Record ID', width: 26, value: (r) => r.recordId },
  { key: 'field', header: 'Field', width: 16, value: (r) => r.field },
  { key: 'oldValue', header: 'Old Value', width: 22, value: (r) => logValueLabel(r.field, r.oldValue) },
  { key: 'newValue', header: 'New Value', width: 22, value: (r) => logValueLabel(r.field, r.newValue) },
  { key: 'reason', header: 'Reason', width: 30, value: (r) => r.reason },
];

export const REQUEST_COLUMNS: ColumnDef<HrRequest>[] = [
  { key: 'requestId', header: 'Request ID', width: 38, value: (r) => r.requestId },
  { key: 'type', header: 'Request Type', width: 16, value: (r) => r.type },
  { key: 'personnelId', header: 'Requester', width: 16, value: (r) => r.personnelId },
  { key: 'workDate', header: 'Work Date', width: 14, value: (r) => formatDate(r.workDate) },
  { key: 'shift', header: 'Shift', width: 10, value: (r) => (r.shift === null ? null : SHIFT_LABELS[r.shift]) },
  { key: 'reason', header: 'Reason', width: 30, value: (r) => r.reason },
  { key: 'status', header: 'Status', width: 14, value: (r) => REQUEST_STATUS_LABELS[r.status] },
  { key: 'approver', header: 'Assigned Approver', width: 22, value: (r) => r.approver },
  { key: 'decidedBy', header: 'Decided By', width: 18, value: (r) => r.decidedBy },
  { key: 'createdAt', header: 'Created At', width: 18, value: (r) => formatDateTime(r.createdAt) },
];
