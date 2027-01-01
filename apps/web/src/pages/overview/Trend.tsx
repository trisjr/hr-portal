import type { OverviewTrendDto, ReportFigureDto } from '@hr-portal/contract';

import { formatShortDay, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Block } from './Block';

type Point = NonNullable<ReportFigureDto['trend']>[number];

/**
 * Một tỷ lệ trên biểu đồ. On-time là màu chuỗi, nét liền, chấm đặc; Attendance là màu chữ chính, nét đứt, vòng rỗng,
 * vẽ sau. Hai tỷ lệ bằng nhau thì On-time vẫn lộ qua khe nét và trong lòng vòng, không đường nào mất. Màu đi theo tỷ lệ:
 * Head chỉ có On-time vẫn là màu đó.
 */
interface Series {
  label: string;
  points: Point[];
  note?: string;
  line: string;
  dash?: string;
  dot: string;
}

const ON_TIME = { label: 'On-time', line: 'text-chart-series', dot: 'bg-chart-series' };
const ATTENDANCE = { label: 'Attendance', line: 'text-chart-target', dash: '3 9', dot: 'border-2 border-chart-target' };

/** Chấm của một đường, dùng cả trên biểu đồ lẫn làm chú thích. */
const DOT = 'size-2.5 shrink-0 rounded-full';

/**
 * Hai đầu trục dọc theo phần trăm, tròn 10%: ôm dữ liệu nhưng cao ít nhất 20 điểm, để chênh lệch nhỏ không bị phóng
 * thành vách.
 */
function axisOf(values: number[]): { lo: number; hi: number } {
  const percents = values.map((v) => Math.round(v * 1000) / 10);
  const lo = Math.min(Math.floor(Math.min(...percents) / 10) * 10, 80);
  const hi = Math.max(Math.ceil(Math.max(...percents) / 10) * 10, lo + 20);
  return { lo, hi };
}

/** Đường nối các điểm có số theo toạ độ 0..100; điểm `null` làm đứt đường. */
function pathOf(points: Point[], x: (i: number) => number, y: (v: number) => number): string {
  return points
    .map((p, i) => (p.value === null ? '' : `${i > 0 && points[i - 1]!.value !== null ? 'L' : 'M'}${x(i)} ${y(p.value)}`))
    .join('');
}

/** Cột đầu của biểu đồ và của bảng dưới nó rộng như nhau, nên mỗi ngày của bảng nằm ngay dưới điểm của ngày đó. */
const AXIS_WIDTH = 'w-10';

