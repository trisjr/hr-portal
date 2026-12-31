import { ADMIN_ONLY } from '@hr-portal/contract';
import type { LateReminderLineDto, LateReminderMonthDto, LateReminderPersonDto, LateReminderPreviewDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import CheckCircleIcon from '~icons/solar/check-circle-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import { Fragment, useId } from 'react';
import { Link, useSearchParams } from 'react-router';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatTime, todayVn } from '@/lib/format';
import { SHIFT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

/** `YYYY-MM`, khớp `parseMonth` của API. */
const MONTH = /^2\d{3}-(0[1-9]|1[0-2])$/;

/** Tháng cách `month` (`YYYY-MM`) `n` tháng. */
function addMonths(month: string, n: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** `YYYY-MM` thành `MM/YYYY`. */
const monthLabel = (month: string) => `${month.slice(5)}/${month.slice(0, 4)}`;

function GraceCell({ grace }: Pick<LateReminderLineDto, 'grace'>) {
  if (grace === 'approved') return <Badge variant="success">Approved</Badge>;
  if (grace === 'pending') return <Badge variant="warning">Pending</Badge>;
  return <span className="text-muted-foreground">—</span>;
}

const contactLabel = ({ fullName, email }: LateReminderPreviewDto['to']) => `${fullName} <${email}>`;

/** Mail server dựng. Iframe `sandbox` rỗng: nội dung mail không chạy script và không đụng được trang chứa nó. */
function MailPreview({ month, personnelId }: { month: string; personnelId: string }) {
  const { state, retry } = useApi<LateReminderPreviewDto>(
    `/api/admin/late-reminders/${month}/${encodeURIComponent(personnelId)}/preview`,
  );
  if (state.status === 'loading') return <LoadingState variant="text" />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  const { to, cc, subject, html } = state.data;
  const fields = [
    ['To', contactLabel(to)],
    ['CC', cc.length === 0 ? 'No CC' : cc.map(contactLabel).join(', ')],
    ['Subject', subject],
  ];
  return (
    <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {fields.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </Fragment>
        ))}
      </dl>
      <iframe title="Mail content" sandbox="" srcDoc={html} className="min-h-0 w-full flex-1 rounded-md border" />
    </>
  );
}

function PreviewButton({ month, person }: { month: string; person: LateReminderPersonDto }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11 md:h-9">
          Preview mail
        </Button>
      </DialogTrigger>
      {/* Lề hẹp trên điện thoại để mail (hẹp nhất 312px) vừa khung ở màn hình 360px. */}
      <DialogContent className="flex h-[90dvh] max-w-[calc(100%-1rem)] flex-col p-3 sm:max-w-3xl sm:p-6">
        <DialogHeader>
          <DialogTitle>Mail to {person.fullName}</DialogTitle>
          <DialogDescription>What this person would receive if the mail were sent today.</DialogDescription>
        </DialogHeader>
        <MailPreview month={month} personnelId={person.personnelId} />
      </DialogContent>
    </Dialog>
  );
}

function PersonPanel({ month, person }: { month: string; person: LateReminderPersonDto }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="@container overflow-hidden rounded-md border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-3.5 py-3">
        <div className="min-w-0">
          <h2 id={headingId} className="font-display text-lg font-semibold">
            {person.fullName}
          </h2>
          <p className="text-sm break-words text-muted-foreground">
            {person.personnelId} · {person.unit ?? 'No Unit'} · {person.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-muted-foreground">
            {person.cc.length === 0 ? 'No CC' : `CC ${person.cc.map((h) => h.fullName).join(', ')}`}
          </p>
          <PreviewButton month={month} person={person} />
        </div>
      </div>
      {person.graceWaiting && (
        <p className="flex items-start gap-2 border-t bg-warning-soft px-3.5 py-2.5 text-sm text-warning-soft-foreground">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            A grace request is still pending. Decide it in{' '}
            <Link to="/duyet" className="font-medium underline underline-offset-4">
              Approvals
            </Link>
            .
          </span>
        </p>
      )}
      <DataTable
        stack
        className="rounded-none border-0 border-t"
        caption={`Late check-ins of ${person.fullName}`}
        columns={['Date', 'Shift', 'Check-in', 'Late', 'Grace']}
        numericColumns={[2, 3]}
        rows={person.lines.map((l) => [
          formatDate(l.date),
          SHIFT_LABELS[l.shift],
          formatTime(l.checkIn),
          `${l.lateMinutes} min`,
          <GraceCell key="grace" grace={l.grace} />,
        ])}
      />
    </section>
  );
}

function LateList({ month }: { month: string }) {
  const { state, retry } = useApi<LateReminderMonthDto>(`/api/admin/late-reminders/${month}`);
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  const { people, onTimeWindowMinutes } = state.data;
  if (people.length === 0) {
    return (
      <EmptyState
        title={`Nobody to remind in ${monthLabel(month)}`}
        icon={<CheckCircleIcon className="size-5 text-success" aria-hidden="true" />}
      >
        No one has a shift more than {onTimeWindowMinutes} minutes late.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <p className="text-sm text-muted-foreground">
        {people.length === 1 ? '1 person has' : `${people.length} people have`} at least one shift more than {onTimeWindowMinutes}{' '}
        minutes late. Their shorter delays are listed too.
      </p>
      {people.map((p) => (
        <PersonPanel key={p.personnelId} month={month} person={p} />
      ))}
    </div>
  );
}

/** Tháng trước, tháng sau (tới tháng hiện tại) và nút về tháng hiện tại, như thanh tuần của trang Logwork. */
function MonthToolbar({ month, current }: { month: string; current: string }) {
  const pager = 'size-11 px-0 md:size-9';
  const href = (m: string) => `?month=${m}`;
  const nextIcon = <ChevronRightIcon className="size-4" aria-hidden="true" />;
  return (
    <div className="flex items-center gap-1.5">
      <Button asChild variant="outline" className={pager}>
        <Link to={href(addMonths(month, -1))} aria-label="Previous month">
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
        </Link>
      </Button>
      <p className="px-2 font-mono text-sm font-semibold tabular-nums">{monthLabel(month)}</p>
      {month < current ? (
        <Button asChild variant="outline" className={pager}>
          <Link to={href(addMonths(month, 1))} aria-label="Next month">
            {nextIcon}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" className={pager} disabled aria-label="Next month">
          {nextIcon}
        </Button>
      )}
      {month !== current && (
        <Button asChild variant="secondary" className="h-11 md:h-9">
          <Link to={href(current)}>This month</Link>
        </Button>
      )}
    </div>
  );
}

/** `/admin/nhac-di-muon?month=YYYY-MM`: ai có ca đi muộn quá khung đúng giờ trong tháng. Chỉ Admin và CEO. */
export function LateRemindersPage() {
  const me = useMe();
  const [params] = useSearchParams();
  if (!me.can.adminRights) return <Forbidden message={ADMIN_ONLY} />;
  const current = todayVn().slice(0, 7);
  const asked = params.get('month') ?? '';
  const month = MONTH.test(asked) && asked <= current ? asked : current;
  return (
    <section>
      <PageHeader
        title="Late reminders"
        description="Late check-ins of each person in a month, and the Head in CC"
        actions={<MonthToolbar month={month} current={current} />}
      />
      <LateList key={month} month={month} />
    </section>
  );
}
