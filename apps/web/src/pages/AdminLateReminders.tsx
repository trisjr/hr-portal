import { ADMIN_ONLY } from '@hr-portal/contract';
import type {
  LateReminderLineDto,
  LateReminderMonthDto,
  LateReminderPersonDto,
  LateReminderPreviewDto,
  LateReminderSendDto,
  LateReminderSendRequestDto,
} from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import CheckCircleIcon from '~icons/solar/check-circle-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import { Fragment, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api, ApiHttpError } from '@/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatDateTime, formatTime, todayVn } from '@/lib/format';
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

/** Nhãn ngắn trên panel và câu trong dialog cho kết quả của một lượt gửi. `sentence` nhận giờ bấm Send. */
const SEND_RESULTS = {
  SENDING: { badge: 'info', label: 'Sending mail', sentence: () => 'A mail is being sent right now.' },
  SENT: { badge: 'success', label: 'Mail sent', sentence: (at) => `Mail sent ${at}.` },
  FAILED: { badge: 'destructive', label: 'Mail failed', sentence: (at) => `Sending failed ${at}.` },
  UNKNOWN: {
    badge: 'warning',
    label: 'Mail unconfirmed',
    sentence: (at) =>
      `No confirmation for the mail sent ${at}. It may already have gone out: check Sent Items of the sending mailbox before sending again.`,
  },
} satisfies Record<
  LateReminderSendDto['result'],
  { badge: 'info' | 'success' | 'destructive' | 'warning'; label: string; sentence: (at: string) => string }
>;

const NO_ANSWER =
  'No answer from the server. The mail may already have gone out: check Sent Items of the sending mailbox before sending again.';

/** `role="status"` thay cho `alert`: câu này có sẵn khi mở dialog, không phải lúc nào cũng là tin mới. */
function Note({ variant, children }: { variant: 'info' | 'success' | 'destructive' | 'warning'; children: string }) {
  return (
    <Alert variant={variant} role="status">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

interface MailPreviewProps {
  month: string;
  personnelId: string;
  sendingEnabled: boolean;
  /** Có lượt gửi mới: danh sách phía sau cần tải lại. */
  onSent: () => void;
}

/**
 * Mail server dựng, và nút Send cho đúng bản đang xem. Iframe `sandbox` rỗng: nội dung mail không chạy script và không đụng
 * được trang chứa nó. Gửi xong thì hết nút Send tới khi mở lại dialog, để bấm đúp không thành gửi lại.
 */
function MailPreview({ month, personnelId, sendingEnabled, onSent }: MailPreviewProps) {
  const path = `/api/admin/late-reminders/${month}/${encodeURIComponent(personnelId)}`;
  const { state, retry } = useApi<LateReminderPreviewDto>(`${path}/preview`);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  /** Kết quả của lượt vừa gửi từ dialog này, mới hơn `lastSend` của bản xem trước. */
  const [outcome, setOutcome] = useState<LateReminderSendDto | null>(null);
  /** Vì sao lượt vừa bấm không có kết quả. */
  const [problem, setProblem] = useState<string | null>(null);
  const reasonId = useId();

  const reload = (why: string | null) => {
    setProblem(why);
    setOutcome(null);
    retry();
  };

  const send = (request: LateReminderSendRequestDto) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    api
      .post<LateReminderSendDto>(`${path}/send`, request)
      .then(
        (result) => {
          setOutcome(result);
          onSent();
        },
        (e: unknown) => {
          // 4xx là server từ chối, chưa gửi gì. Còn lại (mất kết nối, 5xx) thì không biết mail đã đi chưa.
          const refused = e instanceof ApiHttpError && e.status < 500;
          reload(refused ? e.message : NO_ANSWER);
          if (!refused) onSent();
        },
      )
      .finally(() => {
        sending.current = false;
        setBusy(false);
      });
  };

  // Người không còn mail thì bản tải lại báo đúng lý do đó, không ghi hai lần.
  const repeated = state.status === 'error' && state.error.message === problem;
  const problemNote = problem !== null && !repeated && <Note variant="warning">{problem}</Note>;
  if (state.status !== 'ready') {
    return (
      <>
        {problemNote}
        {state.status === 'loading' ? (
          <LoadingState variant="text" />
        ) : (
          <ErrorState onRetry={retry}>{state.error.message}</ErrorState>
        )}
      </>
    );
  }
  const { to, cc, subject, html, version } = state.data;
  const last = outcome ?? state.data.lastSend;
  const fields = [
    ['To', contactLabel(to)],
    ['CC', cc.length === 0 ? 'No CC' : cc.map(contactLabel).join(', ')],
    ['Subject', subject],
  ];
  return (
    <>
      {problemNote}
      {last !== null && (
        <Note variant={SEND_RESULTS[last.result].badge}>{SEND_RESULTS[last.result].sentence(formatDateTime(last.at))}</Note>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {fields.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </Fragment>
        ))}
      </dl>
      {/* `select-none`: bấm đúp Send thì nút mất sau lần đầu, lần hai không bôi vàng cả khung mail. Chữ trong mail vẫn chọn được. */}
      <iframe title="Mail content" sandbox="" srcDoc={html} className="min-h-0 w-full flex-1 rounded-md border select-none" />
      {last?.result === 'SENDING' ? (
        <DialogFooter>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => reload(null)}>
            Check again
          </Button>
        </DialogFooter>
      ) : (
        outcome?.result !== 'SENT' && (
          <DialogFooter className="sm:items-center">
            {!sendingEnabled && (
              <p id={reasonId} className="text-sm text-muted-foreground">
                Sending is not set up yet.
              </p>
            )}
            <Button
              className="h-11 md:h-9"
              loading={busy}
              disabled={!sendingEnabled}
              aria-describedby={sendingEnabled ? undefined : reasonId}
              onClick={() => send({ version, lastSendId: last?.id ?? null })}
            >
              {last === null ? 'Send' : 'Send again'}
            </Button>
          </DialogFooter>
        )
      )}
    </>
  );
}