/** Biểu đồ đường 5 ngày, ngay dưới là bảng số của từng ngày (cũng là bản đọc cho trình đọc màn hình). */
function TrendChart({ series }: { series: Series[] }) {
  const days = series[0]!.points;
  const { lo, hi } = axisOf(series.flatMap((s) => s.points.flatMap((p) => p.value ?? [])));
  const x = (i: number) => ((i + 0.5) * 100) / days.length;
  const y = (v: number) => (1 - (v * 100 - lo) / (hi - lo)) * 100;
  const ticks = [hi, (hi + lo) / 2, lo];
  const marks = series.flatMap((s) =>
    s.points.flatMap((p, i) =>
      p.value === null ? [] : { key: `${s.label} ${p.label}`, dot: s.dot, at: { left: `${x(i)}%`, top: `${y(p.value)}%` } },
    ),
  );
  return (
    <div className="min-w-0 flex-1">
      <div aria-hidden="true" className="flex py-2">
        <div className={cn('relative h-32 shrink-0', AXIS_WIDTH)}>
          {ticks.map((t) => (
            <span
              key={t}
              style={{ top: `${y(t / 100)}%` }}
              className="absolute left-0 -translate-y-1/2 font-mono text-[11px] leading-none text-muted-foreground tabular-nums"
            >
              {t}%
            </span>
          ))}
        </div>
        <div className="relative h-32 min-w-0 flex-1">
          {ticks.map((t) => (
            <span key={t} style={{ top: `${y(t / 100)}%` }} className="absolute inset-x-0 h-px bg-chart-track" />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {series.map((s) => (
              <path
                key={s.label}
                d={pathOf(s.points, x, y)}
                className={s.line}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray={s.dash}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {/* Nền của mọi chấm nằm dưới mọi chấm, nên chấm này không che chấm kia. */}
          {marks.map((m) => (
            <span key={m.key} style={m.at} className="absolute size-3.5 -translate-1/2 rounded-full bg-card" />
          ))}
          {marks.map((m) => (
            <span key={m.key} style={m.at} className={cn('absolute -translate-1/2', DOT, m.dot)} />
          ))}
        </div>
      </div>
      <table className="w-full table-fixed text-center text-xs tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <td className={AXIS_WIDTH} />
            {days.map((d) => (
              <th key={d.label} scope="col" className="px-0.5 pb-1 font-normal last:text-foreground">
                {/* Cột hẹp: mọi ngày cùng xuống hai dòng, không dòng nào lẻ. */}
                <span className="mx-auto block max-w-[6ch] @md:max-w-none">{shortDay(d.label)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono text-subtle-foreground">
          {series.map((s) => (
            <tr key={s.label}>
              <th scope="row" className="py-0.5">
                <span aria-hidden="true" className={cn('block', DOT, s.dot)} />
                <span className="sr-only">{s.label}</span>
              </th>
              {s.points.map((p) => (
                <td key={p.label} className="py-0.5 last:font-semibold last:text-foreground">
                  {p.display}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Nhãn ngày server gửi (`09/12/2026`) thành `Wed 09/12`; nhãn dạng khác giữ nguyên. */
function shortDay(label: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(label);
  return m === null ? label : formatShortDay(`${m[3]}-${m[2]}-${m[1]}`);
}

/**
 * Khối "5-day trend": On-time và Attendance hôm nay kèm 5 ngày làm việc gần nhất, đúng figure của báo cáo ngày. Hai tỷ
 * lệ chung một trục. Head chỉ có On-time của Unit mình. Còn Ca đang mở thì ghi số ca Attendance chưa tính. Không tô
 * tốt/xấu vì chưa có mục tiêu. Số hôm nay là chữ server của điểm cuối (`—` khi mẫu số 0).
 */
export function TrendBlock({ block }: { block: OverviewTrendDto }) {
  const { onTime, attendance } = block;
  const series: Series[] = [{ ...ON_TIME, points: onTime.trend ?? [] }];
  if (attendance !== undefined) {
    const { figure, openShifts } = attendance;
    series.push({
      ...ATTENDANCE,
      points: figure.trend ?? [],
      note: openShifts > 0 ? `${plural(openShifts, 'open shift')} not counted yet` : undefined,
    });
  }
  const charted = series.filter((s) => s.points.some((p) => p.value !== null));
  return (
    <Block id="overview-trend" heading="5-day trend">
      <div className="flex flex-col gap-4 @lg:flex-row @lg:gap-6">
        <dl className="grid grid-cols-2 content-start gap-4 @lg:w-40 @lg:shrink-0 @lg:grid-cols-1">
          {series.map((s) => {
            const today = s.points.at(-1)?.display ?? '—';
            return (
              <div key={s.label} className="flex flex-col gap-1">
                <dt className="flex items-center gap-1.5 text-[13px] leading-5 text-subtle-foreground">
                  <span aria-hidden="true" className={cn(DOT, s.dot)} />
                  {s.label}
                </dt>
                <dd className="flex flex-col gap-1">
                  <span className={cn('font-display text-[2rem] leading-none font-semibold tabular-nums', today === '—' && 'text-muted-foreground')}>
                    {today}
                  </span>
                  {s.note !== undefined && <span className="text-[13px] leading-5 text-muted-foreground tabular-nums">{s.note}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
        {charted.length > 0 && <TrendChart series={charted} />}
      </div>
    </Block>
  );
}
