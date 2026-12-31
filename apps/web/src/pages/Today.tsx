import type { DayOffDto, LeaveType, NextShiftDto, TodayDto, ViewDto } from '@hr-portal/contract';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router';

import { DayRing, daySlots, type DaySlot } from '@/components/DayRing';
import { ShiftBar } from '@/components/ShiftBar';
import { UnknownViewer } from '@/components/UnknownViewer';
import { ViewCard } from '@/components/ViewCard';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatLongDate, formatShortDay, formatTime, todayVn } from '@/lib/format';
import { EXPIRED_NEXT_STEP, REQUEST_TITLE, SHIFT_LABELS } from '@/lib/labels';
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

const TODAY_SIGNALS = ['today', 'approvals'] as const;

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

function shiftStatus(slots: DaySlot[]): { text: string; tone: string } {
  const expired = slots.filter((s) => s.tone === 'expired').length;
  if (expired > 0) return { text: `${expired} missing`, tone: 'text-destructive' };
  if (slots.some((s) => s.tone === 'open')) return { text: 'Open now', tone: 'text-foreground' };
  const recorded = slots.filter((s) => s.tone === 'recorded').length;
  if (recorded === slots.length) return { text: 'Complete', tone: 'text-info' };
  return recorded === 0
    ? { text: 'Upcoming', tone: 'text-muted-foreground' }
    : { text: 'In shift', tone: 'text-muted-foreground' };
}

/** Panel một ca: nhãn ca kèm giờ, trạng thái ca, các mốc theo thứ tự, và một dòng việc cần làm khi có mốc hết hạn. Ca đang mở mốc thì viền amber. */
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
      <div className="divide-y border-t">
        {children}
        {slots.some((s) => s.tone === 'expired') && (
          <p className="px-3.5 py-2.5 text-sm text-muted-foreground">{EXPIRED_NEXT_STEP}</p>
        )}
      </div>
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

/** Tên lý do nghỉ: tên Ngày lễ giữ nguyên như HR nhập, loại nghỉ phép giữ mã như bảng công. */
function dayOffName(dayOff: DayOffDto): string {
  switch (dayOff.kind) {
    case 'holiday':
      return dayOff.name;
    case 'weekend':
      return 'Weekend';
    case 'leave':
      return `On leave (${dayOff.type})`;
  }
}

/** Các ngày nghỉ liền nhau cùng lý do gộp thành một đoạn. */
function daysOffSpans(daysOff: NextShiftDto['daysOff']): { from: string; to: string; name: string }[] {
  const spans: { from: string; to: string; name: string }[] = [];
  for (const { date, reason } of daysOff) {
    const name = dayOffName(reason);
    const last = spans.at(-1);
    if (last?.name === name) last.to = date;
    else spans.push({ from: date, to: date, name });
  }
  return spans;
}

/** Một chặng của đợt nghỉ: điểm trên đường kẻ đứt, nhãn thời gian, rồi nội dung. Đường kẻ nối xuống chặng sau. */
function RestStop({ dot, when, children }: { dot: string; when: string; children: ReactNode }) {
  return (
    <li className="group/stop relative pb-7 pl-7 last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-4 bottom-0 left-1 border-l border-dashed border-input group-last/stop:hidden"
      />
      <span aria-hidden="true" className={cn('absolute top-1 left-0 size-[9px] rounded-full', dot)} />
      <p className="label-caps text-label">{when}</p>
      {children}
    </li>
  );
}

/**
 * Cả ngày không có thẻ chấm công: đợt nghỉ từ hôm nay tới ca kế tiếp, đọc từ trên xuống. Lý do nghỉ hôm nay chữ lớn vì là
 * nội dung chính của trang; chặng cuối là ngày đi làm lại kèm giờ các ca phải chấm công.
 */
