import { OVERVIEW_FORBIDDEN } from '@hr-portal/contract';
import type { LiveSignal, OverviewDto } from '@hr-portal/contract';

import { ApiHttpError } from '@/api';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { formatLongDate, formatTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from '../Forbidden';
import { AwaitingDecisionBlock } from './AwaitingDecision';
import { PANEL } from './Block';
import { HealthBlock } from './Health';
import { NoLogworkBlock } from './NoLogwork';
import { RepeatViolatorsBlock } from './RepeatViolators';
import { RightNowBlock } from './RightNow';
import { TrendBlock } from './Trend';
import { UnitComparisonBlock } from './UnitComparison';

const TITLE = 'Overview';

/**
 * Các khối theo thứ tự trên trang, gom thành bốn panel; khối vai người xem không có thì server không gửi trường đó. Xu
 * hướng và so sánh Unit đứng cạnh nhau từ 56rem.
 */
function OverviewBody({ data }: { data: OverviewDto }) {
  return (
    <div className="@container flex flex-col gap-6">
      <RightNowBlock block={data.rightNow} />
      {(data.awaitingDecision !== undefined || data.health !== undefined) && (
        <div className={PANEL}>
          {data.awaitingDecision !== undefined && <AwaitingDecisionBlock block={data.awaitingDecision} />}
          {data.health !== undefined && <HealthBlock block={data.health} date={data.date} />}
        </div>
      )}
      <div className={cn(PANEL, data.unitComparison !== undefined && '@4xl:grid @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl:divide-x @4xl:divide-y-0')}>
        <TrendBlock block={data.trend} />
        {data.unitComparison !== undefined && <UnitComparisonBlock block={data.unitComparison} />}
      </div>
      <div className={PANEL}>
        <RepeatViolatorsBlock people={data.repeatViolators} />
        {data.noLogwork !== undefined && <NoLogworkBlock people={data.noLogwork} />}
      </div>
    </div>
  );
}

/**
 * `/tong-quan`: tình hình hôm nay trong phạm vi người xem (server quyết qua `audienceFor`), không chọn ngày. Tải lại ngầm
 * khi có tín hiệu `attendance`, `approvals`, khi tab hiện lại và khi có mạng lại; người không có hồ sơ không có SSE nên
 * chỉ còn hai cách sau.
 */
export function OverviewPage() {
  if (!useMe().can.seeReports) return <Forbidden message={OVERVIEW_FORBIDDEN} />;
  return <OverviewContent />;
}

function OverviewContent() {
  const me = useMe();
  const { state, retry, refresh } = useApi<OverviewDto>('/api/overview');
  const signals: LiveSignal[] = me.employee === null ? [] : ['attendance', 'approvals'];
  useLiveReload(signals, refresh);

  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  const data = state.status === 'ready' ? state.data : null;
  return (
    <section>
      <PageHeader
        title={TITLE}
        compact
        description={
          data !== null ? (
            <>
              <span>{data.unit === null ? 'Whole company' : `Unit ${data.unit}`}</span>
              {' · '}
              <span>{`${formatLongDate(data.date)} · Updated ${formatTime(data.generatedAt)}`}</span>
            </>
          ) : undefined
        }
      />
      {state.status === 'loading' && <LoadingState variant="overview" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {data !== null && <OverviewBody data={data} />}
    </section>
  );
}
