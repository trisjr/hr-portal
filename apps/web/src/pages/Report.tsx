import type { ReportDto, ReportFigureDto, ReportSectionDto } from '@hr-portal/contract';
import { CalendarDaysIcon, CalendarRangeIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Fragment, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Meter, RankBar, Sparkline, StackedBar, TONE_CHIP, TONE_FILL, TONE_TEXT } from '@/components/charts';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

type Period = 'ngay' | 'tuan';
type MetricsDto = Extract<ReportSectionDto, { kind: 'metrics' }>;
type ListDto = Extract<ReportSectionDto, { kind: 'list' }>;
type TableDto = Extract<ReportSectionDto, { kind: 'table' }>;
type BreakdownDto = Extract<ReportSectionDto, { kind: 'breakdown' }>;
type RankingDto = Extract<ReportSectionDto, { kind: 'ranking' }>;
type MatrixDto = Extract<ReportSectionDto, { kind: 'matrix' }>;

/** `ngay` bước 1 ngày, `tuan` bước 7 ngày; `word` dùng cho nhãn điều hướng. */
const PERIOD = {
  ngay: { step: 1, prev: 'Previous day', next: 'Next day', title: 'Daily report' },
  tuan: { step: 7, prev: 'Previous week', next: 'Next week', title: 'Weekly report' },
} as const;

/** Ngày dạng `YYYY-MM-DD` có thật trên lịch (khớp `parseLocalDate` của API); sai thì 404 mà không gọi API. */
function parseDate(text: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m === null) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  const real = probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
  return real ? [y, mo, d] : null;
}

