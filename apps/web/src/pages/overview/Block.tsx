import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { cn } from '@/lib/utils';

/** Tiêu đề khối: cỡ Title của DESIGN.md, sentence case, như tiêu đề section của trang báo cáo. */
export const BLOCK_TITLE = 'text-[0.9375rem] leading-snug';

/** Panel của trang: các khối bên trong ngăn bằng Hairline. */
export const PANEL = 'divide-y rounded-md border bg-card';

/** Khối có biểu đồ hoặc bảng: tiêu đề (kèm phạm vi nếu có) trên, nội dung dưới. Là container cho nội dung bên trong. */
export function Block({ id, heading, aside, children }: { id: string; heading: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="@container flex min-w-0 flex-col gap-3.5 px-3.5 py-3.5">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id={id} className={BLOCK_TITLE}>
          {heading}
        </h2>
        {aside !== undefined && <p className="text-[13px] leading-5 text-muted-foreground">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * Khối là một dòng sổ, như `LedgerRow` của trang báo cáo: tiêu đề và link ở lề trái, nội dung bên phải; trang hẹp dưới
 * 48rem thì tiêu đề nằm trên, link cùng hàng với tiêu đề.
 */
export function LedgerBlock({ id, heading, action, children }: { id: string; heading: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-x-6 gap-y-2.5 px-3.5 py-3.5 @3xl:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex items-baseline justify-between gap-3 @3xl:flex-col @3xl:items-start @3xl:justify-start @3xl:gap-1">
        <h2 id={id} className={BLOCK_TITLE}>
          {heading}
        </h2>
        {action}
      </div>
      <div className="@container flex min-w-0 flex-col gap-3.5">{children}</div>
    </section>
  );
}

/** Một số đếm trong `dl`: tên, số, rồi chi tiết cùng hàng nếu đủ chỗ. Số 0 lùi về Muted để số khác 0 nổi lên. */
export function Count({ label, value, detail }: { label: string; value: number; detail?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[13px] leading-5 text-subtle-foreground">{label}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className={cn('font-display text-2xl leading-none font-semibold tabular-nums', value === 0 && 'text-muted-foreground')}>{value}</span>
        {detail !== undefined && <span className="text-[13px] leading-5 text-muted-foreground tabular-nums">{detail}</span>}
      </dd>
    </div>
  );
}

/** Link chữ sang trang chi tiết; vùng chạm nới quanh chữ cho đủ 44px mà hàng không cao thêm. */
export function BlockLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        'relative inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-label underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline',
        className,
      )}
    >
      {children}
      <ArrowRightIcon className="size-4" aria-hidden="true" />
    </Link>
  );
}

/** Khối không có gì để báo: một dòng Muted. */
export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
