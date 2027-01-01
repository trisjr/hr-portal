import { REPORT_FORBIDDEN } from '@hr-portal/contract';
import type { ReportDto, ReportSectionDto, ReportTone } from '@hr-portal/contract';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { fillOf, Sparkline, StackedBar, TONE_CHIP, TONE_FILL, TONE_TEXT } from '@/components/charts';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { PeriodLink } from '@/components/ui/period-link';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

type Period = 'ngay' | 'tuan';
type MetricsDto = Extract<ReportSectionDto, { kind: 'metrics' }>;
type MetricItem = MetricsDto['items'][number];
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

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });

/** Dòng dưới tiêu đề: điều tiêu đề chưa nói, là thứ của ngày hoặc khoảng Thứ 2 tới Chủ nhật của tuần chứa ngày. */
function periodNote(period: Period, ymd: [number, number, number]): string {
  const day = new Date(Date.UTC(ymd[0], ymd[1] - 1, ymd[2]));
  if (period === 'ngay') return weekday.format(day);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return `${formatDate(addDays(ymd, -sinceMonday))} to ${formatDate(addDays(ymd, 6 - sinceMonday))}`;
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

/** Phần "(…)" ở cuối giá trị (vd `92.0% (46/50 shifts, 2 open)`) tách thành chi tiết; không dựa vào tên chỉ số. */
const VALUE_DETAIL = /^(.*\S)\s+\(([^()]*)\)$/;

function splitValue(value: string): { main: string; detail?: string } {
  if (value === '' || value === '—') return { main: '—' };
  const match = VALUE_DETAIL.exec(value);
  // Chưa có số thì tử/mẫu "0/0" không nói thêm gì.
  if (match === null || match[1] === '—') return { main: match?.[1] ?? value };
  return { main: match[1]!, detail: match[2]! };
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/** Tỷ lệ của khối đầu trang: số Chakra Petch 40px, sparkline bên phải, dưới là tử/mẫu và kỳ trước. */
function Rate({ item }: { item: MetricItem }) {
  const { main, detail } = splitValue(item.value);
  const { tone, trend, compare } = item.figure ?? {};
  return (
    <div className="flex min-w-0 flex-col gap-2 px-3.5 py-3.5">
      <dt className="text-sm text-subtle-foreground">{item.label}</dt>
      <dd className="flex flex-col gap-2">
        <span className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <span
            className={cn(
              'font-display text-[2rem] leading-none font-semibold tabular-nums @3xl:text-[2.5rem]',
              main === '—' ? 'text-muted-foreground' : TONE_TEXT[tone ?? 'neutral'],
            )}
          >
            {main}
          </span>
          {trend !== undefined && <Sparkline points={trend.map((p) => p.value)} width={72} height={28} />}
        </span>
        <span className="flex flex-wrap gap-x-3 text-[13px] leading-5 text-muted-foreground tabular-nums">
          {detail !== undefined && <span>{detail}</span>}
          {compare !== undefined && (
            <span>
              {compare.label} {compare.display}
            </span>
          )}
        </span>
        {trend !== undefined && (
          <span className="sr-only">Trend: {trend.map((p) => `${p.label} ${p.display}`).join(', ')}</span>
        )}
      </dd>
    </div>
  );
}

/** Ô màu của một phần trong thanh xếp chồng; `open` là rãnh trống nên có viền để còn thấy. */
function Swatch({ tone }: { tone: ReportTone | 'open' }) {
  return (
    <span
      aria-hidden="true"
      className={cn('size-2.5 shrink-0 rounded-[2px]', tone === 'open' ? 'border border-input/60 bg-chart-track' : TONE_FILL[tone])}
    />
  );
}

/**
 * Section `breakdown`: thanh xếp chồng, số của từng phần luôn hiện nên không cần nút mở bảng. Một hàng thì thanh dày và
 * số lớn dưới thanh. Nhiều hàng (theo ngày) thì từ 36rem số đứng thành cột cạnh thanh, tên phần ở đầu cột; hẹp hơn thì
 * mỗi ngày ghi các phần khác 0 dưới thanh.
 */
function Breakdown({ section }: { section: BreakdownDto }) {
  const tones = section.parts.map((p) => p.tone);
  const rowTotal = (row: BreakdownDto['rows'][number]) => sum(row.values) + row.open;
  const scale = Math.max(0, ...section.rows.map(rowTotal));
  if (scale === 0) return <p className="text-sm text-muted-foreground">{section.emptyText}</p>;

  const hasOpen = section.rows.some((row) => row.open > 0);
  const parts: { label: string; tone: ReportTone | 'open'; of: (row: BreakdownDto['rows'][number]) => number }[] = [
    ...section.parts.map((p, i) => ({ ...p, of: (row: BreakdownDto['rows'][number]) => row.values[i] ?? 0 })),
    ...(hasOpen ? [{ label: section.openLabel, tone: 'open' as const, of: (row: BreakdownDto['rows'][number]) => row.open }] : []),
  ];

  if (section.rows.length === 1) {
    const row = section.rows[0]!;
    return (
      <figure className="flex flex-col gap-4">
        <StackedBar values={row.values} tones={tones} open={row.open} scale={scale} className="h-7" />
        <ul className="grid grid-cols-3 gap-x-4 gap-y-3 @3xl:flex @3xl:flex-wrap @3xl:gap-x-6">
          {parts.map((part) => (
            <li key={part.label} className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[13px] leading-5 text-subtle-foreground">
                <Swatch tone={part.tone} />
                {part.label}
              </span>
              <span className={cn('font-display text-2xl leading-none font-semibold tabular-nums', part.of(row) === 0 && 'text-muted-foreground')}>
                {part.of(row)}
              </span>
            </li>
          ))}
        </ul>
        <figcaption className="sr-only">{section.summary}</figcaption>
      </figure>
    );
  }

  return (
    <figure className="@container">
      <div
        style={{ '--parts': parts.length } as CSSProperties}
        className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 @xl:grid-cols-[auto_minmax(0,1fr)_repeat(var(--parts),auto)_auto] @xl:items-center @xl:gap-y-2.5"
      >
        <div aria-hidden="true" className="hidden text-xs text-subtle-foreground @xl:col-span-full @xl:grid @xl:grid-cols-subgrid">
          <span className="col-start-3 -col-end-2 grid grid-cols-subgrid">
            {parts.map((part) => (
              <span key={part.label} className="flex items-center justify-end gap-1.5">
                <Swatch tone={part.tone} />
                {part.label}
              </span>
            ))}
          </span>
          <span className="text-right">Total</span>
        </div>
        <ol className="contents">
          {section.rows.map((row) => (
            <li key={row.label} className="col-span-full grid grid-cols-subgrid items-center gap-y-1.5">
              <span className="col-start-1 row-start-1 text-[13px] whitespace-nowrap text-subtle-foreground tabular-nums">{row.label}</span>
              <StackedBar
                values={row.values}
                tones={tones}
                open={row.open}
                scale={scale}
                className="col-span-full row-start-2 h-3 @xl:col-span-1 @xl:col-start-2 @xl:row-start-1"
              />
              <span className="col-span-full row-start-3 flex flex-wrap gap-x-3 gap-y-0.5 text-xs @xl:col-start-3 @xl:-col-end-2 @xl:row-start-1 @xl:grid @xl:grid-cols-subgrid">
                {parts.map((part) => {
                  const n = part.of(row);
                  return (
                    <span
                      key={part.label}
                      className={cn(
                        'relative items-center gap-1.5 @xl:justify-end',
                        n === 0 ? 'hidden text-muted-foreground @xl:flex' : 'flex text-foreground',
                      )}
                    >
                      <span className="contents @xl:hidden">
                        <Swatch tone={part.tone} />
                      </span>
                      <span className="font-mono tabular-nums">{n}</span>
                      <span className="text-subtle-foreground @xl:sr-only"> {part.label}</span>
                    </span>
                  );
                })}
              </span>
              <span className="relative -col-end-1 row-start-1 text-right font-mono text-xs font-semibold tabular-nums">
                <span className="sr-only">Total </span>
                {rowTotal(row)}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <figcaption className="sr-only">{section.summary}</figcaption>
    </figure>
  );
}

/**
 * Khối đầu trang: các tỷ lệ và cơ cấu ca trong một panel; vùng rộng từ 48rem thì tỷ lệ bên trái, cơ cấu ca bên phải. Cơ
 * cấu một hàng thấp hơn hai tỷ lệ xếp chồng, nên từ 56rem hai tỷ lệ đứng cạnh nhau để hai bên cao bằng nhau.
 */
function Lead({ rates, breakdown }: { rates: MetricsDto[]; breakdown: BreakdownDto | undefined }) {
  const split = rates.length > 0 && breakdown !== undefined;
  const abreast = split && breakdown.rows.length <= 1 && sum(rates.map((section) => section.items.length)) === 2;
  return (
    <div
      className={cn(
        'divide-y rounded-md border bg-card',
        split && '@3xl:grid @3xl:grid-cols-[17rem_minmax(0,1fr)] @3xl:divide-x @3xl:divide-y-0',
        abreast && '@4xl:grid-cols-[31rem_minmax(0,1fr)]',
      )}
    >
      {rates.length > 0 && (
        <div className={cn('grid content-start @md:grid-cols-2', split && '@3xl:grid-cols-1', abreast && '@4xl:grid-cols-2')}>
          {rates.map((section, i) => (
            <section key={i} className="contents">
              <h2 className="sr-only">{section.heading}</h2>
              <dl className="contents">
                {section.items.map((item, j) => (
                  <Rate key={j} item={item} />
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
      {breakdown !== undefined && (
        <section className="flex min-w-0 flex-col gap-3.5 px-3.5 py-3.5 @3xl:px-5">
          <h2 className={SECTION_TITLE}>{breakdown.heading}</h2>
          <Breakdown section={breakdown} />
        </section>
      )}
    </div>
  );
}

/** Tiêu đề section: cỡ Title của DESIGN.md, sentence case như server gửi. */
const SECTION_TITLE = 'text-[0.9375rem] leading-snug';

/** Một dòng của sổ: tiêu đề (kèm số mục) ở lề trái, nội dung bên phải; vùng hẹp dưới 48rem thì tiêu đề nằm trên. */
function LedgerRow({ heading, count, children }: { heading: string; count?: number; children: ReactNode }) {
  return (
    <section className="grid gap-x-6 gap-y-2 px-3.5 py-3.5 @3xl:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex items-baseline gap-2">
        <h2 className={SECTION_TITLE}>{heading}</h2>
        {count !== undefined && <p className="font-mono text-[13px] text-muted-foreground tabular-nums">{count}</p>}
      </div>
      <div className="@container min-w-0">{children}</div>
    </section>
  );
}

/** Số đếm trong sổ: số đứng trước tên, xếp bốn cột cố định nên các dòng thẳng cột với nhau; số 0 lùi về Muted. */
function Counts({ section }: { section: MetricsDto }) {
  if (section.items.length === 0) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @2xl:grid-cols-4">
      {section.items.map((item, i) => {
        const { main, detail } = splitValue(item.value);
        const quiet = main === '0' || main === '—';
        const numeric = quiet || /^[+-]?\d/.test(main);
        return (
          <div
            key={i}
            className={cn(
              'flex min-w-0 flex-row-reverse items-baseline justify-end gap-2',
              // Giá trị dài (chữ, hoặc có chi tiết): tên xuống dưới giá trị, để cột hẹp không đẩy tên tràn panel.
              (!numeric || detail !== undefined) && 'flex-col-reverse items-start gap-0.5',
            )}
          >
            <dt className={cn('min-w-0 text-sm leading-snug', quiet ? 'text-muted-foreground' : 'text-subtle-foreground')}>{item.label}</dt>
            <dd
              className={cn(
                numeric ? 'min-w-7 shrink-0 font-mono text-[0.9375rem] font-semibold tabular-nums' : 'min-w-0 text-sm leading-snug font-medium',
                quiet ? 'text-muted-foreground' : TONE_TEXT[item.figure?.tone ?? 'neutral'],
              )}
            >
              {main}
              {detail !== undefined && <span className="block text-xs font-normal text-muted-foreground">{detail}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** List dài quá ngưỡng thì gập, chỉ hiện vài dòng đầu kèm nút mở hết. */
const LIST_FOLD = 10;
const LIST_SHOWN = 8;
/** Mục ngắn (vd chỉ có tên) và không có link thì list xếp nhiều cột cho gọn. */
const COMPACT_TEXT = 32;
/** Phần trước ": " dài hơn mức này thì không phải tên người hay Unit. */
const SUBJECT_MAX = 40;

/** Dòng có tên ở đầu: từ 36rem cột tên rộng đúng một phần tư, thẳng với bốn cột của `Counts`. */
const NAME_ROW = 'grid gap-x-4 @xl:grid-cols-[calc((100%-3rem)/4)_minmax(0,1fr)_auto]';

/** Mục "Tên: nội dung" của server tách thành hai cột để dò theo tên; mục không có dạng đó thì tràn cả hàng. */
function ListText({ text }: { text: string }) {
  const cut = text.indexOf(': ');
  if (cut <= 0 || cut > SUBJECT_MAX) return <span className="min-w-0 wrap-anywhere @xl:col-span-2">{text}</span>;
  return (
    <>
      <span className="min-w-0 font-medium wrap-anywhere">
        {text.slice(0, cut)}
        <span className="sr-only">: </span>
      </span>
      <span className="min-w-0 wrap-anywhere text-subtle-foreground tabular-nums">{text.slice(cut + 2)}</span>
    </>
  );
}

/** Section `list` trong sổ: mục chỉ có tên xếp nhiều cột; còn lại mỗi mục một dòng tên, nội dung, link tới đơn. */
function ItemList({ section, orderLinks }: { section: ListDto; orderLinks: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const total = section.items.length;
  const linked = (item: ListDto['items'][number]) => item.approvalRequestId !== null && orderLinks;
  const compact = section.items.every((item) => item.text.length <= COMPACT_TEXT && !linked(item) && !item.text.includes(': '));
  const foldable = total > LIST_FOLD;
  const items = foldable && !expanded ? section.items.slice(0, LIST_SHOWN) : section.items;
  return (
    <>
      <ul
        id={listId}
        className={cn('text-sm leading-normal', compact ? 'grid gap-x-4 gap-y-1.5 @md:grid-cols-2 @2xl:grid-cols-4' : 'flex flex-col gap-3 @xl:gap-1.5')}
      >
        {items.map((item, i) =>
          compact ? (
            <li key={i}>{item.text}</li>
          ) : (
            <li key={i} className={NAME_ROW}>
              <ListText text={item.text} />
              {linked(item) && (
                <Link
                  to={`/duyet/${encodeURIComponent(item.approvalRequestId!)}`}
                  className="relative justify-self-start font-medium whitespace-nowrap text-label underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline @xl:after:-inset-y-1"
                >
                  View request
                </Link>
              )}
            </li>
          ),
        )}
      </ul>
      {foldable && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((v) => !v)}
          className="relative mt-2 text-sm font-medium text-label underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline"
        >
          {expanded ? 'Show fewer' : `Show all ${total}`}
        </button>
      )}
    </>
  );
}

/** Section `ranking` trong sổ: tên, thanh dài theo giá trị, số ngay cuối thanh rồi tới ghi chú; giá trị 0 không có thanh. */
function Ranking({ section }: { section: RankingDto }) {
  const max = section.max ?? Math.max(0, ...section.rows.map((r) => r.value));
  return (
    <figure>
      <ol className="flex flex-col gap-3 text-sm leading-normal @xl:gap-1.5">
        {section.rows.map((row, i) => (
          <li key={i} className={NAME_ROW}>
            <span className="min-w-0 font-medium">{row.label}</span>
            <span className="flex min-w-0 items-center gap-2.5">
              {row.value > 0 && max > 0 && (
                <span
                  aria-hidden="true"
                  className={cn('h-2 min-w-0.5 shrink-0 rounded-[2px]', fillOf(row.tone))}
                  style={{ width: `${Math.min(row.value / max, 1) * 40}%` }}
                />
              )}
              <span className={cn('whitespace-nowrap tabular-nums', row.value === 0 && 'text-muted-foreground')}>
                {row.display}
              </span>
              {row.note !== undefined && <span className="min-w-0 text-[13px] leading-snug text-muted-foreground">{row.note}</span>}
            </span>
          </li>
        ))}
      </ol>
      <figcaption className="sr-only">{section.summary}</figcaption>
    </figure>
  );
}

/** Mã chữ trong một ô lưới, tràn bề ngang ô; nghĩa đầy đủ (`title`) đọc cho trình đọc màn hình và hiện khi rê chuột. */
function MatrixCell({ cell }: { cell: MatrixDto['rows'][number]['cells'][number] }) {
  if (cell === null) return <span aria-hidden="true" className="text-muted-foreground/50">·</span>;
  return (
    <span
      title={cell.title}
      className={cn(
        'flex h-6 min-w-7 items-center justify-center rounded-[2px] px-1 font-mono text-[11px] font-medium whitespace-nowrap tabular-nums',
        TONE_CHIP[cell.tone],
      )}
    >
      <span aria-hidden="true">{cell.code}</span>
      <span className="sr-only">{cell.title}</span>
    </span>
  );
}

/** Tiêu đề của khối đứng riêng (lưới, bảng), câu tóm tắt nằm cùng hàng khi đủ chỗ. */
function BlockHead({ heading, summary }: { heading: string; summary?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h2 className={SECTION_TITLE}>{heading}</h2>
      {summary !== undefined && <p className="text-[13px] leading-5 text-muted-foreground">{summary}</p>}
    </div>
  );
}

/**
 * Section `matrix`: lưới hàng × cột có mã chữ, là `table` thật (tên là tiêu đề dòng, cột gom theo `group`). Ô bình thường
 * chỉ có chữ, ô có tín hiệu mới có nền, nên vấn đề nổi lên giữa lưới. Cột ca rộng đều nhau; lưới tràn thì cuộn ngang,
 * cột tên dính trái. Legend ở chân panel.
 */
function MatrixSection({ section }: { section: MatrixDto }) {
  const groups: { label: string; span: number; upcoming: boolean }[] = [];
  for (const column of section.columns) {
    const last = groups.at(-1);
    if (last?.label === column.group) last.span += 1;
    else groups.push({ label: column.group, span: 1, upcoming: column.upcoming === true });
  }
  const groupStart = new Set(groups.map((_, i) => sum(groups.slice(0, i).map((g) => g.span))));
  return (
    <section className="flex flex-col gap-2">
      <BlockHead heading={section.heading} summary={section.summary} />
      <div className="@container overflow-hidden rounded-md border bg-card">
        {/* `relative` giữ nhãn sr-only (absolute) của các ô trong vùng cuộn; thiếu nó thì cả trang tràn ngang trên điện thoại. */}
        <div
          role="region"
          aria-label={section.heading}
          tabIndex={0}
          className="relative overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <table
            style={{ '--cols': section.columns.length } as CSSProperties}
            className="w-full min-w-[calc(8rem+var(--cols)*3.5rem)] table-fixed border-collapse text-sm @xl:min-w-[calc(14rem+var(--cols)*3.5rem)]"
          >
            <caption className="sr-only">{section.heading}</caption>
            <thead>
              <tr>
                <td rowSpan={2} className="sticky left-0 z-[1] w-32 border-r border-b bg-card @xl:w-56" />
                {groups.map((group, i) => (
                  <th
                    key={i}
                    colSpan={group.span}
                    scope="colgroup"
                    className={cn(
                      'px-1.5 pt-2.5 pb-0.5 text-center text-[13px] font-medium whitespace-nowrap text-foreground tabular-nums',
                      i > 0 && 'border-l',
                      group.upcoming && 'text-muted-foreground/60',
                    )}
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
                      'px-0.5 pb-1.5 text-center text-[11px] font-normal text-muted-foreground',
                      i > 0 && groupStart.has(i) && 'border-l',
                      column.upcoming && 'text-muted-foreground/60',
                    )}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {section.rows.map((row, r) => (
                <tr key={r} className="group transition-colors duration-150 ease-out hover:bg-accent">
                  <th
                    scope="row"
                    className="sticky left-0 z-[1] border-r bg-card px-3.5 py-1 text-left text-sm leading-snug font-medium text-foreground group-hover:bg-accent"
                  >
                    {row.label}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td key={i} className={cn('px-0.5 py-0.5 text-center', i > 0 && groupStart.has(i) && 'border-l')}>
                      {section.columns[i]?.upcoming !== true && <MatrixCell cell={cell} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 border-t px-3.5 py-2.5">
          {section.legend.map((entry, i) => (
            <li key={i} className="flex items-center gap-1.5 text-[13px] leading-5 text-subtle-foreground">
              <MatrixCell cell={{ code: entry.code, tone: entry.tone, title: '' }} />
              {entry.label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Ô bảng: ô rỗng là "—" Muted, ô số là mono, ô chữ lẻ trong cột số lùi về Muted, cột đầu đậm hơn để dẫn mắt theo dòng. */
function cellOf(cell: string, col: number, numeric: boolean): ReactNode {
  if (cell === '' || cell === '—') return <span className="text-muted-foreground">—</span>;
  const isNumber = NUMERIC_CELL.test(cell.trim());
  return (
    <span className={cn(isNumber && 'font-mono', col === 0 && 'font-medium text-foreground', numeric && !isNumber && 'text-muted-foreground')}>
      {cell}
    </span>
  );
}

/** Section `table` là bảng event; bảng tràn thì cuộn ngang, cột đầu dính bên trái để còn so theo cột. */
function TableSection({ section }: { section: TableDto }) {
  const numericColumns = detectNumericColumns(section.rows, section.columns.length);
  return (
    <section className="flex flex-col gap-2">
      <BlockHead heading={section.heading} />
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

type LedgerDto = MetricsDto | ListDto | RankingDto | BreakdownDto;
type Block = { kind: 'ledger'; sections: LedgerDto[] } | { kind: 'single'; section: TableDto | MatrixDto };

/**
 * Chia section thành ba phần: `rates` (section `metrics` có xu hướng) và `breakdown` đầu tiên lên khối đầu trang;
 * `blocks` giữ thứ tự của server, các section liền nhau chung một sổ, lưới và bảng đứng riêng; `clear` là `emptyText` của
 * các section rỗng, gom về một dòng cuối. Kind lạ (server mới hơn trang đang mở) bị bỏ qua.
 */
function layoutOf(sections: ReportSectionDto[]) {
  const rates: MetricsDto[] = [];
  const blocks: Block[] = [];
  const clear = new Set<string>();
  let breakdown: BreakdownDto | undefined;
  const toLedger = (section: LedgerDto) => {
    const last = blocks.at(-1);
    if (last?.kind === 'ledger') last.sections.push(section);
    else blocks.push({ kind: 'ledger', sections: [section] });
  };
  for (const section of sections) {
    switch (section.kind) {
      case 'metrics':
        if (section.items.some((item) => item.figure?.trend !== undefined)) rates.push(section);
        else toLedger(section);
        break;
      case 'breakdown':
        if (breakdown === undefined) breakdown = section;
        else toLedger(section);
        break;
      case 'list':
        if (section.items.length === 0) clear.add(section.emptyText);
        else toLedger(section);
        break;
      case 'ranking':
        if (section.rows.length === 0) clear.add(section.emptyText);
        else toLedger(section);
        break;
      case 'matrix':
        if (section.rows.length === 0) clear.add(section.emptyText);
        else blocks.push({ kind: 'single', section });
        break;
      case 'table':
        blocks.push({ kind: 'single', section });
        break;
    }
  }
  return { rates, breakdown, blocks, clear: [...clear] };
}

function LedgerSection({ section, orderLinks }: { section: LedgerDto; orderLinks: boolean }) {
  switch (section.kind) {
    case 'metrics':
      return (
        <LedgerRow heading={section.heading}>
          <Counts section={section} />
        </LedgerRow>
      );
    case 'list':
      return (
        <LedgerRow heading={section.heading} count={section.items.length}>
          <ItemList section={section} orderLinks={orderLinks} />
        </LedgerRow>
      );
    case 'ranking':
      return (
        <LedgerRow heading={section.heading} count={section.rows.length}>
          <Ranking section={section} />
        </LedgerRow>
      );
    case 'breakdown':
      return (
        <LedgerRow heading={section.heading}>
          <Breakdown section={section} />
        </LedgerRow>
      );
  }
}

const LEDGER = 'divide-y rounded-md border bg-card';

function ReportBody({ report }: { report: ReportDto }) {
  // Owner không có hồ sơ nhân viên nên không mở được trang duyệt đơn -> ẩn link "View request".
  const orderLinks = useMe().employee !== null;
  const { rates, breakdown, blocks, clear } = layoutOf(report.sections);
  return (
    <div className="@container flex flex-col gap-6">
      {(rates.length > 0 || breakdown !== undefined) && <Lead rates={rates} breakdown={breakdown} />}
      {blocks.map((block, i) => {
        if (block.kind === 'ledger') {
          return (
            <div key={i} className={LEDGER}>
              {block.sections.map((section, j) => (
                <LedgerSection key={j} section={section} orderLinks={orderLinks} />
              ))}
            </div>
          );
        }
        return block.section.kind === 'table' ? (
          <TableSection key={i} section={block.section} />
        ) : (
          <MatrixSection key={i} section={block.section} />
        );
      })}
      {clear.length > 0 && (
        <div className={cn(LEDGER, 'border-dashed bg-transparent')}>
          <LedgerRow heading="Nothing to report">
            <ul className="grid gap-x-4 gap-y-1.5 text-sm leading-normal text-muted-foreground @md:grid-cols-2 @3xl:grid-cols-3">
              {clear.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </LedgerRow>
        </div>
      )}
    </div>
  );
}

/**
 * Thanh điều hướng kỳ: công tắc Daily/Weekly và bộ chuyển ngày. Container rộng từ 48rem thì một dòng; hẹp hơn thì hai
 * dòng, nút lùi/tiến còn chevron 44px (tên đầy đủ vẫn đọc cho trình đọc màn hình) khi container dưới 32rem.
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
  const pager = 'h-11 w-11 px-0 md:h-9 @lg:w-auto @lg:px-3';

  return (
    <div className="@container mb-6">
      <div className="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-4">
        <div role="group" aria-label="Switch report period" className="grid grid-cols-2 gap-1.5 @3xl:flex">
          <PeriodLink to={`/bao-cao/ngay/${date}`} current={period === 'ngay'}>
            Daily
          </PeriodLink>
          <PeriodLink to={`/bao-cao/tuan/${date}`} current={period === 'tuan'}>
            Weekly
          </PeriodLink>
        </div>

        <div className="flex items-center gap-1.5">
          <Button asChild variant="outline" className={pager}>
            <Link to={link(-step)}>
              <ChevronLeftIcon className="size-4" aria-hidden="true" />
              <span className="sr-only @lg:not-sr-only">{prev}</span>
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
            className="min-w-0 flex-1 @3xl:w-44 @3xl:flex-none"
          />

          <Button asChild variant="outline" className={pager}>
            <Link to={link(step)}>
              <span className="sr-only @lg:not-sr-only">{next}</span>
              <ChevronRightIcon className="size-4" aria-hidden="true" />
            </Link>
          </Button>

          {date !== today && (
            <Button asChild variant="secondary" className="h-11 px-2.5 md:h-9 @lg:px-4">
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
        description={periodNote(period, ymd)}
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
  const me = useMe();
  const { date = '' } = useParams();
  const { pathname } = useLocation();
  const ymd = parseDate(date);
  if (ymd === null) return <NotFoundPage />;
  if (!me.can.seeReports) return <Forbidden message={REPORT_FORBIDDEN} />;
  return <ReportLoader key={pathname} period={period} date={date} ymd={ymd} />;
}

export const DayReportPage = () => <ReportPage period="ngay" />;
export const WeekReportPage = () => <ReportPage period="tuan" />;

/** `/bao-cao`: chuyển về báo cáo ngày hôm nay theo giờ VN. */
export const ReportRedirect = () => <Navigate to={`/bao-cao/ngay/${todayVn()}`} replace />;