/** Cộng `n` ngày vào ngày đã kiểm tra, trả `YYYY-MM-DD`. */
function addDays([y, mo, d]: [number, number, number], n: number): string {
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

/** Ô số liệu: số nguyên, thập phân, phần trăm, có thể kèm tỷ lệ trong ngoặc. */
const NUMERIC_CELL = /^[+-]?\d+([.,]\d+)?%?(\s*\(\d+([.,]\d+)?%\))?$/;

/** Cột số liệu (quá nửa ô có giá trị là số) căn phải và áp `tabular-nums`; một ô chữ lẻ không kéo cả cột sang trái. */
function detectNumericColumns(rows: string[][], colCount: number): number[] {
  if (rows.length === 0) return [];
  const numericCols: number[] = [];
  for (let col = 0; col < colCount; col++) {
    const nonEmpty = rows.map((r) => (r[col] ?? '').trim()).filter((v) => v !== '' && v !== '—');
    if (nonEmpty.filter((v) => NUMERIC_CELL.test(v)).length * 2 > nonEmpty.length) {
      numericCols.push(col);
    }
  }
  return numericCols;
}

/** Số trong chữ của server (số đếm, tỷ lệ, ngày, giờ): đoạn bắt đầu và kết thúc bằng chữ số, có thể kèm `%`. */
const FIGURE = /(\d+(?:[.,:/]\d+)*%?)/;

/** Chữ server trả giữ nguyên; riêng các con số đổi sang JetBrains Mono tabular để đọc như số đo. */
function Figures({ text }: { text: string }) {
  const parts = text.split(FIGURE);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="font-mono text-[0.93em] tabular-nums">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Nhãn của một section: h2 Label in hoa màu Label Blue bên trái, số đọc Muted Gray bên phải; đứng trên vùng nó gọi tên. */
function SectionHead({ heading, readout }: { heading: string; readout?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="label-caps text-label">
        {heading}
      </h2>
      {readout !== undefined && <p className="label-caps shrink-0 text-muted-foreground tabular-nums">{readout}</p>}
    </div>
  );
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
 * Bề rộng ô (rem) để nhãn đủ một dòng: nhãn là JetBrains Mono 11px giãn 0.12em, mỗi ký tự 0.72em ≈ 0.495rem, cộng 2rem lề.
 * Ô có sparkline cần thêm chỗ cạnh số.
 */
const cellRem = ({ label, figure }: { label: string; figure?: ReportFigureDto }) =>
  Math.max(figure?.trend !== undefined ? 11 : 8, label.length * 0.495 + 2);

/**
 * Section `metrics` như một khối "RUN SNAPSHOT": các ô chỉ số trong một panel, ngăn bằng Hairline, số chính của các ô
 * cùng hàng nằm trên một đường. Dải rộng từ 48rem: ô xếp hàng, nhãn không xuống dòng (ô giãn cho vừa nhãn), panel lấy cơ
 * sở bằng tổng bề rộng các ô rồi giãn theo số chỉ số (`--cells`), mỗi ô tối đa một phần tư dải nên mép phải panel rơi
 * đúng các vạch 1/4, 1/2, 3/4 hoặc tràn hết; ô thiếu chỗ thì xuống dòng, ô cuối giãn cho kín hàng. Dải hẹp hơn: lưới hai
 * cột đều, nhãn được xuống dòng, hàng nhãn và hàng số dùng chung track (subgrid); ô lẻ cuối trải hai cột.
 */
function MetricsSection({ section }: { section: MetricsDto }) {
  const cells = Math.max(section.items.length, 1);
  const basis = section.items.reduce((sum, item) => sum + cellRem(item), 0) || 9;
  return (
    <section
      style={{ '--cells': cells, '--basis': `${basis}rem` } as CSSProperties}
      className="flex min-w-0 grow-(--cells) basis-(--basis) flex-col gap-2 @3xl:max-w-[calc(var(--cells)*(100%_-_3rem)/4_+_(var(--cells)_-_1)*1rem)]"
    >
      <SectionHead heading={section.heading} />
      {section.items.length === 0 ? (
        <p className="rounded-md border bg-card px-3.5 py-2.5 font-mono text-sm text-muted-foreground">—</p>
      ) : (
        <dl className="grid flex-1 grid-cols-2 flex-wrap gap-px overflow-hidden rounded-md border bg-border @3xl:flex">
          {section.items.map((item, i) => (
            <div key={`${item.label}-${i}`} className="row-span-2 grid max-w-full flex-1 basis-32 grid-rows-subgrid flex-col gap-2 bg-card px-3.5 py-3 odd:last:col-span-2 @3xl:flex">
              <dt className="label-caps text-muted-foreground @3xl:whitespace-nowrap">{item.label}</dt>
              <MetricValue value={item.value} figure={item.figure} />
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Các section `metrics` đứng liền nhau chung một dải, như hàng "RUN SNAPSHOT" của ảnh; thứ tự giữ đúng như server. */
function SnapshotBand({ sections }: { sections: MetricsDto[] }) {
  return (
    <div className="@container flex flex-wrap gap-x-4 gap-y-6">
      {sections.map((section, i) => (
        <MetricsSection key={i} section={section} />
      ))}
    </div>
  );
}

/** List dài quá ngưỡng thì gập, chỉ hiện vài dòng đầu kèm nút mở hết. */
const LIST_FOLD = 10;
const LIST_SHOWN = 8;
/** Mục ngắn (vd chỉ có tên) và không có nút thì list xếp nhiều cột cho gọn. */
const COMPACT_TEXT = 32;

/** List rỗng hoặc chart không có dữ liệu: một dòng Muted trong khung viền đứt. */
function EmptyPanel({ text }: { text: string }) {
  return <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">{text}</p>;
}

/**
 * Section `list` như nhật ký event: dòng ngăn Hairline, số trong dòng mono. Mục có đơn có link "View request" (ghost
 * kèm chevron; khi panel hẹp dưới 36rem thành nút viền tràn ngang cao 44px). Mục đều ngắn và không có nút thì xếp nhiều
 * cột không kẻ dòng. Quá 10 mục thì gập còn 8, nút cuối panel mở hết. List rỗng là một dòng Muted trong khung đứt.
 */
function ListSection({ section, orderLinks }: { section: ListDto; orderLinks: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const total = section.items.length;
  const linked = (item: ListDto['items'][number]) => item.approvalRequestId !== null && orderLinks;
  const compact = section.items.every((item) => item.text.length <= COMPACT_TEXT && !linked(item));
  const foldable = total > LIST_FOLD;
  const items = foldable && !expanded ? section.items.slice(0, LIST_SHOWN) : section.items;
  return (
    <section className="flex flex-col gap-2">
      <SectionHead heading={section.heading} readout={total} />
      {total === 0 ? (
        <EmptyPanel text={section.emptyText} />
      ) : (
        <div className="@container overflow-hidden rounded-md border bg-card">
          <ul
            id={listId}
            className={cn(
              compact ? 'grid gap-x-6 px-3.5 py-2 @xl:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4' : 'divide-y',
            )}
          >
            {items.map((item, i) => (
              <li
                key={i}
                className={
                  compact
                    ? 'min-w-0 py-1 text-sm leading-normal text-foreground'
                    : 'flex flex-col gap-2 px-3.5 py-2.5 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-4'
                }
              >
                <span className="min-w-0 text-sm leading-normal text-foreground">
                  <Figures text={item.text} />
                </span>
                {linked(item) && (
                  <Link
                    to={`/duyet/${encodeURIComponent(item.approvalRequestId!)}`}
                    className="group/view inline-flex h-11 w-full shrink-0 items-center justify-center gap-1 rounded-md border border-input px-2.5 text-sm font-medium whitespace-nowrap text-foreground no-underline transition-colors duration-150 ease-out hover:bg-accent @xl:-my-1 @xl:h-8 @xl:w-auto @xl:border-transparent"
                  >
                    View request
                    <ChevronRightIcon
                      className="size-4 text-muted-foreground transition-transform group-hover/view:translate-x-0.5 group-hover/view:text-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                )}
              </li>
            ))}
          </ul>
          {foldable && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((v) => !v)}
              className="flex h-11 w-full items-center justify-center gap-1 border-t text-sm font-medium text-foreground transition-colors duration-150 ease-out hover:bg-accent md:h-9"
            >
              {expanded ? 'Show fewer' : `Show all ${total}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Nút mở bảng số thay cho chart, đặt ở chỗ số đọc của nhãn section; vùng bấm nới ra 44px. */
function TableToggle({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className="relative -my-1 rounded-sm px-1 py-1 text-muted-foreground transition-colors duration-150 ease-out after:absolute after:-inset-x-1 after:-inset-y-3 hover:text-foreground"
    >
      {open ? 'Hide table' : 'Show table'}
    </button>
  );
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/**
 * Section `breakdown`: thanh xếp chồng. Một hàng là một thanh tràn panel; nhiều hàng (vd theo ngày) thì mỗi hàng một
 * thanh có nhãn trái, tổng phải, cùng một thang nên độ dài so được. Legend dưới thanh ghi tên và tổng từng phần, phần
 * `open` là rãnh trống. Câu `summary` là figcaption; "Show table" mở bảng số cùng dữ liệu.
 */
function BreakdownSection({ section }: { section: BreakdownDto }) {
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const tones = section.parts.map((p) => p.tone);
  const rowTotal = (row: BreakdownDto['rows'][number]) => sum(row.values) + row.open;
  const scale = Math.max(0, ...section.rows.map(rowTotal));
  const totals = section.parts.map((_, i) => sum(section.rows.map((r) => r.values[i] ?? 0)));
  const openTotal = sum(section.rows.map((r) => r.open));
  const empty = scale === 0;
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <SectionHead
        heading={section.heading}
        readout={
          empty ? undefined : (
            <TableToggle open={showTable} controls={tableId} onToggle={() => setShowTable((v) => !v)} />
          )
        }
      />
      {empty ? (
        <EmptyPanel text={section.emptyText} />
      ) : (
        <>
          <figure className="flex flex-col gap-3.5 rounded-md border bg-card px-3.5 pt-3.5 pb-3">
            {section.rows.length === 1 ? (
              <StackedBar values={section.rows[0]!.values} tones={tones} open={section.rows[0]!.open} scale={scale} />
            ) : (
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5">
                {section.rows.map((row, i) => (
                  <Fragment key={i}>
                    <span className="font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">{row.label}</span>
                    <StackedBar values={row.values} tones={tones} open={row.open} scale={scale} />
                    <span className="text-right font-mono text-xs text-foreground tabular-nums">{rowTotal(row)}</span>
                  </Fragment>
                ))}
              </div>
            )}
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
              {section.parts.map((part, i) => (
                <li key={i} className="flex items-center gap-1.5 text-[13px] leading-5">
                  <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-[2px]', TONE_FILL[part.tone])} />
                  <span className="text-subtle-foreground">{part.label}</span>
                  <span className="font-mono font-medium text-foreground tabular-nums">{totals[i]}</span>
                </li>
              ))}
              {openTotal > 0 && (
                <li className="flex items-center gap-1.5 text-[13px] leading-5">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[2px] border border-input/60 bg-chart-track" />
                  <span className="text-subtle-foreground">{section.openLabel}</span>
                  <span className="font-mono font-medium text-foreground tabular-nums">{openTotal}</span>
                </li>
              )}
            </ul>
            <figcaption className="text-[13px] leading-normal text-muted-foreground">{section.summary}</figcaption>
          </figure>
          <div id={tableId} hidden={!showTable}>
            {showTable && (
              <DataTable
                caption={section.heading}
                columns={[section.heading, ...section.parts.map((p) => p.label), section.openLabel, 'Total']}
                rows={section.rows.map((row) => [
                  row.label,
                  ...section.parts.map((_, i) => String(row.values[i] ?? 0)),
                  String(row.open),
                  String(rowTotal(row)),
                ])}
                rowHeader
                numericColumns={section.parts.map((_, i) => i + 1).concat(section.parts.length + 1, section.parts.length + 2)}
                pinFirstColumn
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Section `ranking`: danh sách xếp hạng có thanh ngang. Panel rộng từ 36rem: tên | thanh | số; hẹp hơn: tên và số
 * cùng dòng, thanh tràn dưới. Thanh màu theo tone (không có thì màu chuỗi), số mono căn phải. Bản thân list đã là
 * dạng đọc được của chart nên không có nút bảng.
 */
function RankingSection({ section }: { section: RankingDto }) {
  const max = section.max ?? Math.max(0, ...section.rows.map((r) => r.value));
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <SectionHead heading={section.heading} readout={section.rows.length} />
      {section.rows.length === 0 ? (
        <EmptyPanel text={section.emptyText} />
      ) : (
        <figure className="@container overflow-hidden rounded-md border bg-card">
          <ol className="divide-y">
            {section.rows.map((row, i) => (
              <li
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3.5 py-2.5 @xl:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(4.5rem,auto)]"
              >
                <span className="col-start-1 row-start-1 flex min-w-0 flex-col">
                  <span className="text-sm leading-snug font-medium text-foreground">{row.label}</span>
                  {row.note !== undefined && <span className="text-xs leading-snug text-muted-foreground">{row.note}</span>}
                </span>
                <span
                  className={cn(
                    'col-start-2 row-start-1 text-right font-mono text-sm whitespace-nowrap text-foreground tabular-nums @xl:col-start-3',
                  )}
                >
                  {row.display}
                </span>
                <RankBar
                  value={row.value}
                  max={max}
                  tone={row.tone}
                  className="col-span-2 row-start-2 @xl:col-span-1 @xl:col-start-2 @xl:row-start-1"
                />
              </li>
            ))}
          </ol>
          <figcaption className="border-t px-3.5 py-2 text-[13px] leading-normal text-muted-foreground">
            {section.summary}
          </figcaption>
        </figure>
      )}
    </section>
  );
}

/** Mã chữ trong một ô lưới: chip 24px mono; nghĩa đầy đủ (`title`) đọc cho trình đọc màn hình và hiện khi rê chuột. */
function MatrixCell({ cell }: { cell: MatrixDto['rows'][number]['cells'][number] }) {
  if (cell === null) return <span aria-hidden="true" className="text-muted-foreground/50">·</span>;
  return (
    <span
      title={cell.title}
      className={cn(
        'inline-flex h-6 min-w-7 items-center justify-center rounded-[3px] px-1 font-mono text-[11px] font-medium whitespace-nowrap tabular-nums',
        TONE_CHIP[cell.tone],
      )}
    >
      <span aria-hidden="true">{cell.code}</span>
      <span className="sr-only">{cell.title}</span>
    </span>
  );
}

/**
 * Section `matrix`: lưới hàng × cột có mã chữ, là `table` thật (tên là tiêu đề dòng, cột gom theo `group`). Ô bình thường
 * chỉ có chữ, ô có tín hiệu mới có nền mềm, nên vấn đề nổi lên giữa lưới. Lưới tràn thì cuộn ngang, cột tên dính trái.
 * Legend và `summary` ở chân panel.
 */
function MatrixSection({ section }: { section: MatrixDto }) {
  const groups: { label: string; span: number }[] = [];
  for (const column of section.columns) {
    const last = groups.at(-1);
    if (last?.label === column.group) last.span += 1;
    else groups.push({ label: column.group, span: 1 });
  }
  const groupStart = new Set(groups.map((_, i) => sum(groups.slice(0, i).map((g) => g.span))));
  const rows = section.rows.length;
  return (
    <section className="flex flex-col gap-2">
      <SectionHead heading={section.heading} readout={`${rows} ${rows === 1 ? 'row' : 'rows'}`} />
      {rows === 0 ? (
        <EmptyPanel text={section.emptyText} />
      ) : (
        <figure className="@container overflow-hidden rounded-md border bg-card">
          <div role="region" aria-label={section.heading} tabIndex={0} className="overflow-x-auto focus-visible:outline-none">
            <table className="w-full min-w-max border-collapse text-sm">
              <caption className="sr-only">{section.heading}</caption>
              <thead>
                <tr>
                  <td rowSpan={2} className="sticky left-0 z-[1] border-r border-b bg-card" />
                  {groups.map((group, i) => (
                    <th
                      key={i}
                      colSpan={group.span}
                      scope="colgroup"
                      className={cn('label-caps px-1.5 pt-2.5 pb-1 text-center font-normal whitespace-nowrap text-label', i > 0 && 'border-l')}
                    >
                      {group.label}
                    </th>
                  ))}
                </tr>
                <tr className="border-b">
                  {section.columns.map((column, i) => (
                    <th
                      key={i}
                      scope="col"
                      className={cn(
                        'px-0.5 pb-1.5 text-center font-mono text-[10px] font-normal text-muted-foreground',
                        i > 0 && groupStart.has(i) && 'border-l',
                      )}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {section.rows.map((row, r) => (
                  <tr key={r} className="transition-colors duration-150 ease-out hover:bg-accent">
                    <th
                      scope="row"
                      className="sticky left-0 z-[1] border-r bg-card px-3.5 py-1 text-left text-sm font-medium whitespace-nowrap text-foreground @max-xl:max-w-36 @max-xl:min-w-32 @max-xl:whitespace-normal"
                    >
                      {row.label}
                    </th>
                    {row.cells.map((cell, i) => (
                      <td key={i} className={cn('px-0.5 py-1 text-center', i > 0 && groupStart.has(i) && 'border-l')}>
                        <MatrixCell cell={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <figcaption className="flex flex-col gap-2 border-t px-3.5 py-2.5">
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
              {section.legend.map((entry, i) => (
                <li key={i} className="flex items-center gap-1.5 text-[13px] leading-5 text-subtle-foreground">
                  <MatrixCell cell={{ code: entry.code, tone: entry.tone, title: '' }} />
                  {entry.label}
                </li>
              ))}
            </ul>
            <p className="text-[13px] leading-normal text-muted-foreground">{section.summary}</p>
          </figcaption>
        </figure>
      )}
    </section>
  );
}

/** Ô bảng: ô rỗng là "—" Muted, cột đầu đậm hơn để dẫn mắt theo dòng, số đổi sang mono; ô chữ trong cột số lùi về Muted. */
function cellOf(cell: string, col: number, numeric: boolean): ReactNode {
  if (cell === '' || cell === '—') return <span className="text-muted-foreground">—</span>;
  const aside = numeric && !NUMERIC_CELL.test(cell.trim());
  return (
    <span className={cn(col === 0 && 'font-medium text-foreground', aside && 'text-muted-foreground')}>
      <Figures text={cell} />
    </span>
  );
}

/** Section `table` là bảng event; bảng tràn thì cuộn ngang, cột đầu dính bên trái để còn so theo cột. */
function TableSection({ section }: { section: TableDto }) {
  const rows = section.rows.length;
  const numericColumns = detectNumericColumns(section.rows, section.columns.length);
  return (
    <section className="flex flex-col gap-2">
      <SectionHead heading={section.heading} readout={`${rows} ${rows === 1 ? 'row' : 'rows'}`} />
      <DataTable
        caption={section.heading}
        columns={section.columns}
        rows={section.rows.map((r) => r.map((cell, col) => cellOf(cell, col, numericColumns.includes(col))))}
        numericColumns={numericColumns}
        pinFirstColumn
      />
    </section>
  );
}

type ChartDto = BreakdownDto | RankingDto;
type Block =
  | { kind: 'band'; sections: MetricsDto[] }
  | { kind: 'charts'; sections: ChartDto[] }
  | { kind: 'single'; section: ListDto | TableDto | MatrixDto };

/**
 * Gom theo `kind`, thứ tự giữ nguyên như server: `metrics` liền nhau thành một dải, `breakdown`/`ranking` liền nhau
 * thành lưới chart, `list`/`table`/`matrix` đứng riêng. Kind lạ (server mới hơn trang đang mở) bị bỏ qua.
 */
function blocksOf(sections: ReportSectionDto[]): Block[] {
  const blocks: Block[] = [];
  for (const section of sections) {
    const last = blocks.at(-1);
    switch (section.kind) {
      case 'metrics':
        if (last?.kind === 'band') last.sections.push(section);
        else blocks.push({ kind: 'band', sections: [section] });
        break;
      case 'breakdown':
      case 'ranking':
        if (last?.kind === 'charts') last.sections.push(section);
        else blocks.push({ kind: 'charts', sections: [section] });
        break;
      case 'list':
      case 'table':
      case 'matrix':
        blocks.push({ kind: 'single', section });
        break;
    }
  }
  return blocks;
}

function SingleSection({ section, orderLinks }: { section: ListDto | TableDto | MatrixDto; orderLinks: boolean }) {
  switch (section.kind) {
    case 'list':
      return <ListSection section={section} orderLinks={orderLinks} />;
    case 'table':
      return <TableSection section={section} />;
    case 'matrix':
      return <MatrixSection section={section} />;
  }
}

function ReportBody({ report }: { report: ReportDto }) {
  // Owner không có hồ sơ nhân viên nên không mở được trang duyệt đơn -> ẩn nút "Xem đơn".
  const orderLinks = useMe().employee !== null;
  return (
    <div className="@container flex flex-col gap-6">
      {blocksOf(report.sections).map((block, i) => {
        switch (block.kind) {
          case 'band':
            return <SnapshotBand key={i} sections={block.sections} />;
          case 'charts':
            // Chart cạnh nhau hai cột khi vùng nội dung từ 64rem; chart lẻ giữ nửa bề rộng cho thẳng lưới.
            return (
              <div key={i} className="grid items-start gap-6 @5xl:grid-cols-2">
                {block.sections.map((section, j) =>
                  section.kind === 'breakdown' ? (
                    <BreakdownSection key={j} section={section} />
                  ) : (
                    <RankingSection key={j} section={section} />
                  ),
                )}
              </div>
            );
          case 'single':
            return <SingleSection key={i} section={block.section} orderLinks={orderLinks} />;
        }
      })}
    </div>
  );
}

/** Công tắc kỳ báo cáo, cùng kiểu nút lọc của Approvals: đang chọn thì viền Amber Edge, nền amber mềm. */
function PeriodLink({ to, current, children }: { to: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'inline-flex h-11 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium whitespace-nowrap no-underline transition-colors duration-150 ease-out md:h-9',
        current
          ? 'border-primary-edge bg-primary-soft text-primary-soft-foreground'
          : 'border-input bg-card text-foreground hover:bg-accent',
      )}
    >
      {children}
    </Link>
  );
}

/**
 * Thanh điều hướng kỳ: công tắc Daily/Weekly và bộ chuyển ngày. Container rộng từ 42rem thì một dòng; hẹp hơn thì hai
 * dòng, nút lùi/tiến còn chevron 44px (tên đầy đủ vẫn đọc cho trình đọc màn hình) khi container dưới 28rem.
 */
function ReportToolbar({
  period,
  date,
  ymd,
}: {
  period: Period;
  date: string;
  ymd: [number, number, number];
}) {
  const navigate = useNavigate();
  const { step, prev, next } = PERIOD[period];
  const today = todayVn();
  const link = (n: number) => `/bao-cao/${period}/${addDays(ymd, n)}`;
  const pager = 'h-11 w-11 px-0 md:h-9 @md:w-auto @md:px-3';

  return (
    <div className="@container mb-6">
      <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-4">
        <div role="group" aria-label="Switch report period" className="grid grid-cols-2 gap-1.5 @2xl:flex">
          <PeriodLink to={`/bao-cao/ngay/${date}`} current={period === 'ngay'}>
            <CalendarDaysIcon className="size-4" aria-hidden="true" />
            Daily
          </PeriodLink>
          <PeriodLink to={`/bao-cao/tuan/${date}`} current={period === 'tuan'}>
            <CalendarRangeIcon className="size-4" aria-hidden="true" />
            Weekly
          </PeriodLink>
        </div>

        <div className="flex items-center gap-1.5">
          <Button asChild variant="outline" className={pager}>
            <Link to={link(-step)}>
              <ChevronLeftIcon className="size-4" aria-hidden="true" />
              <span className="sr-only @md:not-sr-only">{prev}</span>
            </Link>
          </Button>

          <DatePicker
            aria-label="Select report date"
            value={date}
            onChange={(nextDate) => {
              if (parseDate(nextDate) !== null) void navigate(`/bao-cao/${period}/${nextDate}`);
            }}
            placeholder="Select a date"
            align="end"
            className="min-w-0 flex-1 @2xl:w-44 @2xl:flex-none"
          />

          <Button asChild variant="outline" className={pager}>
            <Link to={link(step)}>
              <span className="sr-only @md:not-sr-only">{next}</span>
              <ChevronRightIcon className="size-4" aria-hidden="true" />
            </Link>
          </Button>

          {date !== today && (
            <Button asChild variant="secondary" className="h-11 md:h-9">
              <Link to={`/bao-cao/${period}/${today}`}>Today</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Đường dẫn đổi thì `key` ở cha đổi theo, nên mỗi ngày hoặc tuần bắt đầu lại từ trạng thái đang tải. */
function ReportLoader({ period, date, ymd }: { period: Period; date: string; ymd: [number, number, number] }) {
  const { state, retry } = useApi<ReportDto>(`/api/reports/${period}/${date}`);
  const { title } = PERIOD[period];

  if (state.status === 'error' && state.error instanceof ApiHttpError) {
    if (state.error.status === 404) return <NotFoundPage />;
    if (state.error.status === 403) return <Forbidden message={state.error.message} />;
  }

  return (
    <section>
      <PageHeader
        title={state.status === 'ready' ? state.data.title : title}
        description="Track attendance rate, punctuality, violations, and pending requests"
      />
      <ReportToolbar period={period} date={date} ymd={ymd} />
      {state.status === 'loading' && <LoadingState variant="report" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' && <ReportBody report={state.data} />}
    </section>
  );
}

/** `/bao-cao/ngay/:date` và `/bao-cao/tuan/:date`; vai nào xem báo cáo nào do server quyết (`audienceFor`). */
function ReportPage({ period }: { period: Period }) {
  const { date = '' } = useParams();
  const { pathname } = useLocation();
  const ymd = parseDate(date);
  if (ymd === null) return <NotFoundPage />;
  return <ReportLoader key={pathname} period={period} date={date} ymd={ymd} />;
}

export const DayReportPage = () => <ReportPage period="ngay" />;
export const WeekReportPage = () => <ReportPage period="tuan" />;

/** `/bao-cao`: chuyển về báo cáo ngày hôm nay theo giờ VN. */
export const ReportRedirect = () => <Navigate to={`/bao-cao/ngay/${todayVn()}`} replace />;
