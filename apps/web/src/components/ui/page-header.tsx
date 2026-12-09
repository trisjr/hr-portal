import { useEffect, type ReactNode } from 'react';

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
}

/** Header chuẩn cho mọi trang Enterprise; đồng bộ luôn `<title>` của tab trình duyệt. */
export function PageHeader({ title, documentTitle, badge, description, actions }: PageHeaderProps) {
  const tabTitle = documentTitle ?? title;
  useEffect(() => {
    document.title = `${tabTitle} - HR`;
  }, [tabTitle]);

  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      {/* Từ sm khối tiêu đề lấy chỗ còn lại (mô tả tự xuống dòng) nhưng không hẹp hơn h1: thiếu chỗ cho h1 thì actions xuống hàng dưới. */}
      <div className="min-w-0 space-y-1 sm:min-w-auto sm:flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold text-foreground sm:whitespace-nowrap lg:text-3xl">{title}</h1>
          {badge}
        </div>
        {description !== undefined && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions !== undefined && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
