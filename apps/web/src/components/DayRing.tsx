import type { ShiftName, TodayDto, TodayPunchDto } from '@hr-portal/contract';

import type { PunchTone } from '@/components/view-cards/shared';
import { formatTime, formatTimeSeconds, vnMinutes } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Một mốc chấm công đặt trên vòng ngày. */
export interface DaySlot {
  key: string;
  shift: ShiftName;
  /** Tên callout, ví dụ "Morning in". */
  name: string;
  tone: PunchTone;
  /** Phút trong ngày (giờ VN) của điểm track: giờ đã ghi, chưa ghi thì giờ danh nghĩa của mốc. */
  minute: number;
  /** Giá trị callout: giờ đã ghi, "Open now", "Opens 17:30", "Ends 12:00" (Out sớm), "Not recorded" (hết hạn). */
  value: string;
  late: boolean;
  /** Giờ đã ghi (ISO). */
  at: string | null;
}

const hm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Các mốc của ngày từ dữ liệu trang Hôm nay, cùng trạng thái với thẻ chấm công. */
export function daySlots(punches: TodayPunchDto[], shifts: TodayDto['shifts']): DaySlot[] {
  const slots: DaySlot[] = [];
  for (const { view } of punches) {
    if (view.kind !== 'checkIn' && view.kind !== 'checkOut') continue;
    const { shift } = view.view;
    const isIn = view.kind === 'checkIn';
    let at: string | null = null;
    let late = false;
    if (view.kind === 'checkIn' && view.view.state.kind === 'done') {
      at = view.view.state.inAt;
      late = view.view.state.late.kind !== 'none';
    } else if (view.kind === 'checkOut' && view.view.state.kind === 'done') {
      at = view.view.state.outAt;
    }
    const kind = view.view.state.kind;
    const opensAt = view.view.state.kind === 'notOpen' ? view.view.state.opensAt : null;
    // Out sớm (`early`): khung Out chưa mở nên vẫn là mốc sắp tới, dù đã bấm được kèm ghi chú.
    const endsAt = view.kind === 'checkOut' && view.view.state.kind === 'early' ? view.view.state.endsAt : null;
    const tone: PunchTone =
      opensAt !== null || endsAt !== null ? 'upcoming' : kind === 'done' ? 'recorded' : kind === 'expired' ? 'expired' : 'open';
    const hours = shift === 'MORNING' ? shifts.morning : shifts.afternoon;
    slots.push({
      key: `${view.kind}-${shift}`,
      shift,
      name: `${shift === 'MORNING' ? 'Morning' : 'Afternoon'} ${isIn ? 'in' : 'out'}`,
      tone,
      minute: vnMinutes(at) ?? hm(isIn ? hours.start : hours.end),
      value:
        tone === 'upcoming'
          ? endsAt !== null
            ? `Ends ${formatTime(endsAt)}`
            : `Opens ${formatTime(opensAt)}`
          : tone === 'recorded'
            ? formatTime(at)
            : tone === 'expired'
              ? 'Not recorded'
              : 'Open now',
      late,
      at,
    });
  }
  return slots;
}

// Mặt 12 giờ: 12 giờ ở đỉnh, ca sáng là cung bên trái, ca chiều là cung bên phải. Mỗi module là 15 phút (7,5°).
const MODULE = 15;

interface Geometry {
  W: number;
  H: number;
  /** Lề ngang của callout: bản gọn bằng lề chữ của panel chứa nó, bản lớn đứng trần nên sát mép cột. */
  pad: number;
  CX: number;
  CY: number;
  /** Cung ca; vòng thang giờ bên trong; vỏ ngoài cùng; lõi đồng hồ. */
  R: number;
  SHELL: number;
  CORE: number;
  dial: number;
  dialBand: number;
  /** Khối calorimeter ngoài cung: bán kính lớp trong, bề dày mỗi lớp, khe giữa các lớp. */
  wedge: { from: number; layer: number; gap: number };
  /** Đoạn leader đi thẳng ra ngoài vỏ trước khi gấp. */
  stub: number;
  /** Khoảng từ vỏ ra làn dọc của leader khi điểm track nằm khác nửa với callout. */
  gutter: number;
  rows: Record<'top' | 'bottom', { name: number; value: number; lead: number; edge: number }>;
  /** Bề dày cung và bán kính điểm track, quầng của điểm đang mở, nét track. */
  band: number;
  dot: number;
  halo: number;
  trackWidth: number;
  /** Kim tính lùi vào và vươn ra từ cung. */
  hand: readonly [number, number];
  /** Cỡ chữ callout (px của viewBox; mỗi bản vẽ gần 1:1 với px màn hình). */
  nameSize: number;
  nameTracking: string;
  valueSize: number;
  clock: string;
  clockY: number;
  /** Dòng múi giờ dưới đồng hồ; bản gọn không đủ chỗ cho cỡ chữ đọc được nên bỏ. */
  zone: { className: string; y: number } | null;
}

