import { useEffect, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  title: string;
  /** Tiêu đề tab nếu khác `title` (ví dụ giữ "Duyệt đơn - HR" cho cả chi tiết đơn). */
  documentTitle?: string;
  /** Nhãn phụ hiển thị ngay cạnh tiêu đề (ví dụ số đơn chờ duyệt). */
  badge?: ReactNode;
  /** Dòng mô tả hoặc ngày dưới tiêu đề. */
  description?: ReactNode;
  /** Nút hoặc bộ điều khiển bên phải tiêu đề. */
  actions?: ReactNode;
  /**
   * Bản gọn dưới `sm`: thanh trên đã ghi tên trang nên h1 chỉ còn cho trình đọc màn hình, header bỏ viền và bớt khoảng
   * trống, để thao tác chính nằm trong màn hình đầu.
   */
  compact?: boolean;
}

/** Header chuẩn cho mọi trang Enterprise; đồng bộ luôn `<title>` của tab trình duyệt. */
export function PageHeader({ title, documentTitle, badge, description, actions, compact = false }: PageHeaderProps) {
  const tabTitle = documentTitle ?? title;
  useEffect(() => {
    document.title = `${tabTitle} - HR`;
  }, [tabTitle]);

  return (
    <div
      className={cn(
        'mb-6 flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between',
        compact && 'max-sm:mb-3 max-sm:border-b-0 max-sm:pb-0',
      )}
    >
      {/* Từ sm khối tiêu đề rộng theo h1, không tính mô tả (`w-0 min-w-full`): thiếu chỗ thì actions xuống hàng dưới, h1 dài hơn cả hàng thì tự xuống dòng. */}
      <div className="min-w-0 space-y-1 sm:flex-auto">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className={cn('font-display text-2xl font-bold text-foreground lg:text-3xl', compact && 'max-sm:sr-only')}>{title}</h1>
          {badge}
        </div>
        {description !== undefined && <p className="text-sm text-muted-foreground sm:w-0 sm:min-w-full">{description}</p>}
      </div>
      {actions !== undefined && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
