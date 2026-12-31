import type { TodayDto } from '@hr-portal/contract';
import { Fragment } from 'react';

import { arc, deg, f, GEOMETRY, leader, modules, polar } from '@/components/DayRing';
import { dayCount, formatShortDay, formatTime, formatWeekday, todayVn } from '@/lib/format';
import { cn } from '@/lib/utils';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Khe mỗi bên đỉnh, theo phút của mặt 12 giờ (24 phút là 12°), để đầu và cuối đợt nghỉ không chạm nhau. */
const LEAD = 24;
/** Khe mỗi bên một ngày nghỉ, theo phút của mặt. */
const INSET = 2;

/** Thời gian còn lại, làm tròn xuống: `2d 23h`, dưới một ngày thì `15h 30m`. */
function timeLeft(ms: number): string {
  const hours = Math.floor(ms / HOUR_MS);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return `${hours}h ${String(Math.floor((ms % HOUR_MS) / 60_000)).padStart(2, '0')}m`;
}

/**
 * Vòng đợt nghỉ: vòng ngày giãn ra cho cả đợt nghỉ, chạy theo chiều kim đồng hồ từ 0 giờ ngày nghỉ đầu tiên tới giờ
 * bắt đầu ca kế tiếp, đúng tỷ lệ thời gian. Mỗi ngày nghỉ là một cung module; module còn lại sáng Label Blue và tắt dần theo
 * kim, nên phần sáng khớp với thời gian còn lại ghi ở lõi. Ca kế tiếp là điểm Label Blue ở cuối vòng, có callout như vòng ngày.
 */