function DayOffPanel({ data: { dayOff, nextShift, shifts } }: { data: TodayDto }) {
  const [today, ...later] = nextShift === null ? [] : daysOffSpans(nextShift.daysOff);
  const label = dayOff === null ? 'Full day' : 'Day off';
  return (
    <section aria-label={label} className="rounded-md border border-dashed border-input/70 bg-card">
      <div className="flex items-start justify-between gap-3 px-3.5 py-2">
        <p className="label-caps min-w-0 text-label">{label}</p>
        {nextShift !== null && (
          <p className="label-caps shrink-0 text-muted-foreground">
            {nextShift.daysOff.length === 1 ? 'Back tomorrow' : `Back in ${nextShift.daysOff.length} days`}
          </p>
        )}
      </div>
      <ol className="border-t border-dashed px-3.5 py-5 sm:px-6 sm:py-7">
        <RestStop
          dot="bg-foreground"
          when={today === undefined || today.from === today.to ? 'Today' : `Today – ${formatShortDay(today.to)}`}
        >
          <h2 className="mt-1.5 text-2xl leading-tight sm:text-3xl">{dayOff === null ? 'No shifts today' : dayOffName(dayOff)}</h2>
          <p className="mt-1.5 text-muted-foreground">
            {dayOff === null
              ? 'You are not scheduled to punch in today.'
              : `${dayOff.kind === 'holiday' ? 'Public holiday. ' : ''}No punches or logwork needed today.`}
          </p>
        </RestStop>
        {later.map((span) => (
          <RestStop
            key={span.from}
            dot="border-[1.5px] border-muted-foreground"
            when={span.from === span.to ? formatShortDay(span.from) : `${formatShortDay(span.from)} – ${formatShortDay(span.to)}`}
          >
            <p className="mt-0.5 font-medium text-subtle-foreground">{span.name}</p>
          </RestStop>
        ))}
        {nextShift !== null && (
          <RestStop dot="bg-label" when={formatShortDay(nextShift.date)}>
            <h2 className="mt-1 text-xl leading-tight">Back on {formatLongDate(nextShift.date).split(',')[0]}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {SHIFT_LABELS[nextShift.shifts[0]!]} check-in opens at <time>{formatTime(nextShift.opensAt)}</time>.
            </p>
            <dl className="mt-4 grid gap-x-8 gap-y-3 @xl:grid-cols-2">
              {SHIFTS.filter(({ shift }) => nextShift.shifts.includes(shift)).map(({ shift, key, label }) => (
                <div key={shift}>
                  <dt className="mb-1 text-sm font-medium">{label}</dt>
                  <dd>
                    <ShiftBar hours={shifts[key]} status={null} inAt={null} outAt={null} />
                  </dd>
                </div>
              ))}
            </dl>
          </RestStop>
        )}
      </ol>
    </section>
  );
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
 * Đơn còn mở chờ người xem quyết (server chỉ gửi cho Admin và CEO): tổng số ở dòng đầu, tối đa 5 đơn chờ lâu nhất, hơn 5
 * thì thêm "View all". Không có đơn thì không hiện.
 */
function PendingApprovalsPanel({ pending: approvals }: { pending: TodayDto['pending'] }) {
  const total = approvals.length;
  if (total === 0) return null;
  return (
    <section aria-label="Waiting for your approval" className="rounded-md border bg-card">
      <div className="flex items-start justify-between gap-3 px-3.5 py-2">
        <p className="label-caps min-w-0 text-label">Waiting for your approval</p>
        <p className="label-caps shrink-0 text-muted-foreground tabular-nums">
          {total} {total === 1 ? 'request' : 'requests'}
        </p>
      </div>
      <div className="border-t">
        <ul className="divide-y">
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
        {total > PENDING_ROWS && (
          <div className="border-t px-3.5">
            <Link to="/duyet" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium">
              View all
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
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
      <PendingApprovalsPanel pending={data.pending} />
    </>
  );

  const noShifts = slots.length === 0 && data.shiftsOnLeave.length === 0;

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[28rem_minmax(0,1fr)]">
      {/* Một cột: vòng gọn trong panel, đứng sau các panel ca để nút chấm công lên cao. Desktop: vòng lớn đứng trần trên nền như detector của ảnh, kèm dòng đọc số mốc đã ghi. Ngày không có ca thì vòng chỉ còn đồng hồ, nên một cột bỏ hẳn. */}
      <section
        aria-label="Shift clock"
        className={cn(
          'order-last rounded-md border bg-card py-1 lg:sticky lg:top-20 lg:order-none lg:border-0 lg:bg-transparent lg:py-0',
          noShifts && 'max-lg:hidden',
        )}
      >
        {/* Viền trên trong suốt và đệm bằng dòng đầu của panel ca, để hai nhãn và hai đường kẻ thẳng hàng. */}
        <div className="hidden items-center justify-between gap-3 border-y border-t-transparent py-2 lg:flex">
          <p className="label-caps text-label">Shift clock</p>
          <p className="label-caps text-muted-foreground tabular-nums">
            {slots.length === 0 ? 'No shifts' : `${slots.filter((s) => s.tone === 'recorded').length}/${slots.length} recorded`}
          </p>
        </div>
        <div className="mx-auto max-w-[26rem] lg:mt-4 lg:max-w-none">
          <DayRing slots={slots} shifts={data.shifts} now={now} roomy={wide} />
        </div>
      </section>

      <div className="@container flex min-w-0 flex-col gap-3 sm:gap-4">
        {noShifts && <DayOffPanel data={data} />}
        {/* Hai ca đứng cạnh nhau khi mỗi panel còn rộng chừng 21rem, theo cột chứ không theo màn hình. */}
        <div className="grid gap-3 empty:hidden sm:gap-4 @2xl:grid-cols-2 @2xl:items-start">
          {SHIFTS.map(({ shift, key, label }) => {
            const leave = data.shiftsOnLeave.find((l) => l.shift === shift);
            if (leave !== undefined) return <LeavePanel key={shift} label={label} hours={data.shifts[key]} type={leave.type} />;
            const own = slots.filter((s) => s.shift === shift);
            if (own.length === 0) return null;
            return (
              <ShiftPanel key={shift} label={label} hours={data.shifts[key]} slots={own}>
                {data.punches.map(({ view }) =>
                  !isPunch(view) || view.view.shift !== shift ? null : (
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
 * Tải lại ngầm khi trang đổi theo giờ (`nextChangeAt` của server) và khi dữ liệu đổi ở nơi khác (tín hiệu `today` và
 * `approvals` cho khối đơn chờ duyệt, server chỉ gửi chủ đề người xem được nhận; tab hiện lại, có mạng lại, SSE nối lại:
 * `useLiveReload`).
 * Hẹn theo khoảng cách giữa hai giờ của server, nên đồng hồ máy lệch bao nhiêu cũng không ảnh hưởng.
 */
function useTodayAutoRefresh(data: TodayDto | null, refresh: () => void) {
  const nextChangeAt = data?.nextChangeAt ?? null;
  const serverNow = data?.now ?? null;
  useEffect(() => {
    if (nextChangeAt === null || serverNow === null) return;
    const delay = Math.max(0, Date.parse(nextChangeAt) - Date.parse(serverNow) + RELOAD_MARGIN_MS);
    const id = window.setTimeout(refresh, delay);
    return () => window.clearTimeout(id);
  }, [nextChangeAt, serverNow, refresh]);

  useLiveReload(TODAY_SIGNALS, refresh);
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
function TodayHeader() {
  return (
    <div className="max-sm:*:mb-3 max-sm:*:border-b-0 max-sm:*:pb-0 max-sm:[&_h1]:sr-only">
      <PageHeader title="Today" description={formatLongDate(todayVn())} />
    </div>
  );
}

export function TodayPage() {
  const me = useMe();

  if (me.employee === null) {
    // Owner không có hồ sơ chấm công: vào thẳng Overview.
    if (me.isOwner) return <Navigate to="/tong-quan" replace />;
    return (
      <section>
        <TodayHeader />
        <UnknownViewer />
      </section>
    );
  }

  return (
    <section>
      <TodayHeader />
      <PersonalToday />
    </section>
  );
}
