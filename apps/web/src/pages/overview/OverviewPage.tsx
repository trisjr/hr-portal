import type { LiveSignal, OverviewDto } from '@hr-portal/contract';

import { ApiHttpError } from '@/api';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { formatLongDate, formatTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { useMe } from '@/session';
import { Forbidden } from '../Forbidden';
import { AwaitingDecisionBlock } from './AwaitingDecision';
import { HealthBlock } from './Health';
import { NoLogworkBlock } from './NoLogwork';
import { RepeatViolatorsBlock } from './RepeatViolators';
import { RightNowBlock } from './RightNow';
import { TrendBlock } from './Trend';
import { UnitComparisonBlock } from './UnitComparison';

const TITLE = 'Overview';
/** Câu 403 của API cho Overview, dùng khi người xem không có quyền mà chưa cần hỏi server. */
const OVERVIEW_FORBIDDEN = 'You do not have permission to view the overview.';

/** Các khối theo thứ tự trên trang; khối vai người xem không có thì server không gửi trường đó. */
function OverviewBody({ data }: { data: OverviewDto }) {
  return (
    <div className="flex flex-col gap-6">
      <RightNowBlock block={data.rightNow} />
      {data.awaitingDecision !== undefined && <AwaitingDecisionBlock block={data.awaitingDecision} />}
      {data.health !== undefined && <HealthBlock block={data.health} date={data.date} />}
      <TrendBlock block={data.trend} />
      {data.unitComparison !== undefined && <UnitComparisonBlock block={data.unitComparison} />}
      <RepeatViolatorsBlock people={data.repeatViolators} />
      {data.noLogwork !== undefined && <NoLogworkBlock people={data.noLogwork} />}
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
        badge={data !== null && <span className="label-caps text-muted-foreground">{data.unit === null ? 'Whole company' : `Unit ${data.unit}`}</span>}
        description={data !== null ? `${formatLongDate(data.date)} · Updated ${formatTime(data.generatedAt)}` : undefined}
      />
      {state.status === 'loading' && <LoadingState variant="report" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {data !== null && <OverviewBody data={data} />}
    </section>
  );
}
