import { KeyedQueue } from '../../shared/keyed-queue.js';
import { hasAdminRights, type Employee } from '../../shared/model/employee.js';
import { localDateOf } from '../../shared/time.js';
import { notice, type BotDeps } from '../deps.js';
import { viewResult, type ActionResult } from '../view.js';

/** Hai lượt xuất công cùng tháng chạy lần lượt (design mục 9). */
const exportQueue = new KeyedQueue();

const pad = (n: number) => String(n).padStart(2, '0');

/** `''` là tháng hiện tại theo giờ VN; nhận `MM/YYYY` hoặc `M/YYYY`. */
export function parseMonthArg(args: string, now: Date): { year: number; month: number } | null {
  const trimmed = args.trim();
  if (trimmed === '') {
    const [y, m] = localDateOf(now).split('-').map(Number);
    return { year: y!, month: m! };
  }
  const match = /^(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const month = Number(match[1]);
  const year = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

/** Xuất bảng công tháng (Admin, CEO). `monthText`: `''` là tháng hiện tại, còn lại `MM/YYYY`. */
export async function exportMonth(deps: BotDeps, actor: Employee, monthText: string): Promise<ActionResult> {
  if (!hasAdminRights(actor.role)) return notice('Only Admin and CEO can access the Export page.');
  const month = parseMonthArg(monthText, deps.clock.now());
  if (month === null) return notice('Month must be in MM/YYYY format, e.g. 11/2026.');
  const label = `${pad(month.month)}/${month.year}`;

  try {
    const file = await exportQueue.run(label, async () => {
      // Quét lại nghỉ phép, ngày lễ trước khi xuất (B15).
      await deps.rescanLeaves();
      // Đọc giờ trong hàng đợi: lượt sau có tên file khác lượt trước.
      return deps.exporter.export(month, deps.clock.now());
    });
    return viewResult({ kind: 'exportReady', month: label, url: file.url });
  } catch (e) {
    deps.logger.error('Xuất bảng công lỗi', { month: label, error: String(e) });
    return notice(`Failed to generate timesheet for ${label}. Error: ${String(e)}`);
  }
}
