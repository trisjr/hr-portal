import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import { useEffect, useRef, type ReactNode } from 'react';

import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export interface DataTableProps {
  /** Tên bảng dành cho trình đọc màn hình và landmark cuộn bàn phím. */
  caption: string;
  columns: string[];
  rows: ReactNode[][];
  /** Ô đầu mỗi dòng là tiêu đề dòng (`<th scope="row">`). */
  rowHeader?: boolean;
  /**
   * Container hẹp (`< 36rem`): mỗi dòng thành một khối dọc có nhãn cột, ngăn bằng Hairline trong cùng panel. `compact` bỏ
   * nhãn cột, tiêu đề dòng và cột thao tác đứng chung hàng đầu: cho dòng đọc hiểu được mà không cần tên cột.
   */
  stack?: boolean | 'compact';
  /**
   * Cột đầu (vẫn là `td`) dính bên trái khi bảng cuộn ngang. Bảng tràn thì có Hairline ngăn cột đầu và ô chevron ở mép
   * phải đầu bảng tới khi cuộn hết; container hẹp (`< 36rem`) thì nội dung cột đầu rộng tối đa 8rem, chữ dài xuống dòng.
   */
  pinFirstColumn?: boolean;
  /** Chỉ số các cột chứa số liệu để căn phải và áp `tabular-nums`. */
  numericColumns?: number[];
  className?: string;
}

/** Cột đầu dính; Hairline ngăn chỉ hiện khi bảng tràn (`data-overflow` mà `useOverflowCue` ghi lên vùng cuộn). */
export const PINNED_COLUMN = 'sticky left-0 border-r border-r-transparent group-data-[overflow=true]/table:border-r-border';
/** Container hẹp: nội dung cột đầu rộng tối đa 8rem để còn chỗ cho các cột số. */
export const PINNED_COLUMN_CAP = '@max-xl:max-w-32 @max-xl:whitespace-normal';

/**
 * Vùng cuộn của bảng ghim cột đầu ghi lên chính nó: có tràn không (`data-overflow`), bên phải còn cột chưa xem không
 * (`data-more`). Gắn ref trả về vào vùng cuộn (class `group/table peer`); `enabled = false` thì không theo dõi.
 */
export function useOverflowCue(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || el === null) return;
    const update = () => {
      const hidden = el.scrollWidth - el.clientWidth;
      el.dataset.overflow = String(hidden > 1);
      el.dataset.more = String(hidden - el.scrollLeft > 1);
      // Thanh cuộn dọc chiếm chỗ (Windows) thì ô chevron đứng sát bên trái nó, không đè lên.
      el.parentElement?.style.setProperty('--scrollbar-width', `${el.offsetWidth - el.clientWidth - el.clientLeft * 2}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild !== null) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [enabled]);
  return ref;
}

/**
 * Còn cột bên phải chưa xem: ô chevron phẳng ở mép phải đầu bảng (không bóng, không gradient). Đặt ngay sau vùng cuộn
 * `peer` trong một khung `relative`; `className` đổi chiều cao cho khớp header nhiều tầng.
 */
export function OverflowCue({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute top-px right-[calc(var(--scrollbar-width,0px)+1px)] z-30 hidden h-10 w-8 items-center justify-center rounded-tr-[3px] border-b border-l bg-card text-muted-foreground peer-data-[more=true]:flex',
        className,
      )}
    >
      <ChevronRightIcon className="size-4" />
    </div>
  );
}

/** Bảng event (DESIGN.md "Bảng dày kiểu bảng event"): panel phẳng góc 4px, tiêu đề cột Label, dòng ngăn Hairline. */
export function DataTable({
  caption,
  columns,
  rows,
  rowHeader = false,
  stack = false,
  pinFirstColumn = false,
  numericColumns,
  className,
}: DataTableProps) {
  const numericSet = numericColumns ? new Set(numericColumns) : null;
  const scrollRef = useOverflowCue(pinFirstColumn);
  const pinned = (i: number) => pinFirstColumn && i === 0;

  const region = (
    <div
      ref={scrollRef}
      data-slot="data-table"
      role="region"
      aria-label={caption}
      tabIndex={0}
      className={cn(
        'enterprise-table-container relative w-full overflow-x-auto rounded-md border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        pinFirstColumn && 'group/table peer',
        className,
      )}
    >
      <table
        className={cn(
          'w-full border-separate border-spacing-0 caption-bottom text-sm tabular-nums',
          stack ? 'enterprise-table-stack' : 'min-w-max',
          stack === 'compact' && 'enterprise-table-compact',
        )}
      >
        <caption className="sr-only">{caption}</caption>
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow className="hover:bg-transparent">
            {columns.map((col, i) => {
              const isAction = col === '';
              const isNumeric = numericSet?.has(i) ?? false;
              const head = isAction ? <span className="sr-only">Actions</span> : col;
              return (
                <TableHead
                  key={i}
                  scope="col"
                  className={cn(
                    'h-10 border-b px-3.5',
                    (isNumeric || isAction) && 'text-right',
                    pinned(i) && [PINNED_COLUMN, 'z-20 bg-card'],
                  )}
                >
                  {pinned(i) ? <div className={PINNED_COLUMN_CAP}>{head}</div> : head}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, r) => (
            <TableRow key={r} className="group bg-card hover:bg-accent has-aria-expanded:bg-muted">
              {row.map((cell, i) => {
                const label = columns[i] ?? '';
                const isAction = label === '';
                const isNumeric = numericSet?.has(i) ?? false;
                const cellClass = cn(
                  'border-b px-3.5 py-2.5 align-middle text-sm group-last:border-b-0',
                  isNumeric && 'text-right font-medium tabular-nums',
                  isAction && 'py-1.5 text-right',
                );

                if (rowHeader && i === 0) {
                  return (
                    <TableHead
                      key={i}
                      scope="row"
                      data-label={label}
                      className={cn(
                        cellClass,
                        'sticky left-0 bg-inherit font-medium text-foreground',
                      )}
                    >
                      {cell}
                    </TableHead>
                  );
                }

                return (
                  <TableCell
                    key={i}
                    data-label={label}
                    className={cn(cellClass, pinned(i) && [PINNED_COLUMN, 'z-[1] bg-card group-hover:bg-accent'])}
                  >
                    {pinned(i) ? <div className={PINNED_COLUMN_CAP}>{cell}</div> : cell}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </table>
    </div>
  );

  if (!pinFirstColumn) return region;
  return (
    <div className="relative">
      {region}
      <OverflowCue />
    </div>
  );
}