interface PersonProps {
  month: string;
  person: LateReminderPersonDto;
  sendingEnabled: boolean;
  onSent: () => void;
}

/** Đóng dialog cũng tải lại danh sách: lượt gửi bị từ chối nghĩa là danh sách đang hiện đã cũ. */
function PreviewButton({ month, person, sendingEnabled, onSent }: PersonProps) {
  return (
    <Dialog onOpenChange={(open) => !open && onSent()}>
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
        <MailPreview month={month} personnelId={person.personnelId} sendingEnabled={sendingEnabled} onSent={onSent} />
      </DialogContent>
    </Dialog>
  );
}

function PersonPanel(props: PersonProps) {
  const { person } = props;
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="@container overflow-hidden rounded-md border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-3.5 py-3">
        <div className="min-w-0">
          <h2 id={headingId} className="font-display text-lg font-semibold">
            {person.fullName}
          </h2>
          <p className="text-sm break-words text-muted-foreground">
            {person.personnelId} · {person.unit ?? 'No Unit'} · {person.email.trim() || 'No email'}
          </p>
          {person.lastSend !== null && (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge variant={SEND_RESULTS[person.lastSend.result].badge}>{SEND_RESULTS[person.lastSend.result].label}</Badge>
              <span className="tabular-nums">{formatDateTime(person.lastSend.at)}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-muted-foreground">
            {person.cc.length === 0 ? 'No CC' : `CC ${person.cc.map((h) => h.fullName).join(', ')}`}
          </p>
          <PreviewButton {...props} />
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
  const { state, retry, refresh } = useApi<LateReminderMonthDto>(`/api/admin/late-reminders/${month}`);
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  const { people, onTimeWindowMinutes, sendingEnabled } = state.data;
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
        <PersonPanel key={p.personnelId} month={month} person={p} sendingEnabled={sendingEnabled} onSent={refresh} />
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
