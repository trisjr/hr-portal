// Chốt công tháng (design mục 12, Q15, p1-decisions B14, J).
import { ExportNameConflictError } from '../shared/ports/export-store.js';
import { cardKey, type CardIntent } from '../shared/ports/card-sender.js';
import { adminTargets } from './recipients.js';
import { monthLabel } from './schedule.js';
import { sendAdminAlert, sendOnce } from './send.js';
import type { JobContext, RunMode, Slot } from './types.js';

/**
 * Xuất bảng công tháng `slot.month` rồi gửi `EXPORT_READY` tới mọi Admin `Active` và owner. `workDate` của thẻ
 * ghim bằng ngày chốt. Tra nhật ký trước khi xuất: mọi người nhận đã `SENT` thì bỏ qua; đã có dòng nhật ký của
 * bất kỳ người nhận nào mang link (gửi dở) thì gửi tiếp link đó, không xuất file mới. Trùng tên file thì báo Admin
 * và không thử lại ngay. Lỗi khác ném ra để slot thử lại. Trả `false` khi còn thẻ `SENDING` mới (slot chạy lại sau).
 */
export async function closeMonth(
  ctx: JobContext,
  slot: Slot,
  mode: RunMode,
  rescan: () => Promise<void>,
): Promise<boolean> {
  if (slot.month === null) throw new Error(`Slot ${slot.id} thiếu tháng`);
  const month = slot.month;
  const label = monthLabel(month);
  const targets = adminTargets(await ctx.employees.list(), ctx.config.ownerEmail);
  const keyIntent: CardIntent = { kind: 'EXPORT_READY', workDate: slot.workDate, month: label, url: '' };
  const existing = await Promise.all(targets.map((t) => ctx.botState.getCard(cardKey(t, keyIntent))));
  if (existing.every((e) => e?.status === 'SENT')) return true;

  let url: string | null = null;
  for (const e of existing) {
    if (e?.intent.kind === 'EXPORT_READY' && e.intent.url !== '') {
      url = e.intent.url;
      break;
    }
  }
  if (url === null) {
    // Quét lại nghỉ phép, ngày lễ trước khi chốt (design mục 5).
    await rescan();
    try {
      url = (await ctx.exporter.export(month, ctx.clock.now())).url;
    } catch (e) {
      if (!(e instanceof ExportNameConflictError)) throw e;
      ctx.logger.error('Chốt công tháng trùng tên file', { month: label, fileName: e.fileName });
      await sendAdminAlert(
        ctx,
        { workDate: slot.workDate, mode, now: ctx.clock.now() },
        `MONTH-CLOSE-CONFLICT-${month.year}-${month.month}`,
        `Month-end export for ${label} failed: ${e.message}. Bot will not retry; open the Export page to export ${label} again.`,
      );
      return true;
    }
  }
  const exportUrl = url;
  const result = await sendOnce(
    ctx,
    { label: slot.id, workDate: slot.workDate, mode, now: ctx.clock.now() },
    targets.map((target) => ({ target, intent: { ...keyIntent, url: exportUrl } })),
  );
  return result.deferred.length === 0;
}
