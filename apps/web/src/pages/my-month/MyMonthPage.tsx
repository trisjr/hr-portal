import { MY_MONTH_FORBIDDEN } from '@hr-portal/contract';
import type { MyMonthDto } from '@hr-portal/contract';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { addDays, formatDateTime, formatMonth, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { useMe } from '@/session';
import { Forbidden } from '../Forbidden';
import { NotFoundPage } from '../NotFound';
import { DaysBlock } from './Days';
import { IssuesBlock } from './Issues';
import { SummaryBlock } from './Summary';

const PATH = '/cong-cua-toi';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const SIGNALS = ['today'] as const;

const previousMonth = (month: string) => addDays(`${month}-01`, -1).slice(0, 7);
const nextMonth = (month: string) => addDays(`${month}-28`, 4).slice(0, 7);

/** Nút sang tháng `to`; `null` là hết chỗ đi: nút vẫn đứng đó nhưng khóa. */
function PagerButton({ to, label, children }: { to: string | null; label: string; children: ReactNode }) {
  const className = 'size-11 md:size-9';
  if (to === null) {
    return (
      <Button variant="outline" size="icon" className={className} disabled aria-label={label}>
        {children}
      </Button>
    );
  }
  return (
    <Button asChild variant="outline" size="icon" className={className}>
      <Link to={`${PATH}?month=${to}`} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}

/** Chuyển tháng: lùi tới `firstMonth` (`null` khi chưa biết), tiến tới tháng này. */
function MonthPager({ month, firstMonth }: { month: string; firstMonth: string | null }) {
  const current = todayVn().slice(0, 7);
  return (
    <>
      <div className="flex items-center gap-1">
        <PagerButton to={firstMonth !== null && month > firstMonth ? previousMonth(month) : null} label="Previous month">
          <ChevronLeftIcon aria-hidden="true" />
        </PagerButton>
        {/* Bề rộng cố định: nút Next không chạy khi tên tháng dài ngắn khác nhau. */}
        <p className="w-32 text-center text-sm font-medium tabular-nums">{formatMonth(month)}</p>
        <PagerButton to={month < current ? nextMonth(month) : null} label="Next month">
          <ChevronRightIcon aria-hidden="true" />
        </PagerButton>
      </div>
      {/* Nằm ngoài hai nút chuyển tháng (desktop: bên trái) để chúng đứng yên khi link này hiện hay ẩn. */}
      {month !== current && (
        <Button asChild variant="ghost" size="sm" className="h-11 text-label sm:order-first md:h-9">
          <Link to={PATH}>This month</Link>
        </Button>
      )}
    </>
  );
}

/**
 * `/cong-cua-toi?month=YYYY-MM`: công của chính người xem theo tháng, mặc định tháng này, chỉ xem. Tải lại ngầm theo tín
 * hiệu `today`, khi tab hiện lại và khi có mạng lại.
 */
export function MyMonthPage() {
  const [params] = useSearchParams();
  const month = params.get('month') ?? todayVn().slice(0, 7);
  if (!useMe().can.seeMyMonth) return <Forbidden message={MY_MONTH_FORBIDDEN} />;
  if (!MONTH.test(month)) return <NotFoundPage />;
  return <MyMonthContent month={month} />;
}

/**
 * Không đặt `key` theo tháng: sang tháng khác thì thanh chuyển tháng giữ nguyên, kể cả tiêu điểm bàn phím và `firstMonth` của
 * lượt tải trước; chỉ phần thân về trạng thái đang tải tới khi có dữ liệu đúng tháng.
 */
function MyMonthContent({ month }: { month: string }) {
  const { state, retry, refresh } = useApi<MyMonthDto>(`/api/my-month/${month}`);
  useLiveReload(SIGNALS, refresh);

  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  const loaded = state.status === 'ready' ? state.data : null;
  const data = loaded?.month === month ? loaded : null;
  return (
    <section>
      <PageHeader
        title="My month"
        compact
        description={
          data !== null && data.closed && data.days.length > 0
            ? `${formatMonth(month)} closed on ${formatDateTime(data.closesAt)}. HR's timesheet is the final version.`
            : "Your own attendance, with the same codes and minutes as HR's timesheet."
        }
        actions={<MonthPager month={month} firstMonth={loaded?.firstMonth ?? null} />}
      />
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status !== 'error' && data === null && <LoadingState variant="my-month" />}
      {data !== null && data.summary !== null && <SummaryBlock summary={data.summary} closed={data.closed} closesAt={data.closesAt} />}
      {data?.issues !== undefined && <IssuesBlock month={month} closesAt={data.closesAt} groups={data.issues} />}
      {data !== null && <DaysBlock month={month} days={data.days} />}
    </section>
  );
}
