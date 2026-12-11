import type { LeaveType, TodayDto, ViewDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import ClipboardCheckIcon from '~icons/solar/clipboard-check-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router';

import { DayRing, daySlots, type DaySlot } from '@/components/DayRing';
import { UnknownViewer } from '@/components/UnknownViewer';
import { punchTitle, ViewCard } from '@/components/ViewCard';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { PunchHead } from '@/components/view-cards/PunchCards';
import { formatDate, formatLongDate, formatTime, todayVn } from '@/lib/format';
import { REQUEST_TITLE, SHIFT_LABELS } from '@/lib/labels';
import { hasAdminRights } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';

type PunchView = Extract<ViewDto, { kind: 'checkIn' | 'checkOut' }>;

const isPunch = (view: ViewDto): view is PunchView => view.kind === 'checkIn' || view.kind === 'checkOut';

const SHIFTS = [
  { shift: 'MORNING', key: 'morning', label: 'Morning shift' },
  { shift: 'AFTERNOON', key: 'afternoon', label: 'Afternoon shift' },
] as const;

/** Giờ server chạy từng giây; độ lệch giữa máy và server lấy từ `now` của lần tải gần nhất. */
function useServerNow(serverIso: string): Date {
  const [now, setNow] = useState(() => new Date(serverIso));
  useEffect(() => {
    const offset = Date.parse(serverIso) - Date.now();
    const id = window.setInterval(() => setNow(new Date(Date.now() + offset)), 1000);
    return () => window.clearInterval(id);
  }, [serverIso]);
  return now;
}

const WIDE = '(min-width: 64rem)';

function subscribeWide(onChange: () => void): () => void {
  const mql = window.matchMedia(WIDE);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** Từ `lg` vòng ngày có cột riêng bên trái, đủ chỗ cho bản cao hơn. */
function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
}

/** Khung chưa mở: chỉ hiện tiêu đề và giờ mở, tuyệt đối không có nút (spec mục 6.2). */
function NotOpenRow({ view, opensAt }: { view: PunchView; opensAt: string }) {
  return (
    <div className="px-3.5 py-2.5">
      <PunchHead title={punchTitle(view.kind, view.view.shift)} tone="upcoming">
        <p className="text-[13px] text-muted-foreground">
          <span className="font-medium">Opens at</span>{' '}
          <time dateTime={opensAt} className="text-base font-bold text-foreground">
            {formatTime(opensAt)}
          </time>
        </p>
      </PunchHead>
    </div>
  );
}

function shiftStatus(slots: DaySlot[]): { text: string; tone: string } {
  const expired = slots.filter((s) => s.tone === 'expired').length;
  if (expired > 0) return { text: `${expired} expired`, tone: 'text-destructive' };
  if (slots.some((s) => s.tone === 'open')) return { text: 'Open now', tone: 'text-foreground' };
  const recorded = slots.filter((s) => s.tone === 'recorded').length;
  if (recorded === slots.length) return { text: 'Complete', tone: 'text-info' };
  return recorded === 0
    ? { text: 'Upcoming', tone: 'text-muted-foreground' }
    : { text: 'In shift', tone: 'text-muted-foreground' };
}

/** Panel một ca: nhãn ca kèm giờ, trạng thái ca, rồi các mốc của ca theo thứ tự. Ca đang mở mốc thì viền amber. */
function ShiftPanel({
  label,
  hours,
  slots,
  children,
}: {
  label: string;
  hours: { start: string; end: string };
  slots: DaySlot[];
  children: ReactNode;
}) {
  const status = shiftStatus(slots);
  return (
    <section
      aria-label={label}
      className={cn('@container rounded-md border bg-card', slots.some((s) => s.tone === 'open') && 'border-primary-edge')}
    >
      <div className="flex items-start justify-between gap-3 px-3.5 py-2">
        <p className="label-caps min-w-0 text-label">
          {label}
          {/* Panel hẹp thì giờ ca xuống dòng thứ hai, để trạng thái ca vẫn một dòng ở bên phải. */}
          <span className="block text-muted-foreground @min-[21.25rem]:inline">
            <span className="hidden @min-[21.25rem]:inline"> · </span>
            {hours.start}–{hours.end}
          </span>
        </p>
        <p className={cn('label-caps shrink-0', status.tone)}>{status.text}</p>
      </div>
      <div className="divide-y border-t">{children}</div>
    </section>
  );
}

/** Ca nghỉ phép nửa ngày: panel mờ, ghi loại nghỉ như lưu trong dữ liệu, không có mốc. */
function LeavePanel({ label, hours, type }: { label: string; hours: { start: string; end: string }; type: LeaveType }) {
  return (
    <section aria-label={label} className="rounded-md border border-dashed bg-muted/40">
      <p className="label-caps px-3.5 py-2 text-muted-foreground">
        {label} · {hours.start}–{hours.end}
      </p>
      <p className="border-t border-dashed px-3.5 py-3 text-sm font-medium text-muted-foreground">On leave ({type})</p>
    </section>
  );
}

/** Tiêu đề khi cả ngày không có khối chấm công: lý do nếu server biết, không thì câu chung. */
function emptyTitle(dayOff: TodayDto['dayOff']): string {
  if (dayOff === null) return 'You have no attendance shifts today.';
  switch (dayOff.kind) {
    case 'holiday':
      return `Public holiday: ${dayOff.name}`;
    case 'weekend':
      return 'Weekend';
    case 'leave':
      return `On leave (${dayOff.type})`;
  }
}

const PENDING_ROWS = 5;

const rowLink =
  'group flex min-h-12 items-center justify-between gap-3 px-3.5 py-3 text-sm font-medium text-foreground no-underline transition-colors hover:bg-accent focus-visible:-outline-offset-2';

function RowChevron() {
  return (
    <ChevronRightIcon
      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
      aria-hidden="true"
    />
  );
}

/**
 * Mọi việc người xem phải xử lý, luôn hiện: đơn còn mở chờ Admin quyết (chỉ Admin và CEO, tối đa 5 đơn chờ lâu nhất kèm
 * "View all (n)"). Không có gì thì một dòng "Nothing to handle".
 */
function NeedsActionPanel({ pending }: { pending: TodayDto['pending'] }) {
  const me = useMe();
  const approvals = hasAdminRights(me.employee?.role) ? pending : [];
  const total = approvals.length;
  return (
    <section aria-label="Needs action" className="rounded-md border bg-card">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2">
        <p className={cn('label-caps flex items-center gap-2', total > 0 ? 'text-warning' : 'text-label')}>
          <AlertTriangleIcon className="size-3.5" aria-hidden="true" />
          Needs action
        </p>
        {total > 0 && <Badge variant="warning">{total}</Badge>}
      </div>
      {total === 0 && <p className="border-t px-3.5 py-3 text-sm text-muted-foreground">Nothing to handle</p>}
      {approvals.length > 0 && (
        <div className="border-t">
          <p className="label-caps flex items-center gap-2 px-3.5 pt-2.5 pb-1 text-label">
            <ClipboardCheckIcon className="size-3.5" aria-hidden="true" />
            Waiting for your approval
          </p>
          <ul aria-label="Waiting for your approval" className="divide-y">
            {approvals.slice(0, PENDING_ROWS).map((r) => (
              <li key={r.requestId}>
                <Link to={`/duyet/${encodeURIComponent(r.requestId)}`} className={rowLink}>
                  <span className="min-w-0 leading-snug">
                    <span className="block">{r.requesterName}</span>
                    <span className="block text-xs font-normal text-muted-foreground">
                      {REQUEST_TITLE[r.type]} · <span className="tabular-nums">{formatDate(r.date)}</span>
                      {r.shift !== null && <> · {SHIFT_LABELS[r.shift]}</>}
                    </span>
                  </span>
                  <RowChevron />
                </Link>
              </li>
            ))}
          </ul>
          {approvals.length > PENDING_ROWS && (
            <div className="border-t px-3.5 py-2.5">
              <Link to="/duyet" className="inline-flex items-center gap-1.5 text-sm font-medium">
                View all ({approvals.length})
                <ArrowRightIcon className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TodayContent({ data, onChanged }: { data: TodayDto; onChanged: () => void }) {
  const now = useServerNow(data.now);
  const wide = useWide();
  const slots = daySlots(data.punches, data.shifts);

  const extras = (
    <>
      {data.sources.hasProxyPunch && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <InfoIcon className="size-4 shrink-0" aria-hidden="true" />
          Some punches were recorded by Admin
        </p>
      )}
      {data.punches.flatMap(({ view }, i) =>
        isPunch(view) ? [] : [<ViewCard key={i} view={view} returnTo="/" onResult={onChanged} onError={onChanged} />],
      )}
      <NeedsActionPanel pending={data.pending} />
    </>
  );

  if (slots.length === 0 && data.shiftsOnLeave.length === 0) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <EmptyState
          title={emptyTitle(data.dayOff)}
          icon={<CheckCircle2Icon className="size-5 text-info" aria-hidden="true" />}
        >
          Have a productive workday or a restful day off.
        </EmptyState>
        {extras}
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[28rem_minmax(0,1fr)]">
      {/* Điện thoại: vòng gọn trong panel. Desktop: vòng lớn đứng trần trên nền như detector của ảnh, kèm dòng đọc số mốc đã ghi. */}
      <section
        aria-label="Shift clock"
        className="rounded-md border bg-card py-1 lg:sticky lg:top-20 lg:border-0 lg:bg-transparent lg:py-0"
      >
        <div className="hidden items-center justify-between gap-3 border-b pb-2 lg:flex">
          <p className="label-caps text-label">Shift clock</p>
          <p className="label-caps text-muted-foreground tabular-nums">
            {slots.filter((s) => s.tone === 'recorded').length}/{slots.length} recorded
          </p>
        </div>
        <div className="mx-auto max-w-[26rem] lg:mt-4 lg:max-w-none">
          <DayRing slots={slots} shifts={data.shifts} now={now} roomy={wide} />
        </div>
      </section>

      <div className="@container flex min-w-0 flex-col gap-3 sm:gap-4">
        {/* Hai ca đứng cạnh nhau khi mỗi panel còn rộng chừng 21rem, theo cột chứ không theo màn hình. */}
        <div className="grid gap-3 sm:gap-4 @2xl:grid-cols-2 @2xl:items-start">
          {SHIFTS.map(({ shift, key, label }) => {
            const leave = data.shiftsOnLeave.find((l) => l.shift === shift);
            if (leave !== undefined) return <LeavePanel key={shift} label={label} hours={data.shifts[key]} type={leave.type} />;
            const own = slots.filter((s) => s.shift === shift);
            if (own.length === 0) return null;
            return (
              <ShiftPanel key={shift} label={label} hours={data.shifts[key]} slots={own}>
                {data.punches.map(({ view, opensAt }) =>
                  !isPunch(view) || view.view.shift !== shift ? null : opensAt !== null ? (
                    <NotOpenRow key={`${view.kind}-${shift}`} view={view} opensAt={opensAt} />
                  ) : (
                    <ViewCard
                      key={`${view.kind}-${shift}`}
                      view={view}
                      returnTo="/"
                      inPanel
                      onResult={onChanged}
                      onError={onChanged}
                    />
                  ),
                )}
              </ShiftPanel>
            );
          })}
        </div>
        {extras}
      </div>
    </div>
  );
}

/** Chờ thêm sau `nextChangeAt` cho chắc đã qua mốc ở server, bù sai lệch hẹn giờ và độ trễ mạng. */
const RELOAD_MARGIN_MS = 3000;

/**
 * Tải lại ngầm khi trang đổi theo giờ (`nextChangeAt` của server) và khi dữ liệu đổi ở nơi khác (tín hiệu `today`,
 * thêm `approvals` cho Admin vì Needs action, tab hiện lại, có mạng lại, SSE nối lại: `useLiveReload`).
 * Hẹn theo khoảng cách giữa hai giờ của server, nên đồng hồ máy lệch bao nhiêu cũng không ảnh hưởng.
 */
function useTodayAutoRefresh(data: TodayDto | null, refresh: () => void) {
  const me = useMe();
  const nextChangeAt = data?.nextChangeAt ?? null;
  const serverNow = data?.now ?? null;
  useEffect(() => {
    if (nextChangeAt === null || serverNow === null) return;
    const delay = Math.max(0, Date.parse(nextChangeAt) - Date.parse(serverNow) + RELOAD_MARGIN_MS);
    const id = window.setTimeout(refresh, delay);
    return () => window.clearTimeout(id);
  }, [nextChangeAt, serverNow, refresh]);

  useLiveReload(hasAdminRights(me.employee?.role) ? ['today', 'approvals'] : ['today'], refresh);
}

function PersonalToday() {
  const { state, retry, refresh } = useApi<TodayDto>('/api/today');
  useTodayAutoRefresh(state.status === 'ready' ? state.data : null, refresh);
  switch (state.status) {
    case 'loading':
      return <LoadingState variant="today" />;
    case 'error':
      return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
    case 'ready':
      return <TodayContent data={state.data} onChanged={refresh} />;
  }
}

/** Trên điện thoại thanh trên đã ghi "Today": h1 chỉ còn cho trình đọc màn hình và header bớt khoảng trống, để nút chấm công lên cao. */
function TodayHeader({ description }: { description: ReactNode }) {
  return (
    <div className="max-sm:*:mb-3 max-sm:*:border-b-0 max-sm:*:pb-0 max-sm:[&_h1]:sr-only">
      <PageHeader title="Today" description={description} />
    </div>
  );
}

export function TodayPage() {
  const me = useMe();
  const longDate = formatLongDate(todayVn());

  if (me.employee === null) {
    // Owner không có hồ sơ chấm công: vào thẳng Overview.
    if (me.isOwner) return <Navigate to="/tong-quan" replace />;
    return (
      <section>
        <TodayHeader description={longDate} />
        <UnknownViewer />
      </section>
    );
  }

  return (
    <section>
      <TodayHeader
        description={
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Hello, {me.employee.fullName}</span>
            <span aria-hidden="true">·</span>
            <span>{longDate}</span>
          </span>
        }
      />
      <PersonalToday />
    </section>
  );
}
