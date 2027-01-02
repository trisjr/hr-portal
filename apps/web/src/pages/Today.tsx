import type { LeaveType, TodayDto, ViewDto } from '@hr-portal/contract';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router';

import { DayRing, daySlots, type DaySlot } from '@/components/DayRing';
import { ShiftBar } from '@/components/ShiftBar';
import { TimeOffRing } from '@/components/TimeOffRing';
import { UnknownViewer } from '@/components/UnknownViewer';
import { ViewCard } from '@/components/ViewCard';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useWide } from '@/hooks/use-wide';
import { dayCount, formatDate, formatDeadline, formatLongDate, formatShortDay, formatTime, plural, todayVn } from '@/lib/format';
import { runsOf } from '@/lib/holidays';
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

/** Một chặng của đợt nghỉ: chấm và nét đứt nối tới chặng sau, nhãn ngày, rồi nội dung. */
function TimeOffStep({ dot, label, children }: { dot: string; label: ReactNode; children: ReactNode }) {
  return (
    <li className="group relative pb-7 pl-7 last:pb-0">
      <span aria-hidden="true" className="absolute top-4 bottom-0 left-1 border-l border-dashed border-input group-last:hidden" />
      <span aria-hidden="true" className={cn('absolute top-1 left-0 size-2 rounded-full', dot)} />
      <p className="label-caps text-label">{label}</p>
      {children}
    </li>
  );
}

/** Khoảng ngày `Sat 02/01 – Sun 03/01`, một ngày thì chỉ ghi ngày đó; `start` thay cho chữ của ngày đầu. */
export function DayRange({ from, to, start }: { from: string; to: string; start?: string }) {
  return (
    <>
      <time dateTime={from}>{start ?? formatShortDay(from)}</time>
      {to !== from && (
        <>
          {' – '}
          <time dateTime={to}>{formatShortDay(to)}</time>
        </>
      )}
    </>
  );
}

/**
 * Cả ngày không có thẻ chấm công: khung viền đứt như `LeavePanel`. Có đợt nghỉ thì là dòng thời gian từ hôm nay, qua các
 * ngày nghỉ còn lại, tới ngày đi làm lại kèm giờ mở Check-in và giờ các ca.
 */
function DayOffPanel({ dayOff, timeOff, shifts, today }: Pick<TodayDto, 'dayOff' | 'timeOff' | 'shifts'> & { today: string }) {
  const [current, ...rest] = timeOff?.ahead ?? [];
  const returnDay = timeOff === null ? null : todayVn(new Date(timeOff.next.startsAt));
  const daysLeft = returnDay === null ? 0 : dayCount(today, returnDay) - 1;
  return (
    <section aria-label="Full day" className="@container rounded-md border border-dashed border-input bg-card">
      <div className="label-caps flex items-start justify-between gap-3 px-3.5 py-2">
        <p className="min-w-0 text-label">Full day</p>
        {returnDay !== null && (
          <p className="shrink-0 text-muted-foreground tabular-nums">{daysLeft === 1 ? 'Back tomorrow' : `Back in ${daysLeft} days`}</p>
        )}
      </div>
      <ol className="border-t border-dashed px-3.5 py-5 @md:px-5">
        <TimeOffStep dot="bg-foreground" label={<DayRange from={today} to={current?.to ?? today} start="Today" />}>
          <h2 className="mt-1 text-2xl leading-tight font-semibold">{dayOffTitle(dayOff)}</h2>
          {dayOff !== null && (
            <p className="mt-1 text-sm text-muted-foreground">
              {dayOff.kind === 'holiday' && 'Public holiday. '}No punches or logwork needed today.
            </p>
          )}
        </TimeOffStep>
        {rest.map(({ from, to, reason }) => (
          <TimeOffStep key={from} dot="border border-muted-foreground bg-card" label={<DayRange from={from} to={to} />}>
            <p className="text-sm font-medium">
              {dayOffTitle(reason.kind === 'leave' ? { kind: 'leave', type: reason.types.join(', ') } : reason)}
            </p>
          </TimeOffStep>
        ))}
        {timeOff !== null && returnDay !== null && (
          <TimeOffStep dot="bg-label" label={<DayRange from={returnDay} to={returnDay} />}>
            <h2 className="mt-0.5 text-lg leading-snug font-semibold">Back on {formatLongDate(returnDay).split(',')[0]}</h2>
            <p className="text-sm text-muted-foreground">
              {SHIFT_LABELS[timeOff.next.shifts[0]!]} check-in opens at{' '}
              <time dateTime={timeOff.next.checkInOpensAt}>{formatTime(timeOff.next.checkInOpensAt)}</time>.
            </p>
            <div className="mt-3 grid gap-x-8 gap-y-3 @md:grid-cols-2">
              {SHIFTS.filter(({ shift }) => timeOff.next.shifts.includes(shift)).map(({ shift, key, label }) => (
                <div key={shift}>
                  <p className="mb-1 text-sm font-medium">{label}</p>
                  <ShiftBar hours={shifts[key]} status={null} inAt={null} outAt={null} />
                </div>
              ))}
            </div>
          </TimeOffStep>
        )}
      </ol>
    </section>
  );
}

