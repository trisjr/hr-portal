import type { ActionResultDto, ViewDto } from '@hr-portal/contract';
import ArrowLeftIcon from '~icons/solar/arrow-left-linear';
import type { ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { UnknownViewer } from '@/components/UnknownViewer';
import { ViewCard } from '@/components/ViewCard';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { useMe } from '@/session';
import { NotFoundPage } from './NotFound';

function Layout({ children }: { children: ReactNode }) {
  return (
    <section>
      <PageHeader
        title="Request details"
        documentTitle="Approvals"
        description="Compare daily attendance punches and make an approval decision"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/duyet">
              <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
              Pending approvals
            </Link>
          </Button>
        }
      />
      {children}
    </section>
  );
}

/** `path` đổi thì `key` ở cha đổi theo, nên mỗi đơn bắt đầu lại từ trạng thái đang tải. */
function ApprovalLoader({ path, returnTo }: { path: string; returnTo: string }) {
  const { state, retry, refresh } = useApi<ViewDto>(path);
  useLiveReload(['approvals'], refresh);
  switch (state.status) {
    case 'loading':
      return (
        <Layout>
          <LoadingState variant="detail" />
        </Layout>
      );
    case 'error':
      if (state.error instanceof ApiHttpError && state.error.status === 404) return <NotFoundPage />;
      return (
        <Layout>
          <ErrorState onRetry={retry}>{state.error.message}</ErrorState>
        </Layout>
      );
    case 'ready': {
      // Giữ nguyên `view` trả về từ POST để không làm mất cờ `retry`; chỉ refresh khi nhận `message` hoặc lỗi.
      const onResult = (r: ActionResultDto) => {
        if (r.kind === 'message') refresh();
      };
      return (
        <Layout>
          <ViewCard view={state.data} returnTo={returnTo} onResult={onResult} onError={refresh} />
        </Layout>
      );
    }
  }
}

/** `/duyet/:id`: chi tiết một đơn; server quyết định người xem được duyệt, chỉ xem hay không thấy đơn. */
export function ApprovalPage() {
  const me = useMe();
  const { id = '' } = useParams();
  const { pathname } = useLocation();
  if (me.employee === null) {
    return (
      <Layout>
        <UnknownViewer />
      </Layout>
    );
  }
  const path = `/api/approvals/${encodeURIComponent(id)}`;
  return <ApprovalLoader key={path} path={path} returnTo={pathname} />;
}