export function TimeOffRing({
  timeOff,
  now,
  roomy = false,
}: {
  timeOff: NonNullable<TodayDto['timeOff']>;
  now: Date;
  /** Bản cao hơn, cho cột riêng trên desktop. */
  roomy?: boolean;
}) {
  const g = GEOMETRY[roomy ? 'roomy' : 'compact'];
  const start = Date.parse(`${timeOff.from}T00:00:00+07:00`);
  const end = Date.parse(timeOff.next.startsAt);
  const at = Math.min(Math.max(now.getTime(), start), end);
  /** Thời điểm trong đợt nghỉ đổi ra phút của mặt 12 giờ, để dùng chung hình học với vòng ngày. */
  const place = (ms: number) => LEAD + ((ms - start) / (end - start)) * (720 - 2 * LEAD);

  const count = dayCount(timeOff.from, timeOff.to);
  // Module là số giờ chẵn, cả vòng không quá 48 module để không nhỏ hơn module của vòng ngày; quá 24 ngày thì mỗi ngày một module.
  const perDay = [24, 12, 8, 6, 4, 3, 2].find((n) => n * count <= 48) ?? 1;
  const inset = perDay === 1 ? 0 : INSET;
  const size = (place(start + DAY_MS) - LEAD - 2 * inset) / perDay;
  const days = Array.from({ length: count }, (_, i) => {
    const midnight = start + i * DAY_MS;
    const from = place(midnight) + inset;
    const passed = Math.floor(Math.min(1, Math.max(0, (at - midnight) / DAY_MS)) * perDay);
    return { date: todayVn(new Date(midnight)), from, to: from + size * perDay, split: from + size * passed };
  });
  const today = Math.min(count, Math.floor((at - start) / DAY_MS) + 1);

  const next = place(end);
  // Từ 0 giờ ngày đi làm lại tới giờ vào ca chỉ có trên vòng thang giờ, chia module vừa khít đoạn này.
  const dawn = place(start + count * DAY_MS);
  const dawnSize = (next - dawn) / Math.max(1, Math.round((next - dawn) / size));

  const point = polar(g, g.R, deg(next));
  const returnDay = todayVn(new Date(end));
  const time = formatTime(timeOff.next.startsAt);
  // Bản gọn ghi đủ ngày tháng thì chữ chạm vỏ vòng; panel phía trên đã ghi ngày.
  const value = `${roomy ? formatShortDay(returnDay) : formatWeekday(returnDay)} ${time}`;
  const line = leader(g, { key: 'next', name: 'Next shift', value, late: false }, next);
  // Kim dừng ở mép cung, không chạm nhãn ngày.
  const hand = [polar(g, g.R - g.hand[0], deg(place(at))), polar(g, g.R + g.band / 2, deg(place(at)))] as const;
  const left = timeLeft(end - at);

  return (
    <svg
      viewBox={`0 0 ${g.W} ${g.H}`}
      role="img"
      aria-label={`Time off: day ${today} of ${count}, ${left} left. Next shift ${formatShortDay(returnDay)} ${time}`}
      className="block h-auto w-full font-mono uppercase select-none"
    >
      <circle cx={g.CX} cy={g.CY} r={g.SHELL} className="fill-none stroke-border" />
      <circle cx={g.CX} cy={g.CY} r={g.CORE} className="fill-none stroke-border" />

      {/* Vòng thang giờ rồi cung ngày nghỉ, cùng cách chia module; ở cả hai, phần còn lại sáng hơn phần đã qua. */}
      {[
        { r: g.dial, width: g.dialBand, gap: 1.5, passed: 'stroke-module opacity-45', left: 'stroke-module' },
        { r: g.R, width: g.band, gap: 2, passed: 'stroke-module', left: 'stroke-label' },
      ].map((layer) => (
        <g key={layer.r} fill="none" strokeWidth={layer.width} strokeDasharray={modules(layer.r, layer.gap, size)}>
          {days.map((d) => (
            <Fragment key={d.date}>
              {d.split > d.from && <path d={arc(g, d.from, d.split, layer.r)} className={layer.passed} />}
              {d.split < d.to && <path d={arc(g, d.split, d.to, layer.r)} className={layer.left} />}
            </Fragment>
          ))}
        </g>
      ))}
      <path
        d={arc(g, dawn, next, g.dial)}
        fill="none"
        strokeWidth={g.dialBand}
        strokeDasharray={modules(g.dial, 1.5, dawnSize)}
        className="stroke-module"
      />

      {/* Nhãn ngày giữa cung và vỏ: tên thứ, quá một tuần thì số ngày vì tên thứ lặp lại. Bản gọn không đủ chỗ. */}
      {roomy &&
        days.map((d, i) => {
          if (i % Math.ceil(count / 31) !== 0) return null;
          const p = polar(g, (g.R + g.band / 2 + g.SHELL) / 2, deg((d.from + d.to) / 2));
          return (
            <text
              key={d.date}
              x={f(p.x)}
              y={f(p.y)}
              textAnchor="middle"
              dominantBaseline="central"
              style={{ fontSize: g.nameSize, letterSpacing: g.nameTracking }}
              className={cn('font-semibold', i + 1 === today ? 'fill-foreground' : i + 1 < today ? 'fill-muted-foreground' : 'fill-label')}
            >
              {count > 7 ? d.date.slice(8) : formatWeekday(d.date)}
            </text>
          );
        })}

      <g className="fill-foreground stroke-foreground">
        <line x1={f(hand[0].x)} y1={f(hand[0].y)} x2={f(hand[1].x)} y2={f(hand[1].y)} strokeWidth={1.5} />
        <circle cx={f(hand[0].x)} cy={f(hand[0].y)} r={2} className="stroke-none" />
      </g>

      <path d={line.d} className="fill-none stroke-muted-foreground opacity-70" />
      <circle cx={f(line.end.x)} cy={f(line.end.y)} r={2} className="fill-muted-foreground" />
      <circle cx={f(point.x)} cy={f(point.y)} r={g.dot} className="fill-label" />
      <text x={g.pad} y={line.row.name} style={{ fontSize: g.nameSize, letterSpacing: g.nameTracking }} className="fill-label font-semibold">
        Next shift
      </text>
      <text x={g.pad} y={line.row.value} style={{ fontSize: g.valueSize }} className="fill-foreground font-semibold">
        {value}
      </text>

      <text x={g.CX} y={g.CY + (roomy ? 10 : 1)} textAnchor="middle" className={cn('fill-foreground font-semibold', g.clock)}>
        {left}
      </text>
      <text x={g.CX} y={g.CY + (roomy ? 30 : 16)} textAnchor="middle" className="fill-muted-foreground text-[11px] tracking-[0.14em]">
        left
      </text>
    </svg>
  );
}
