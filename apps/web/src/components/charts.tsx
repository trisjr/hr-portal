import type { ReportTone } from '@hr-portal/contract';

import { cn } from '@/lib/utils';

/**
 * Mark của chart báo cáo (DESIGN.md "Chart"): khối màu đặc, phẳng, góc 2px, không viền, bóng hay gradient. Màu theo
 * `tone` server gửi; không có tone thì là màu chuỗi (Label Blue). Không có amber: amber chỉ để mời bấm.
 */
export const TONE_FILL: Record<ReportTone, string> = {
  good: 'bg-success',
  warning: 'bg-warning',
  critical: 'bg-destructive',
  neutral: 'bg-chart-neutral',
};

export const fillOf = (tone: ReportTone | undefined) => (tone === undefined ? 'bg-chart-series' : TONE_FILL[tone]);

/** Chữ của số theo tone: chỉ cảnh báo và nghiêm trọng mới đổi màu, còn lại giữ màu chữ chính. */
export const TONE_TEXT: Record<ReportTone, string> = {
  good: 'text-foreground',
  neutral: 'text-foreground',
  warning: 'text-warning',
  critical: 'text-destructive',
};

/** Ô mã chữ trong lưới: ô bình thường chỉ có chữ, ô có tín hiệu mới có nền mềm. */
export const TONE_CHIP: Record<ReportTone, string> = {
  good: 'text-subtle-foreground',
  neutral: 'bg-muted text-muted-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  critical: 'bg-destructive-soft text-destructive-soft-foreground',
};

const share = (n: number, max: number) => `${max > 0 ? Math.min(Math.max(n / max, 0), 1) * 100 : 0}%`;

/** Meter: rãnh 6px, phần đầy theo `value / max`; `compare` là vạch đứng 2px màu chữ chính (vd kỳ trước). */
export function Meter({
  value,
  max,
  tone,
  compare,
}: {
  value: number | null;
  max: number;
  tone?: ReportTone;
  compare?: number;
}) {
  return (
    <div aria-hidden="true" className="relative flex h-3 items-center">
      <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-chart-track">
        {value !== null && <div className={cn('h-full rounded-[2px]', fillOf(tone))} style={{ width: share(value, max) }} />}
      </div>
      {compare !== undefined && (
        <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-chart-target" style={{ left: share(compare, max) }} />
      )}
    </div>
  );
}

/**
 * Sparkline (mặc định 56×18): đường 1.5px màu chuỗi, chấm ở kỳ đang xem; điểm `null` làm đứt đường. Thang theo dữ liệu
 * nhưng khoảng tối thiểu 10% giá trị lớn nhất, để chênh lệch nhỏ không bị phóng thành vách.
 */
export function Sparkline({ points, width: W = 56, height: H = 18 }: { points: (number | null)[]; width?: number; height?: number }) {
  const known = points.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const PAD = 2;
  let lo = Math.min(...known);
  let hi = Math.max(...known);
  const span = Math.max(hi - lo, Math.max(Math.abs(hi), Math.abs(lo)) * 0.1, 1e-6);
  const mid = (hi + lo) / 2;
  lo = mid - span / 2;
  hi = mid + span / 2;
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / Math.max(points.length - 1, 1);
  const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo)) * (H - 2 * PAD);

  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  points.forEach((v, i) => {
    if (v === null) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else run.push([x(i), y(v)]);
  });
  if (run.length > 0) runs.push(run);
  const last = points.at(-1);

  return (
    <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="shrink-0 overflow-visible text-chart-series">
      {runs.map((r, i) =>
        r.length === 1 ? (
          <circle key={i} cx={r[0]![0]} cy={r[0]![1]} r={1.25} fill="currentColor" />
        ) : (
          <polyline
            key={i}
            points={r.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
      {last !== null && last !== undefined && <circle cx={x(points.length - 1)} cy={y(last)} r={2.25} fill="currentColor" />}
    </svg>
  );
}

/**
 * Thanh xếp chồng, chiều cao theo `className`: các phần theo thứ tự, ngăn bằng khe 2px màu panel, phần `open` là rãnh trống ở cuối.
 * `scale` là tổng lớn nhất của các thanh cùng chart, để độ dài so được giữa các hàng.
 */
export function StackedBar({
  values,
  tones,
  open,
  scale,
  className,
}: {
  values: number[];
  tones: ReportTone[];
  open: number;
  scale: number;
  className: string;
}) {
  const total = values.reduce((sum, v) => sum + v, 0) + open;
  return (
    <div aria-hidden="true" className={cn('min-w-0', className)}>
      <div className="flex h-full gap-0.5" style={{ width: share(total, scale) }}>
        {values.map((v, i) =>
          v > 0 ? (
            <div
              key={i}
              className={cn('min-w-0.5 rounded-[2px]', TONE_FILL[tones[i] ?? 'neutral'])}
              style={{ flexGrow: v, flexBasis: 0 }}
            />
          ) : null,
        )}
        {open > 0 && <div className="min-w-0.5 rounded-[2px] bg-chart-track" style={{ flexGrow: open, flexBasis: 0 }} />}
      </div>
    </div>
  );
}

/** Thanh ngang cao 8px trên rãnh, dài theo `value / max`. */
export function RankBar({ value, max, tone, className }: { value: number; max: number; tone?: ReportTone; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('h-2 min-w-0 overflow-hidden rounded-[2px] bg-chart-track', className)}>
      {value > 0 && <div className={cn('h-full rounded-[2px]', fillOf(tone))} style={{ width: share(value, max) }} />}
    </div>
  );
}
