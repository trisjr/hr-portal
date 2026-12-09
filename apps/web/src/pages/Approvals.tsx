import type { ApprovalListDto, RequestType } from '@hr-portal/contract';
import { CheckCircle2Icon, ChevronRightIcon, SearchIcon, XIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { UnknownViewer } from '@/components/UnknownViewer';
import { RequestTypeMark } from '@/components/view-cards/shared';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, todayVn } from '@/lib/format';
import { REQUEST_TITLE, SHIFT_LABELS } from '@/lib/labels';
import { hasAdminRights } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { useMe } from '@/session';
import { ADMIN_ONLY, Forbidden } from './Forbidden';

const NO_PENDING = 'No requests pending your approval.';

/** Tuổi của ngày công so với hôm nay (giờ VN), không phải giờ nộp đơn; ngày sau hôm nay hoặc sai thì `null`. */
function workDateAge(date: string, today: string): string | null {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  if (Number.isNaN(days) || days < 0) return null;
  return days === 0 ? 'Today' : days === 1 ? '1 day ago' : `${days} days ago`;
}

/** Nút lọc dạng bật/tắt: đang chọn thì viền Amber Edge, nền amber mềm như `ChoiceRow`. */
function FilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium whitespace-nowrap text-foreground transition-colors duration-150 ease-out not-aria-pressed:hover:bg-accent aria-pressed:border-primary-edge aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground md:h-8 md:px-2.5 md:text-[13px]"
    >
      {children}
    </button>
  );
}

const count = (n: number) => <span className="font-mono text-xs tabular-nums">({n})</span>;

function ApprovalList() {
  const { state, retry, refresh } = useApi<ApprovalListDto>('/api/approvals');
  useLiveReload(['approvals'], refresh);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | RequestType>('ALL');

  const items = useMemo(() => (state.status === 'ready' ? state.data.items : []), [state]);

  const availableTypes = useMemo(() => {
    const counts = new Map<RequestType, number>();
    for (const item of items) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
    return Array.from(counts.entries());
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== 'ALL' && item.type !== typeFilter) return false;
      if (q === '') return true;
      return (
        item.requesterName.toLowerCase().includes(q) ||
        REQUEST_TITLE[item.type].toLowerCase().includes(q) ||
        formatDate(item.date).includes(q)
      );
    });
  }, [items, query, typeFilter]);

  switch (state.status) {
    case 'loading':
      return <LoadingState variant="table" />;
    case 'error':
      return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
    case 'ready': {
      if (items.length === 0) {
        return (
          <EmptyState
            title={NO_PENDING}
            icon={<CheckCircle2Icon className="size-5 text-success" aria-hidden="true" />}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/">Back to Today</Link>
              </Button>
            }
          >
            All requests in your approval scope have been processed.
          </EmptyState>
        );
      }

      const hasFilter = query.trim() !== '' || typeFilter !== 'ALL';
      const today = todayVn();

      return (
        <div className="flex flex-col gap-3 sm:gap-4">
          <div role="search" aria-label="Filter pending requests" className="flex flex-col gap-3">
            <div className="relative w-full sm:w-80">
              <SearchIcon
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search by employee name or request type"
                placeholder="Search employee, request type..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pr-9 pl-9"
              />
              {query !== '' && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search query"
                  className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {availableTypes.length > 1 && (
              <div
                role="group"
                aria-label="Filter by request type"
                className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:py-0"
              >
                <FilterChip pressed={typeFilter === 'ALL'} onClick={() => setTypeFilter('ALL')}>
                  All {count(items.length)}
                </FilterChip>
                {availableTypes.map(([type, n]) => (
                  <FilterChip key={type} pressed={typeFilter === type} onClick={() => setTypeFilter(type)}>
                    <RequestTypeMark type={type} />
                    {REQUEST_TITLE[type]} {count(n)}
                  </FilterChip>
                ))}
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No requests match your filter."
              action={
                hasFilter ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setTypeFilter('ALL');
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            >
              Try changing your search query or selecting a different request type.
            </EmptyState>
          ) : (
            <DataTable
              stack
              caption="Pending requests"
              columns={['Requester', 'Request type', 'Date', 'Shift', '']}
              numericColumns={[2]}
              rows={filtered.map((r) => {
                const age = workDateAge(r.date, today);
                return [
                  <span key={`person-${r.requestId}`} className="font-medium text-foreground">
                    {r.requesterName}
                  </span>,
                  <span key={`type-${r.requestId}`} className="inline-flex items-center gap-2 text-foreground">
                    <RequestTypeMark type={r.type} />
                    {REQUEST_TITLE[r.type]}
                  </span>,
                  <span key={`date-${r.requestId}`} className="inline-flex flex-col items-end">
                    <time dateTime={r.date} className="text-sm text-foreground">
                      {formatDate(r.date)}
                    </time>
                    {age !== null && <span className="font-mono text-xs font-normal text-muted-foreground">{age}</span>}
                  </span>,
                  r.shift !== null ? (
                    <span key={`shift-${r.requestId}`} className="text-subtle-foreground">
                      {SHIFT_LABELS[r.shift]}
                    </span>
                  ) : (
                    <span key={`shift-${r.requestId}`} className="text-muted-foreground">
                      —
                    </span>
                  ),
                  <Link
                    key={r.requestId}
                    to={`/duyet/${encodeURIComponent(r.requestId)}`}
                    className="group/view inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-sm font-medium text-foreground no-underline transition-colors duration-150 ease-out hover:bg-accent @max-[36rem]:h-11 @max-[36rem]:w-full @max-[36rem]:justify-center @max-[36rem]:border @max-[36rem]:border-input"
                  >
                    View<span className="sr-only"> request from {r.requesterName}</span>
                    <ChevronRightIcon
                      className="size-4 text-muted-foreground transition-transform group-hover/view:translate-x-0.5 group-hover/view:text-foreground"
                      aria-hidden="true"
                    />
                  </Link>,
                ];
              })}
            />
          )}
        </div>
      );
    }
  }
}

/** `/duyet`: đơn còn mở chờ Admin quyết, trừ đơn của chính người xem (server lọc). Chỉ Admin và CEO vào được. */
export function ApprovalsPage() {
  const me = useMe();
  if (me.employee !== null && !hasAdminRights(me.employee.role)) return <Forbidden message={ADMIN_ONLY} />;
  return (
    <section>
      <PageHeader
        title="Approvals"
        description="Review and decide on late grace and explanation requests"
      />
      {me.employee === null ? <UnknownViewer /> : <ApprovalList />}
    </section>
  );
}
