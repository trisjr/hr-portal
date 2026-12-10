import type { OverviewHealthDto } from '@hr-portal/contract';
import { dataErrors, notificationFailures } from '../reports/metrics/data-errors.js';
import { CARD_KIND_LABELS } from '../shared/model/enums.js';
import type { OverviewContext } from './context.js';

/**
 * Khối "Operational health": thông báo gửi lỗi và lỗi dữ liệu của hôm nay, đúng hai truy vấn của báo cáo ngày Admin
 * (`adminDailyData`). Head không có khối này.
 */
export function healthBlock(c: OverviewContext): OverviewHealthDto | undefined {
  if (c.input.audience.role === 'Head') return undefined;
  const { dataset, rules, ctx } = c.input;
  return {
    notificationFailures: notificationFailures(dataset, c.today, ctx.now).map((n) => ({
      recipient: n.recipient,
      type: CARD_KIND_LABELS[n.kind],
      error: n.error,
    })),
    dataErrors: dataErrors(dataset, c.today, rules).map((e) => e.text),
  };
}
