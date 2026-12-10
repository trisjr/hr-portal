import type { OverviewTrendDto, ReportFigureDto } from '@hr-portal/contract';

import { MetricStrip, type MetricItem } from '@/components/metric-strip';
import { plural } from '@/lib/format';
import { Block } from './Block';

/** Giá trị hôm nay là chữ server đã định dạng của điểm cuối sparkline (`—` khi mẫu số 0). */
const todayOf = (figure: ReportFigureDto) => figure.trend?.at(-1)?.display ?? '—';

/**
 * Khối "5-day trend": On-time và Attendance hôm nay kèm xu hướng 5 ngày làm việc, đúng figure của báo cáo ngày, trong
 * cùng dải snapshot với báo cáo. Head chỉ có On-time của Unit mình. Còn Ca đang mở thì ghi số ca Attendance chưa tính.
 * Không tô tốt/xấu vì chưa có mục tiêu.
 */
export function TrendBlock({ block }: { block: OverviewTrendDto }) {
  const { attendance } = block;
  const items: MetricItem[] = [{ label: 'On-time', value: todayOf(block.onTime), figure: block.onTime }];
  if (attendance !== undefined) {
    const open = attendance.openShifts > 0 ? ` (${plural(attendance.openShifts, 'open shift')} not counted yet)` : '';
    items.push({ label: 'Attendance', value: `${todayOf(attendance.figure)}${open}`, figure: attendance.figure });
  }
  return (
    <Block id="overview-trend" heading="5-day trend">
      <MetricStrip items={items} />
    </Block>
  );
}
