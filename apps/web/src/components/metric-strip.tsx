import type { ReportFigureDto } from '@hr-portal/contract';

import { Meter, Sparkline, TONE_TEXT } from '@/components/charts';
import { cn } from '@/lib/utils';

/** Một ô của dải snapshot: nhãn, giá trị chữ server gửi (có thể kèm phần ngoặc), `figure` số thô nếu có. */
export interface MetricItem {
  label: string;
  value: string;
  figure?: ReportFigureDto;
}

/** Phần "(…)" ở cuối giá trị (ví dụ `92.0% (46/50 shifts, 2 open)`) tách xuống dòng phụ; không dựa vào tên chỉ số. */
const VALUE_DETAIL = /^(.*\S)\s+(\([^()]*\))$/;

/**
 * Giá trị một chỉ số: số chính mono cỡ lớn, phần ngoặc mono nhỏ bên dưới; giá trị là chữ thì cỡ thường, màu phụ. Có
 * `figure` thì thêm sparkline cạnh số, meter có vạch kỳ trước bên dưới, và số đổi màu khi tone là cảnh báo/nghiêm trọng.
 */
function MetricValue({ value, figure }: { value: string; figure?: ReportFigureDto }) {
  if (value === '' || value === '—') {
    return <dd className="font-mono text-2xl leading-none font-semibold text-muted-foreground">—</dd>;
  }
  const match = VALUE_DETAIL.exec(value);
  const main = match?.[1] ?? value;
  const detail = match?.[2];
  const trend = figure?.trend;
  const compare = figure?.compare;
  return (
    <dd className="flex flex-col gap-1">
      <span className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
        <span
          className={cn(
            /^[+-]?\d/.test(main)
              ? 'font-mono text-2xl leading-none font-semibold tracking-tight whitespace-nowrap text-foreground tabular-nums'
              : 'text-[15px] leading-snug font-medium text-subtle-foreground',
            figure?.tone !== undefined && TONE_TEXT[figure.tone],
          )}
        >
          {main}
        </span>
        {trend !== undefined && <Sparkline points={trend.map((p) => p.value)} />}
      </span>
      {detail !== undefined && (
        <>
          {' '}
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{detail}</span>
        </>
      )}
      {figure?.max !== undefined && (
        <span className="mt-1.5 block">
          <Meter value={figure.value} max={figure.max} tone={figure.tone} compare={compare?.value} />
        </span>
      )}
      {compare !== undefined && (
        <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums">
          <span aria-hidden="true" className="h-2.5 w-0.5 bg-chart-target" />
          {compare.label} {compare.display}
        </span>
      )}
      {trend !== undefined && (
        <span className="sr-only">Trend: {trend.map((p) => `${p.label} ${p.display}`).join(', ')}</span>
      )}
    </dd>
  );
}

/**
 * Panel `dl` của dải snapshot (DESIGN.md, "Dải snapshot"): các ô ngăn bằng Hairline, số chính của các ô cùng hàng nằm
 * trên một đường. Container cha rộng từ 48rem: ô xếp hàng, nhãn không xuống dòng. Hẹp hơn: lưới hai cột đều, nhãn được
 * xuống dòng, hàng nhãn và hàng số dùng chung track (subgrid); ô lẻ cuối trải hai cột. Cần một tổ tiên `@container`.
 */
export function MetricStrip({ items }: { items: MetricItem[] }) {
  return (
    <dl className="grid flex-1 grid-cols-2 flex-wrap gap-px overflow-hidden rounded-md border bg-border @3xl:flex">
      {items.map((item, i) => (
        <div key={`${item.label}-${i}`} className="row-span-2 grid max-w-full flex-1 basis-32 grid-rows-subgrid flex-col gap-2 bg-card px-3.5 py-3 odd:last:col-span-2 @3xl:flex">
          <dt className="label-caps text-muted-foreground @3xl:whitespace-nowrap">{item.label}</dt>
          <MetricValue value={item.value} figure={item.figure} />
        </div>
      ))}
    </dl>
  );
}
