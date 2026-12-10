import type { OverviewUnitComparisonDto } from '@hr-portal/contract';

import { RankBar } from '@/components/charts';

const HEADING = 'Unit comparison';

/** Tỷ lệ 0..1 thành `92.0%` như số của báo cáo; `null` (Unit không có ca để tính) là `—`, không phải 0%. */
const percent = (v: number | null) => (v === null ? '—' : `${(Math.round(v * 1000) / 10).toFixed(1)}%`);

function Rate({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-3">
        <RankBar value={value ?? 0} max={1} className="flex-1" />
        <span className="w-14 text-right font-mono text-sm text-foreground tabular-nums">{percent(value)}</span>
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
    <section aria-labelledby="overview-unit-comparison" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="overview-unit-comparison" className="label-caps text-label">
          {HEADING}
        </h2>
        <p className="label-caps text-muted-foreground">This week so far</p>
      </div>
      <ul className="@container divide-y overflow-hidden rounded-md border bg-card">
        {block.units.map((u) => (
          <li key={u.unit} className="grid gap-x-6 gap-y-1.5 px-3.5 py-2.5 @xl:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,1fr)] @xl:items-center">
            <span className="text-sm font-medium text-foreground">{u.unit}</span>
            <dl className="contents">
              <Rate label="Attendance" value={u.attendance} />
              <Rate label="On-time" value={u.onTime} />
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
