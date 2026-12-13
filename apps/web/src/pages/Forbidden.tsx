import ArrowLeftIcon from '~icons/solar/arrow-left-linear';
import ShieldAlertIcon from '~icons/solar/shield-warning-linear';
import { Link } from 'react-router';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState } from '@/components/ui/states';

/** Câu 403 của các trang admin (khớp `ADMIN_ONLY` của API, nơi trả 403 cho `/api/admin/*`). */
export const ADMIN_ONLY = 'Only Admin and CEO can access this page.';

/**
 * 403 dùng chung cho mọi trang: `message` là câu server trả (hoặc câu tương ứng khi web chặn sớm theo quyền trong `/api/me`).
 * Không có nút Thử lại vì thử lại không thay đổi quyền truy cập; lối ra chuẩn là về trang Hôm nay.
 */
export function Forbidden({ message }: { message: string }) {
  return (
    <section>
      <PageHeader title="Access denied" badge={<Badge variant="destructive">403</Badge>} />
      <ErrorState
        title={message}
        icon={<ShieldAlertIcon className="size-5" aria-hidden="true" />}
        className="max-w-xl"
        action={
          <Button asChild>
            <Link to="/">
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to Today
            </Link>
          </Button>
        }
      >
        Your current account does not have permission to access this feature. Contact HR Admin if you need access.
      </ErrorState>
    </section>
  );
}
