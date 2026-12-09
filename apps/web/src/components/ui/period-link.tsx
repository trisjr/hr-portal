import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';

import { cn } from '@/lib/utils';

/**
 * Công tắc kỳ dạng link (Daily / Weekly), cùng kiểu nút lọc: đang chọn thì viền Amber Edge, nền amber mềm. Dùng ở
 * `ReportToolbar` và thanh công cụ Attendance detail.
 */
export function PeriodLink({ to, current, children }: { to: To; current: boolean; children: ReactNode }) {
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
