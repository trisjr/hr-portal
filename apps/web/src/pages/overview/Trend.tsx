import type { OverviewTrendDto, ReportFigureDto } from '@hr-portal/contract';
import type { ReactNode } from 'react';

import { Meter, Sparkline } from '@/components/charts';

const HEADING = '5-day trend';

/**
 * Một tỷ lệ: giá trị hôm nay (chữ server đã định dạng, `—` khi mẫu số 0) cạnh sparkline 5 ngày, meter có vạch hôm trước
 * bên dưới. Không tô tốt/xấu vì chưa có mục tiêu.
 */
function RateCell({ label, figure, children }: { label: string; figure: ReportFigureDto; children?: ReactNode }) {
  const trend = figure.trend ?? [];
  const today = trend.at(-1)?.display ?? '—';
  const compare = figure.compare;
  return (
    <div className="flex min-w-44 flex-1 flex-col gap-2 bg-card px-3.5 py-3">
      <dt className="label-caps text-muted-foreground">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
          <span className="font-mono text-2xl leading-none font-semibold tracking-tight whitespace-nowrap text-foreground tabular-nums">
            {today}
          </span>
          <Sparkline points={trend.map((p) => p.value)} />
        </span>
        {figure.max !== undefined && (
          <span className="mt-1.5 block">
            <Meter value={figure.value} max={figure.max} compare={compare?.value} />
          </span>
        )}
        {compare !== undefined && (
          <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span aria-hidden="true" className="h-2.5 w-0.5 bg-chart-target" />
            {compare.label} {compare.display}
          </span>
        )}
        {children}
        {trend.length > 0 && <span className="sr-only">Trend: {trend.map((p) => `${p.label} ${p.display}`).join(', ')}</span>}
      </dd>
    </div>
  );
}

/**
 * Khối "5-day trend": On-time và Attendance hôm nay kèm xu hướng 5 ngày làm việc, đúng figure của báo cáo ngày. Head chỉ
 * có On-time của Unit mình. Còn Ca đang mở thì ghi số ca Attendance chưa tính.
 */
export function TrendBlock({ block }: { block: OverviewTrendDto }) {
  const { attendance } = block;
  return (
    <section aria-labelledby="overview-trend" className="flex flex-col gap-2">
      <h2 id="overview-trend" className="label-caps text-label">
        {HEADING}
      </h2>
      <dl className="flex flex-wrap gap-px overflow-hidden rounded-md border bg-border">
        <RateCell label="On-time" figure={block.onTime} />
        {attendance !== undefined && (
          <RateCell label="Attendance" figure={attendance.figure}>
            {attendance.openShifts > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {attendance.openShifts} open {attendance.openShifts === 1 ? 'shift' : 'shifts'} not counted yet
              </span>
            )}
          </RateCell>
        )}
      </dl>
    </section>
  );
}
