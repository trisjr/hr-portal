import type { CSSProperties, ReactNode } from 'react';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import InboxIcon from '~icons/solar/inbox-linear';
import RefreshCwIcon from '~icons/solar/refresh-linear';

import { BrandMark } from '@/components/ui/brand-mark';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface StateProps {
  title: string;
  /** Giải thích ngắn gọn tình huống và bước tiếp theo cho người dùng. */
  children?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Trạng thái trống chuẩn Enterprise: có biểu tượng, tiêu đề, hướng dẫn và nút điều hướng tiếp. */
export function EmptyState({ title, children, icon, action, className }: StateProps) {
  return (
    <Empty className={cn('rounded-lg border border-dashed border-input bg-card px-6 py-10 text-center', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-11 rounded-md border border-border bg-muted text-muted-foreground">
          {icon ?? <InboxIcon className="size-5" aria-hidden="true" />}
        </EmptyMedia>
        <EmptyTitle className="font-display text-lg font-semibold text-foreground">{title}</EmptyTitle>
        {children !== undefined && <EmptyDescription className="max-w-md text-sm text-muted-foreground">{children}</EmptyDescription>}
      </EmptyHeader>
      {action !== undefined && <EmptyContent className="mt-2 flex-row flex-wrap justify-center">{action}</EmptyContent>}
    </Empty>
  );
}

export interface ErrorStateProps extends Omit<StateProps, 'title'> {
  title?: string;
  /** Có thì hiện nút "Thử lại". */
  onRetry?: () => void;
}

/** Trạng thái lỗi chuẩn (`role="alert"`), tùy chọn nút Thử lại hoặc điều hướng về trang chính. */
export function ErrorState({ title = 'Unable to load data', children, icon, onRetry, action, className }: ErrorStateProps) {
  const hasActions = onRetry !== undefined || action !== undefined;
  return (
    <Empty
      role="alert"
      className={cn(
        'rounded-lg border border-destructive-border bg-destructive-soft px-6 py-10 text-center',
        className,
      )}
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-11 rounded-md border border-destructive-border bg-card text-destructive"
        >
          {icon ?? <AlertCircleIcon className="size-5" aria-hidden="true" />}
        </EmptyMedia>
        <EmptyTitle className="font-display text-lg font-semibold text-destructive-soft-foreground">{title}</EmptyTitle>
        {children !== undefined && (
          <EmptyDescription className="max-w-md text-sm text-destructive-soft-foreground">{children}</EmptyDescription>
        )}
      </EmptyHeader>
      {hasActions && (
        <EmptyContent className="mt-2 flex-row flex-wrap justify-center gap-2">
          {onRetry !== undefined && (
            <Button variant="outline" onClick={onRetry}>
              <RefreshCwIcon className="size-4" aria-hidden="true" />
              Retry
            </Button>
          )}
          {action}
        </EmptyContent>
      )}
    </Empty>
  );
}

export type LoadingVariant =
  | 'text'
  | 'block'
  | 'today'
  | 'table'
  | 'detail'
  | 'proxy'
  | 'report'
  | 'session'
  | 'logwork'
  | 'attendance'
  | 'clickup-sync';

/** Skeleton đồng bộ bố cục từng màn hình; luôn công bố `role="status"` ("Đang tải") cho trình đọc màn hình. */
export function LoadingState({ variant = 'block', lines = 3 }: { variant?: LoadingVariant; lines?: number }) {
  return (
    <div role="status" className="w-full">
      <span className="sr-only">Loading</span>

      {variant === 'text' && (
        <div className="flex flex-col gap-2.5">
          {Array.from({ length: lines }, (_, i) => (
            <Skeleton key={i} className={cn('h-4', i === lines - 1 && 'w-3/5')} />
          ))}
        </div>
      )}

      {variant === 'block' && (
        <Card>
          <CardHeader className="gap-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-10 w-36" />
          </CardContent>
        </Card>
      )}

      {variant === 'session' && (
        <div className="flex min-h-dvh items-center justify-center bg-background p-6">
          <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-lg border bg-card p-8">
            <BrandMark className="size-11" />
            <div className="w-full space-y-2 text-center">
              <Skeleton className="mx-auto h-5 w-40" />
              <Skeleton className="mx-auto h-3.5 w-56" />
            </div>
            <Skeleton className="mt-1 h-2 w-full rounded-full" />
          </div>
        </div>
      )}

      {variant === 'today' && (
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[28rem_minmax(0,1fr)]">
          <div className="rounded-md border bg-card py-4 lg:border-0 lg:bg-transparent lg:py-0">
            <div className="hidden items-center justify-between gap-3 border-b pb-2 lg:flex">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-20" />
            </div>
            {/* Cùng khung với vòng ngày: điện thoại thấp, desktop vuông theo cột; vỏ vòng chiếm khoảng 86% bề rộng. */}
            <div className="flex items-center justify-center lg:mt-4 lg:aspect-square">
              <Skeleton className="size-36 rounded-full lg:size-[86%]" />
            </div>
          </div>
          <div className="@container">
            <div className="grid gap-3 sm:gap-4 @2xl:grid-cols-2">
              {Array.from({ length: 2 }, (_, i) => (
                <div key={i} className="rounded-md border bg-card">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <Skeleton className="h-3 w-44" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                  {Array.from({ length: 2 }, (_, j) => (
                    <div key={j} className="flex items-center justify-between gap-3 border-t px-3.5 py-4">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-4 w-24" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {variant === 'table' && (
        <div className="flex flex-col gap-3 sm:gap-4">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-11 w-full sm:w-80 md:h-9" />
            <div className="flex gap-1.5">
              <Skeleton className="h-10 w-20 md:h-8" />
              <Skeleton className="h-10 w-36 md:h-8" />
              <Skeleton className="h-10 w-40 md:h-8" />
            </div>
          </div>
          <div className="rounded-md border bg-card">
            <div className="flex items-center gap-8 border-b px-3.5 py-3.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-24" />
              <Skeleton className="hidden h-3 w-12 sm:block" />
              <Skeleton className="hidden h-3 w-12 sm:block" />
            </div>
            <div className="divide-y">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex items-center justify-between gap-4 px-3.5 py-3.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-4 w-44" />
                  <Skeleton className="hidden h-4 w-24 sm:block" />
                  <Skeleton className="hidden h-4 w-16 sm:block" />
                  <Skeleton className="h-8 w-16" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {variant === 'detail' && (
        <div className="@container">
          {/* Cùng khung với ApprovalCard: panel đơn và panel mốc bên trái, panel quyết định 22rem bên phải. */}
          <div className="grid items-start gap-3 sm:gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:gap-8">
            <div className="flex flex-col gap-3 sm:gap-4">
              <div className="rounded-md border bg-card">
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-5 w-14 rounded-sm" />
                </div>
                <div className="flex items-center gap-3 border-t px-3.5 py-3">
                  <Skeleton className="size-10 rounded-full" />
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-5 w-44" />
                    <Skeleton className="h-3.5 w-56 max-w-full" />
                  </div>
                </div>
                <div className="divide-y border-t">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="flex items-center gap-6 px-3.5 py-3">
                      <Skeleton className="h-3 w-16" />
                      <Skeleton className="h-4 w-40" />
                    </div>
                  ))}
                </div>
              </div>
              <div className="@container rounded-md border bg-card">
                <div className="flex flex-col gap-2 px-3.5 py-2.5">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-3.5 w-64 max-w-full" />
                </div>
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-b-md border-t bg-border @md:grid-cols-4">
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex flex-col gap-2 bg-card px-3.5 py-3">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="ml-4 h-5 w-12" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="rounded-md border bg-card">
              <div className="flex flex-col gap-2 px-3.5 py-2.5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3.5 w-56 max-w-full" />
              </div>
              <div className="flex flex-col gap-2.5 border-t px-3.5 py-3.5">
                <Skeleton className="h-11 w-full" />
                <div className="grid grid-cols-2 gap-2.5">
                  <Skeleton className="h-11" />
                  <Skeleton className="h-11" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'logwork' && (
        // Cùng khung với trang Logwork: bảng tháng 20rem bên trái từ `lg`, các panel ngày bên phải.
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-8">
          <div className="rounded-md border bg-card">
            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
            <div className="grid grid-cols-5 gap-1.5 border-t px-3.5 py-3">
              {Array.from({ length: 25 }, (_, i) => (
                <Skeleton key={i} className="h-11 rounded-sm md:h-9" />
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:gap-4">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="rounded-md border bg-card">
                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <Skeleton className="h-3 w-44" />
                  <Skeleton className="h-3 w-16" />
                </div>
                <div className="flex flex-col gap-2 border-t px-3.5 py-3">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-64 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === 'attendance' && (
        // Cùng khung với Attendance detail dưới thanh công cụ: thanh lọc (ô tìm kiếm, nút lọc), rồi panel bảng với đầu bảng,
        // dòng tiêu đề nhóm Unit và các dòng người.
        <div className="flex flex-col">
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
            <Skeleton className="h-11 w-full sm:w-80 md:h-9" />
            <div className="flex gap-1.5">
              {[16, 20, 16, 24].map((w, i) => (
                <Skeleton key={i} className="h-10 md:h-8" style={{ width: `${w * 0.25}rem` }} />
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-md border bg-card">
            <div className="flex h-16 items-end gap-10 border-b px-3 pb-2.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="hidden h-3 w-48 sm:block" />
              <Skeleton className="hidden h-3 w-48 sm:block" />
            </div>
            <div className="border-b bg-muted px-3 py-2">
              <Skeleton className="h-3 w-28" />
            </div>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex h-10 items-center gap-10 border-b px-3 last:border-b-0">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="hidden h-4 w-72 sm:block" />
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === 'clickup-sync' && (
        // Phần dưới dòng tiêu đề của panel Sync ClickUp trên trang Logwork: dòng chọn tuần, rồi dòng kết quả sync.
        <>
          <div className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5">
            <Skeleton className="h-4 w-10" />
            <Skeleton className="h-8 w-12" />
            <Skeleton className="h-8 w-12" />
          </div>
          <div className="border-t px-3.5 py-2.5">
            <Skeleton className="h-4 w-56 max-w-full" />
          </div>
        </>
      )}

      {variant === 'proxy' && (
        <div className="@container">
          {/* Cùng khung với Proxy punch: panel mốc hai ca bên trái, panel ghi mốc 22rem bên phải. */}
          <div className="grid items-start gap-3 sm:gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:gap-8">
            <div className="@container rounded-md border bg-card">
              <div className="flex flex-col gap-2 px-3.5 py-2.5">
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3.5 w-56 max-w-full" />
              </div>
              <div className="grid divide-y border-t @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
                {Array.from({ length: 2 }, (_, i) => (
                  <div key={i}>
                    <div className="flex items-center justify-between gap-3 border-b px-3.5 py-3">
                      <Skeleton className="h-3 w-44" />
                      <Skeleton className="h-4 w-12 rounded-sm" />
                    </div>
                    <div className="divide-y">
                      {Array.from({ length: 2 }, (_, j) => (
                        <div key={j} className="flex min-h-15 items-center gap-3 px-3.5 py-2.5">
                          <Skeleton className="size-4 rounded-full" />
                          <Skeleton className="h-3 w-8" />
                          <div className="flex flex-col gap-1.5">
                            <Skeleton className="h-5 w-14" />
                            <Skeleton className="h-3 w-32" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-md border bg-card">
              <div className="flex flex-col gap-2 px-3.5 py-2.5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3.5 w-48 max-w-full" />
              </div>
              <div className="flex flex-col gap-3 border-t px-3.5 py-3.5">
                <Skeleton className="h-3.5 w-12" />
                <Skeleton className="h-11 w-full md:h-9" />
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'report' && (
        <div className="flex flex-col gap-6">
          {/* Cùng khung với Report: dải snapshot (nhãn trên panel, ô ngăn Hairline, rộng theo số ô), rồi các list panel. */}
          <div className="@container flex flex-wrap gap-x-4 gap-y-6">
            {[2, 4].map((cells) => (
              <div
                key={cells}
                style={{ '--cells': cells } as CSSProperties}
                className="flex min-w-0 grow-(--cells) basis-[calc(var(--cells)*9rem)] flex-col gap-2 @3xl:max-w-[calc(var(--cells)*(100%_-_3rem)/4_+_(var(--cells)_-_1)*1rem)]"
              >
                <Skeleton className="my-0.5 h-3 w-36" />
                <div className="flex flex-1 flex-wrap gap-px overflow-hidden rounded-md border bg-border">
                  {Array.from({ length: cells }, (_, i) => (
                    <div key={i} className="flex min-w-32 flex-1 basis-32 flex-col gap-2.5 bg-card px-3.5 py-3">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-6 w-14" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {[4, 2].map((rows) => (
            <div key={rows} className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="my-0.5 h-3 w-28" />
                <Skeleton className="my-0.5 h-3 w-4" />
              </div>
              <div className="divide-y rounded-md border bg-card">
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className="px-3.5 py-3">
                    <Skeleton className={cn('h-4', i % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