/**
 * Hai cỡ vòng: `compact` thấp để trên điện thoại nút chấm công vẫn nằm trong tầm ngón cái, `roomy` vuông và lớn
 * khi vòng có cột riêng trên desktop. Từ trong ra: lõi đồng hồ, vòng thang giờ, cung ca, khối calorimeter, vỏ.
 */
const GEOMETRY: Record<'compact' | 'roomy', Geometry> = {
  compact: {
    W: 356,
    H: 166,
    pad: 14,
    CX: 178,
    CY: 86,
    R: 58,
    SHELL: 78,
    CORE: 38,
    dial: 45,
    dialBand: 3,
    wedge: { from: 65, layer: 3, gap: 1.2 },
    stub: 2,
    gutter: 8,
    rows: {
      top: { name: 18, value: 35, lead: 14, edge: 43 },
      bottom: { name: 142, value: 159, lead: 138, edge: 129 },
    },
    band: 7,
    dot: 5.5,
    halo: 9,
    trackWidth: 1,
    hand: [12, 6],
    nameSize: 11,
    // Hẹp hơn 0.12em của Label để "AFTERNOON OUT" không chạm vỏ vòng.
    nameTracking: '0.08em',
    valueSize: 13,
    clock: 'text-[14px]',
    clockY: 5,
    zone: null,
  },
  // Vuông, vòng gần kín cột; callout vẫn ở bốn góc, ngoài vỏ.
  roomy: {
    W: 448,
    H: 448,
    pad: 0,
    CX: 224,
    CY: 224,
    R: 146,
    SHELL: 192,
    CORE: 88,
    dial: 106,
    dialBand: 6,
    wedge: { from: 160, layer: 7, gap: 1.5 },
    stub: 4,
    gutter: 10,
    rows: {
      top: { name: 18, value: 37, lead: 14, edge: 47 },
      bottom: { name: 421, value: 440, lead: 417, edge: 407 },
    },
    band: 16,
    dot: 7.5,
    halo: 13,
    trackWidth: 1.5,
    hand: [30, 12],
    nameSize: 12,
    nameTracking: '0.12em',
    valueSize: 14,
    clock: 'text-[30px]',
    clockY: 10,
    zone: { className: 'text-[11px]', y: 30 },
  },
};

/** Callout của mỗi mốc nằm cố định ở một góc: sáng bên trái, chiều bên phải. */
const CORNER: Record<string, { left: boolean; top: boolean }> = {
  'checkIn-MORNING': { left: true, top: false },
  'checkOut-MORNING': { left: true, top: true },
  'checkIn-AFTERNOON': { left: false, top: true },
  'checkOut-AFTERNOON': { left: false, top: false },
};

const deg = (minute: number) => ((((minute % 720) + 720) % 720) / 720) * 360;
const polar = (g: Geometry, r: number, d: number) => ({
  x: g.CX + r * Math.sin((d * Math.PI) / 180),
  y: g.CY - r * Math.cos((d * Math.PI) / 180),
});
const f = (n: number) => n.toFixed(1);

function arc(g: Geometry, from: number, to: number, r = g.R) {
  const span = (to - from) / 2;
  const a = polar(g, r, deg(from));
  const b = polar(g, r, deg(from) + span);
  return `M${f(a.x)} ${f(a.y)}A${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${f(b.x)} ${f(b.y)}`;
}

/** Viền của cung ca, không tô: đi theo mép ngoài rồi quay về theo mép trong. */
function slot(g: Geometry, from: number, to: number) {
  const inner = g.R - g.band / 2;
  const outer = g.R + g.band / 2;
  const span = (to - from) / 2;
  const end = polar(g, inner, deg(from) + span);
  const start = polar(g, inner, deg(from));
  return `${arc(g, from, to, outer)}L${f(end.x)} ${f(end.y)}A${inner} ${inner} 0 ${span > 180 ? 1 : 0} 0 ${f(start.x)} ${f(start.y)}Z`;
}