/** Lý do nghỉ; server không biết lý do thì câu chung. */
function dayOffTitle(reason: { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; type: string } | null): string {
  if (reason === null) return 'No shifts today';
  switch (reason.kind) {
    case 'holiday':
      return reason.name;
    case 'weekend':
      return 'Weekend';
    case 'leave':
      return `On leave (${reason.type})`;
  }
}

/** Ngày lễ sau hôm nay, các ngày liền nhau cùng tên là một dòng; những ngày còn lại của Ngày lễ đang nghỉ không tính. */
function UpcomingHolidaysPanel({ holidays, today }: Pick<TodayDto, 'holidays'> & { today: string }) {
  const { can } = useMe();
  const upcoming = runsOf(holidays).filter((run) => run.days[0]!.date > today);
  return (
    <section aria-label="Upcoming holidays" className="rounded-md border bg-card">
      <p className="label-caps px-3.5 py-2 text-label">Upcoming holidays</p>
      {upcoming.length === 0 ? (
        <div className="flex min-h-12 items-center justify-between gap-3 border-t px-3.5 text-sm">
          <p className="text-muted-foreground">None announced yet.</p>
          {can.manageHrData && (
            <Link to="/admin/ngay-le" className="inline-flex min-h-11 items-center font-medium text-label underline-offset-4 hover:underline">
              Add holidays
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y border-t">
          {upcoming.map(({ name, days }) => {
            const first = days[0]!.date;
            const last = days.at(-1)!.date;
            return (
              <li key={first} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{name}</span>
                  <span className="block text-xs text-muted-foreground">
                    <DayRange from={first} to={last} />
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{plural(days.length, 'day')}</span>
              </li>
            );
          })}
        </ul>
      )}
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

/** Một dòng mở My month khi người xem còn Điểm cần xử lý, kèm giờ chốt gần nhất. Không có điểm thì không hiện. */
function IssuesLink({ issues }: Pick<TodayDto, 'issues'>) {
  if (issues === null) return null;
  return (
    <Link to="/cong-cua-toi" className={cn(rowLink, 'rounded-md border bg-card')}>
      <span className="flex min-w-0 gap-2">
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <span className="tabular-nums">
          {plural(issues.count, 'item')} to fix before <span className="whitespace-nowrap">{formatDeadline(issues.closesAt)}</span>
        </span>
      </span>
      <RowChevron />
    </Link>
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

/**
 * Vòng và các panel. Một cột: vòng gọn trong panel, đứng sau các panel để nút chấm công lên cao. Desktop: vòng lớn đứng
 * trần trên nền như detector của ảnh, kèm dòng đọc số `readout`.
 */
function RingLayout({ label, readout, ring, children }: { label: string; readout: string; ring: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[28rem_minmax(0,1fr)]">
      <section
        aria-label={label}
        className="order-last rounded-md border bg-card py-1 lg:sticky lg:top-20 lg:order-none lg:border-0 lg:bg-transparent lg:py-0"
      >
        {/* Viền trên trong suốt và đệm bằng dòng đầu của panel, để hai nhãn và hai đường kẻ thẳng hàng. */}
        <div className="hidden items-center justify-between gap-3 border-y border-t-transparent py-2 lg:flex">
          <p className="label-caps text-label">{label}</p>
          <p className="label-caps text-muted-foreground tabular-nums">{readout}</p>
        </div>
        <div className="mx-auto max-w-[26rem] lg:mt-4 lg:max-w-none">{ring}</div>
      </section>
      <div className="@container flex min-w-0 flex-col gap-3 sm:gap-4">{children}</div>
    </div>
  );
}

function TodayContent({ data, onChanged }: { data: TodayDto; onChanged: () => void }) {
  const now = useServerNow(data.now);
  // Từ `lg` vòng ngày có cột riêng bên trái, đủ chỗ cho bản cao hơn.
  const wide = useWide();
  const slots = daySlots(data.punches, data.shifts);
  const { timeOff } = data;

  const extras = (
    <>
      {data.sources.hasProxyPunch && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <InfoIcon className="size-4 shrink-0" aria-hidden="true" />
          Some punches were recorded by Admin
        </p>
      )}
      <IssuesLink issues={data.issues} />
      {data.punches.flatMap(({ view }, i) =>
        isPunch(view) ? [] : [<ViewCard key={i} view={view} returnTo="/" onResult={onChanged} onError={onChanged} />],
      )}
      <PendingApprovalsPanel pending={data.pending} />
    </>
  );

  if (slots.length === 0 && data.shiftsOnLeave.length === 0) {
    const today = todayVn(new Date(data.now));
    const panels = (
      <>
        <DayOffPanel dayOff={data.dayOff} timeOff={timeOff} shifts={data.shifts} today={today} />
        {extras}
        <UpcomingHolidaysPanel holidays={data.holidays} today={today} />
      </>
    );
    if (timeOff === null) return <div className="flex max-w-3xl flex-col gap-3 sm:gap-4">{panels}</div>;
    return (
      <RingLayout
        label="Time off"
        readout={plural(dayCount(timeOff.from, timeOff.to), 'day')}
        ring={<TimeOffRing timeOff={timeOff} now={now} roomy={wide} />}
      >
        {panels}
      </RingLayout>
    );
  }

  return (
    <RingLayout
      label="Shift clock"
      readout={`${slots.filter((s) => s.tone === 'recorded').length}/${slots.length} recorded`}
      ring={<DayRing slots={slots} shifts={data.shifts} now={now} roomy={wide} />}
    >
      {/* Hai ca đứng cạnh nhau khi mỗi panel còn rộng chừng 21rem, theo cột chứ không theo màn hình. */}
      <div className="grid gap-3 sm:gap-4 @2xl:grid-cols-2 @2xl:items-start">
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
    </RingLayout>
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
  const data = state.status === 'ready' ? state.data : null;
  useTodayAutoRefresh(data, refresh);
  return (
    <section>
      <TodayHeader now={data?.now} />
      {state.status === 'loading' && <LoadingState variant="today" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {data !== null && <TodayContent data={data} onChanged={refresh} />}
    </section>
  );
}

/** Ngày lấy từ giờ server của lần tải gần nhất, để tab mở qua đêm không ghi ngày cũ trên dữ liệu mới. */
function TodayHeader({ now }: { now?: string }) {
  return <PageHeader compact title="Today" description={formatLongDate(todayVn(now === undefined ? undefined : new Date(now)))} />;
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

  return <PersonalToday />;
}
