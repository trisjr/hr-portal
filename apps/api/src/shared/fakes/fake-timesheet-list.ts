import type { TimesheetPort, TimesheetRow, TimesheetWriteResult } from '../ports/timesheet.js';

/**
 * List Bảng giờ trong bộ nhớ cho test và `pnpm dev`: giữ dòng theo `key` (ghi đè như flow), ghi lại từng lô đã gửi.
 * `failCall(n, error)` cho lô thứ `n` (đếm từ 1, tính từ lần `clear` gần nhất) thất bại mà không ghi dòng nào.
 * `beforeWrite` chạy đầu mỗi lô, để giả lập flow chậm (tua đồng hồ giả hoặc chờ thật).
 */
export class FakeTimesheetList implements TimesheetPort {
  readonly rows = new Map<string, TimesheetRow>();
  readonly calls: TimesheetRow[][] = [];
  private readonly failures = new Map<number, string>();
  beforeWrite: (() => void | Promise<void>) | null = null;

  failCall(n: number, error: string): void {
    this.failures.set(n, error);
  }

  /** Xóa dòng, lô đã ghi và lỗi đã đặt. */
  clear(): void {
    this.rows.clear();
    this.calls.length = 0;
    this.failures.clear();
  }

  async writeRows(rows: TimesheetRow[]): Promise<TimesheetWriteResult> {
    await this.beforeWrite?.();
    this.calls.push(rows.map((r) => ({ ...r })));
    const error = this.failures.get(this.calls.length);
    if (error !== undefined) return { ok: false, error };
    for (const r of rows) this.rows.set(r.key, { ...r });
    return { ok: true };
  }
}