/** Nét đứt chia một vòng bán kính `r` thành module 15 phút, khe `gap`. */
const modules = (r: number, gap: number) => `${((Math.PI * r) / 24 - gap).toFixed(2)} ${gap}`;

/** Module đã làm (từ giờ vào tới giờ ra, hoặc tới giờ hiện tại) và đoạn đi muộn của một ca (số lớp calorimeter theo số phút). */
function track(g: Geometry, shift: ShiftName, start: number, end: number, slots: DaySlot[], now: number) {
  const inSlot = slots.find((s) => s.key === `checkIn-${shift}`);
  if (inSlot === undefined || inSlot.tone !== 'recorded' || inSlot.at === null) return null;
  const outSlot = slots.find((s) => s.key === `checkOut-${shift}`);
  const from = Math.max(start, Math.min(end, inSlot.minute));
  const to = Math.min(end, outSlot?.tone === 'recorded' && outSlot.at !== null ? outSlot.minute : now);
  const floor = (m: number) => start + Math.floor((m - start) / MODULE) * MODULE;
  const ceil = (m: number) => Math.min(end, start + Math.ceil((m - start) / MODULE) * MODULE);
  const lateBy = from - start;
  return {
    late: inSlot.late && lateBy > 0 ? { to: ceil(from), layers: lateBy < 15 ? 1 : lateBy < 30 ? 2 : 3 } : null,
    worked: to > from ? arc(g, floor(from), ceil(to)) : null,
  };
}

const TONE = {
  recorded: { fill: 'fill-info', stroke: 'stroke-info' },
  open: { fill: 'fill-primary-ink', stroke: 'stroke-primary-ink' },
  upcoming: { fill: 'fill-muted-foreground', stroke: 'stroke-muted-foreground' },
  expired: { fill: 'fill-destructive', stroke: 'stroke-destructive' },
} satisfies Record<PunchTone, { fill: string; stroke: string }>;

/** Bề rộng ước tính của callout (JetBrains Mono: mỗi ký tự 0.6em). */
const calloutWidth = (g: Geometry, s: DaySlot) =>
  Math.max(s.name.length * g.nameSize * 0.72, (s.value.length + (s.late ? 5 : 0)) * g.valueSize * 0.6);

/** Đường dẫn gấp khúc từ điểm track ra callout ở góc, không cắt qua vòng. */
function leader(g: Geometry, s: DaySlot, minute: number) {
  const { left, top } = CORNER[s.key] ?? { left: true, top: true };
  const row = top ? g.rows.top : g.rows.bottom;
  const d = deg(minute);
  const m = polar(g, g.R, d);
  const p = polar(g, g.SHELL + g.stub, d);
  const ax = left ? g.pad + calloutWidth(g, s) + 6 : g.W - g.pad - calloutWidth(g, s) - 6;
  const sameHalf = top ? p.y < g.CY : p.y > g.CY;
  const sameSide = left ? p.x <= g.CX : p.x >= g.CX;
  let tail: { x: number; y: number }[];
  if (sameHalf && !sameSide) {
    // Điểm track nằm nửa bên kia: ra ngoài vỏ rồi chạy ngang sang callout.
    const y = top ? Math.min(p.y, g.CY - g.SHELL - 2) : Math.min(g.H - 2, Math.max(p.y, g.CY + g.SHELL + 2));
    tail = [
      { x: p.x, y },
      { x: ax, y },
    ];
  } else {
    // Khác nửa trên/dưới thì dạt ra mép trước khi đi dọc, để không cắt qua vòng.
    const x = sameHalf ? p.x : g.CX + (left ? -1 : 1) * (g.SHELL + g.gutter);
    const beyond = sameHalf && (top ? p.y <= row.lead : p.y >= row.lead);
    const inside = left ? x < ax : x > ax;
    tail = [
      ...(sameHalf ? [] : [{ x, y: p.y }]),
      ...(beyond
        ? inside
          ? []
          : [{ x: ax, y: p.y }]
        : inside
          ? [{ x, y: row.edge }]
          : [
              { x, y: row.lead },
              { x: ax, y: row.lead },
            ]),
    ];
  }
  const points = [m, p, ...tail];
  return { d: points.map((q, i) => `${i === 0 ? 'M' : 'L'}${f(q.x)} ${f(q.y)}`).join(''), end: points[points.length - 1]!, left, row };
}

