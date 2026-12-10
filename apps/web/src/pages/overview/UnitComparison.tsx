import type { OverviewUnitComparisonDto, OverviewUnitRateDto } from '@hr-portal/contract';

import { RankBar } from '@/components/charts';
import { Block } from './Block';

/** Một tỷ lệ: thanh 0..1 và chữ server đã định dạng (`—` khi Unit không có ca để tính, không phải 0%). */
function Rate({ label, rate }: { label: string; rate: OverviewUnitRateDto }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-3">
        <RankBar value={rate.value ?? 0} max={1} className="flex-1" />
        <span className="w-14 text-right font-mono text-sm text-foreground tabular-nums">{rate.display}</span>
      </dd>
    </div>
  );
}

/**
 * Khối "Unit comparison" (Admin, CEO, owner): Attendance và On-time từng Unit từ Thứ 2 tới hôm nay, theo thứ tự xếp
 * hạng server gửi. Không tô tốt/xấu vì chưa có mục tiêu.
 */
export function UnitComparisonBlock({ block }: { block: OverviewUnitComparisonDto }) {
  return (
    <Block id="overview-unit-comparison" heading="Unit comparison" aside="This week so far">
      <ul className="@container divide-y overflow-hidden rounded-md border bg-card">
        {block.units.map((u) => (
          <li key={u.unit} className="grid gap-x-6 gap-y-1.5 px-3.5 py-2.5 @xl:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,1fr)] @xl:items-center">
            <span className="text-sm font-medium text-foreground">{u.unit}</span>
            <dl className="contents">
              <Rate label="Attendance" rate={u.attendance} />
              <Rate label="On-time" rate={u.onTime} />
            </dl>
          </li>
        ))}
      </ul>
    </Block>
  );
}