/**
 * Vòng ngày, dựng như lớp detector của ảnh tham chiếu: mặt đồng hồ 12 giờ, hai cung là ca sáng và ca chiều (mỗi module
 * 15 phút), bốn mốc là điểm track có callout ở bốn góc. Module sáng Track Cyan khi đã làm; mốc đã ghi có track thẳng từ
 * lõi ra; đi muộn và mốc hết hạn hiện thành khối calorimeter ngoài cung; kim là giờ hiện tại.
 */
export function DayRing({
  slots,
  shifts,
  now,
  roomy = false,
}: {
  slots: DaySlot[];
  shifts: TodayDto['shifts'];
  now: Date;
  /** Bản cao hơn, cho cột riêng trên desktop. */
  roomy?: boolean;
}) {
  const g = GEOMETRY[roomy ? 'roomy' : 'compact'];
  const nowMin = vnMinutes(now.toISOString()) ?? 0;
  const first = hm(shifts.morning.start);
  // Sau giờ này kim sẽ quay lại trùng cung ca sáng, nên điểm track muộn hơn dừng ở đây (callout vẫn ghi giờ thật).
  const last = first + 720 - 30;
  const place = (minute: number) => Math.min(minute, last);
  const showHand = nowMin >= first - 90 && nowMin <= last;
  const hand = [polar(g, g.R - g.hand[0], deg(nowMin)), polar(g, g.R + g.hand[1], deg(nowMin))] as const;
  // Vòng thang giờ: module từ đầu ngày làm việc tới giờ hiện tại sáng hơn phần còn lại.
  const elapsed = Math.min(last, first + Math.floor((nowMin - first) / MODULE) * MODULE);

  const present = (['MORNING', 'AFTERNOON'] as const)
    .filter((shift) => slots.some((s) => s.shift === shift))
    .map((shift) => {
      const hours = shift === 'MORNING' ? shifts.morning : shifts.afternoon;
      const start = hm(hours.start);
      const end = hm(hours.end);
      return { shift, start, end, base: arc(g, start, end), track: track(g, shift, start, end, slots, nowMin) };
    });

  // Khối calorimeter: đi muộn (cam, số lớp theo số phút) phủ từ đầu ca tới giờ vào; mốc hết hạn (đỏ, đủ 3 lớp) phủ module của mốc.
  const wedges = [
    ...present.flatMap(({ shift, start, track: t }) =>
      t?.late ? [{ key: `late-${shift}`, from: start, to: t.late.to, layers: t.late.layers, tone: 'stroke-warning' }] : [],
    ),
    ...slots.flatMap((s) => {
      if (s.tone !== 'expired') return [];
      const hours = s.shift === 'MORNING' ? shifts.morning : shifts.afternoon;
      const from = s.key.startsWith('checkIn') ? hm(hours.start) : hm(hours.end) - MODULE;
      return [{ key: `expired-${s.key}`, from, to: from + MODULE, layers: 3, tone: 'stroke-destructive' }];
    }),
  ];

  const summary = slots.map((s) => `${s.name} ${s.value}${s.late ? ' late' : ''}`).join(', ') || 'no shifts';

  return (
    <svg
      viewBox={`0 0 ${g.W} ${g.H}`}
      role="img"
      aria-label={`Shift clock: ${summary}`}
      className="block h-auto w-full font-mono uppercase select-none"
    >
      <circle cx={g.CX} cy={g.CY} r={g.SHELL} className="fill-none stroke-border" />
      <circle cx={g.CX} cy={g.CY} r={g.CORE} className="fill-none stroke-border" />

      <g fill="none" strokeWidth={g.dialBand} strokeDasharray={modules(g.dial, 1.5)}>
        <circle
          cx={g.CX}
          cy={g.CY}
          r={g.dial}
          transform={`rotate(-90 ${g.CX} ${g.CY})`}
          className="stroke-module opacity-45"
        />
        {elapsed > first && <path d={arc(g, first, elapsed, g.dial)} className="stroke-module" />}
      </g>

      {/* Ngày không có ca nào: chỗ của hai ca để rỗng viền đứt, như panel của ca nghỉ, để kim vẫn chạy trên thang giờ. */}
      {present.length === 0 &&
        [shifts.morning, shifts.afternoon].map((hours) => (
          <path key={hours.start} d={slot(g, hm(hours.start), hm(hours.end))} strokeDasharray="3 4" className="fill-none stroke-input" />
        ))}

      {present.map(({ shift, base, track: t }) => (
        <g key={shift} fill="none" strokeWidth={g.band} strokeDasharray={modules(g.R, 2)}>
          <path d={base} className="stroke-module" />
          {t?.worked && <path d={t.worked} className="stroke-info" />}
        </g>
      ))}

      {wedges.map((w) =>
        Array.from({ length: w.layers }, (_, i) => {
          const r = g.wedge.from + g.wedge.layer / 2 + i * (g.wedge.layer + g.wedge.gap);
          return (
            <path
              key={`${w.key}-${i}`}
              d={arc(g, w.from, w.to, r)}
              fill="none"
              strokeWidth={g.wedge.layer}
              strokeDasharray={modules(r, 1.5)}
              className={w.tone}
            />
          );
        }),
      )}

      {/* Track: mốc đã ghi là một nét thẳng từ lõi ra điểm track, nối tiếp bằng leader ra callout. */}
      {slots.map((s) => {
        if (s.tone !== 'recorded') return null;
        const d = deg(place(s.minute));
        const a = polar(g, g.CORE, d);
        const b = polar(g, g.R, d);
        return (
          <line
            key={`track-${s.key}`}
            x1={f(a.x)}
            y1={f(a.y)}
            x2={f(b.x)}
            y2={f(b.y)}
            strokeWidth={g.trackWidth}
            className="stroke-info"
          />
        );
      })}

      {showHand && (
        <g className="fill-foreground stroke-foreground">
          <line x1={f(hand[0].x)} y1={f(hand[0].y)} x2={f(hand[1].x)} y2={f(hand[1].y)} strokeWidth={1.5} />
          <circle cx={f(hand[0].x)} cy={f(hand[0].y)} r={2} className="stroke-none" />
        </g>
      )}

      {slots.map((s) => {
        const minute = place(s.minute);
        const { d, end, left, row } = leader(g, s, minute);
        const m = polar(g, g.R, deg(minute));
        const tone = TONE[s.tone];
        const fresh = s.at !== null && now.getTime() - Date.parse(s.at) < 90_000;
        const x = left ? g.pad : g.W - g.pad;
        const anchor = left ? 'start' : 'end';
        return (
          <g key={s.key}>
            <path d={d} className={cn('fill-none opacity-70', tone.stroke)} />
            <circle cx={f(end.x)} cy={f(end.y)} r={2} className={tone.fill} />
            {s.tone === 'open' && (
              <>
                <circle cx={f(m.x)} cy={f(m.y)} r={g.halo} className="fill-none stroke-primary-ink/40" strokeWidth={1.5} />
                <circle
                  cx={f(m.x)}
                  cy={f(m.y)}
                  r={g.dot}
                  className="origin-center fill-primary-ink opacity-0 [transform-box:fill-box] motion-safe:animate-track-pulse"
                />
              </>
            )}
            {fresh && (
              <circle
                cx={f(m.x)}
                cy={f(m.y)}
                r={g.dot}
                className="origin-center fill-info opacity-0 [transform-box:fill-box] motion-safe:animate-track-hit"
              />
            )}
            {s.tone === 'upcoming' ? (
              <circle cx={f(m.x)} cy={f(m.y)} r={g.dot - 0.5} className="fill-card stroke-muted-foreground" strokeWidth={1.5} />
            ) : (
              <circle cx={f(m.x)} cy={f(m.y)} r={g.dot} className={cn('stroke-card', tone.fill)} strokeWidth={1.5} />
            )}
            <text
              x={x}
              y={row.name}
              textAnchor={anchor}
              style={{ fontSize: g.nameSize, letterSpacing: g.nameTracking }}
              // Nhãn callout là Label Blue như "MUON CHAMBERS" của ảnh; mốc hết hạn giữ đỏ để trạng thái có chữ và màu.
              className={cn('font-semibold', s.tone === 'expired' ? 'fill-destructive' : 'fill-label')}
            >
              {s.name}
            </text>
            <text
              x={x}
              y={row.value}
              textAnchor={anchor}
              style={{ fontSize: g.valueSize }}
              className={cn('font-semibold', s.tone === 'expired' ? 'fill-destructive' : 'fill-foreground')}
            >
              {s.value}
              {s.late && <tspan className="fill-warning"> late</tspan>}
            </text>
          </g>
        );
      })}

      <text x={g.CX} y={g.CY + g.clockY} textAnchor="middle" className={cn('fill-foreground font-semibold', g.clock)}>
        {formatTimeSeconds(now)}
      </text>
      {g.zone !== null && (
        <text x={g.CX} y={g.CY + g.zone.y} textAnchor="middle" className={cn('fill-muted-foreground tracking-[0.14em]', g.zone.className)}>
          GMT+7
        </text>
      )}
    </svg>
  );
}
