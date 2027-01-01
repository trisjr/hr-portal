import { ADMIN_ONLY } from '@hr-portal/contract';
import type {
  LateReminderContactDto,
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
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import { Fragment, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { Link, useBlocker, useSearchParams } from 'react-router';

import { api, ApiHttpError } from '@/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  if (grace === 'APPROVED') return <Badge variant="success">Approved</Badge>;
  if (grace === 'PENDING') return <Badge variant="warning">Pending</Badge>;
  return <span className="text-muted-foreground">—</span>;
}

const contactLabel = ({ fullName, email }: LateReminderContactDto) => `${fullName} <${email}>`;

const CHECK_SENT_ITEMS = 'check Sent Items of the sending mailbox before sending again';
const NOT_SET_UP = 'Sending is not set up yet.';

type Tone = 'info' | 'success' | 'destructive' | 'warning';

/** Nhãn ngắn trên panel và câu trong dialog cho kết quả của một lượt gửi. `sentence` nhận giờ bấm Send. */
const SEND_RESULTS = {
  SENDING: { variant: 'info', label: 'Sending mail', sentence: () => 'A mail is being sent right now.' },
  SENT: { variant: 'success', label: 'Mail sent', sentence: (at) => `Mail sent ${at}.` },
  // Flow báo lỗi cả khi Outlook đã nhận mail nhưng trả lời chậm (docs/power-automate-late-reminder-flow.md, mục 7).
  FAILED: {
    variant: 'destructive',
    label: 'Mail failed',
    sentence: (at) => `Sending failed ${at}. The mail may still have gone out: ${CHECK_SENT_ITEMS}.`,
  },
  UNKNOWN: {
    variant: 'warning',
    label: 'Mail unconfirmed',
    sentence: (at) => `No confirmation for the mail sent ${at}. It may already have gone out: ${CHECK_SENT_ITEMS}.`,
  },
} satisfies Record<LateReminderSendDto['result'], { variant: Tone; label: string; sentence: (at: string) => string }>;

const NO_ANSWER = `No answer from the server. The mail may already have gone out: ${CHECK_SENT_ITEMS}.`;

/** `refused`: server từ chối (4xx), chưa gửi gì. `lost`: mất kết nối hoặc 5xx, không biết mail đã đi chưa. */
type SendAnswer = { kind: 'answered'; send: LateReminderSendDto } | { kind: 'refused'; reason: string } | { kind: 'lost' };

/** Gửi mail cho một người, đúng một lần. Không bao giờ reject. */
const sendMail = (month: string, personnelId: string, request: LateReminderSendRequestDto): Promise<SendAnswer> =>
  api.post<LateReminderSendDto>(`/api/admin/late-reminders/${month}/${encodeURIComponent(personnelId)}/send`, request).then(
    (send): SendAnswer => ({ kind: 'answered', send }),
    (e: unknown): SendAnswer =>
      e instanceof ApiHttpError && e.status < 500 ? { kind: 'refused', reason: e.message } : { kind: 'lost' },
  );

/** `role="status"` thay cho `alert`: câu này có sẵn khi mở dialog, không phải lúc nào cũng là tin mới. */
function Note({ id, variant, children }: { id?: string; variant: Tone; children: string }) {
  return (
    <Alert id={id} variant={variant} role="status">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** Send khi chưa cấu hình flow: khóa hẳn, không để nút amber mờ. `reasonId`: khối ghi lý do. */
function LockedSend({ reasonId, children }: { reasonId: string; children: string }) {
  return (
    <Button variant="outline" className="h-11 md:h-9" disabled aria-describedby={reasonId}>
      <LockIcon aria-hidden="true" />
      {children}
    </Button>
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
  const { state, retry } = useApi<LateReminderPreviewDto>(
    `/api/admin/late-reminders/${month}/${encodeURIComponent(personnelId)}/preview`,
  );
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
    void sendMail(month, personnelId, request).then((answer) => {
      if (answer.kind === 'answered') setOutcome(answer.send);
      else reload(answer.kind === 'refused' ? answer.reason : NO_ANSWER);
      if (answer.kind !== 'refused') onSent();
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
  const sendLabel = last === null ? 'Send' : 'Send again';
  const fields = [
    ['To', contactLabel(to)],
    ['CC', cc.length === 0 ? 'No CC' : cc.map(contactLabel).join(', ')],
    ['Subject', subject],
  ];
  return (
    <>
      {problemNote}
      {last !== null && (
        <Note variant={SEND_RESULTS[last.result].variant}>{SEND_RESULTS[last.result].sentence(formatDateTime(last.at))}</Note>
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
          <>
            {!sendingEnabled && (
              <Note id={reasonId} variant="warning">
                {NOT_SET_UP}
              </Note>
            )}
            <DialogFooter>
              {sendingEnabled ? (
                <Button className="h-11 md:h-9" loading={busy} onClick={() => send({ version, lastSendId: last?.id ?? null })}>
                  {sendLabel}
                </Button>
              ) : (
                <LockedSend reasonId={reasonId}>{sendLabel}</LockedSend>
              )}
            </DialogFooter>
          </>
        )
      )}
    </>
  );
}

const lastIdOf = ({ lastSend }: LateReminderPersonDto) => lastSend?.id ?? null;
const hasEmail = ({ email }: LateReminderPersonDto) => email.trim() !== '';

/**
 * HR (hoặc lượt gửi vừa bị từ chối) đã đổi tick mặc định của một người: `false` là bỏ ra. Tick thì chỉ có hiệu lực khi lượt
 * gửi gần nhất vẫn là lượt HR thấy lúc tick, để người vừa được gửi thêm lần nữa không còn bị tick.
 */
type Choice = false | { lastSendId: string | null };

function isSelected(person: LateReminderPersonDto, choice: Choice | undefined): boolean {
  if (!hasEmail(person) || choice === false) return false;
  if (choice !== undefined && choice.lastSendId === lastIdOf(person)) return true;
  return person.lastSend === null || person.lastSend.result === 'FAILED';
}

/** Kết quả gửi cho một người. `lastSendId` là lượt gần nhất danh sách biết tới lúc đó: có lượt mới hơn thì kết quả này đã cũ. */
type Outcome =
  | { kind: 'answered'; send: LateReminderSendDto }
  | { kind: 'refused'; reason: string; lastSendId: string | null }
  | { kind: 'lost'; lastSendId: string | null };

/** Một lần bấm Send cho cả danh sách: `targets` giữ nguyên bản HR đã xác nhận, gửi lần lượt, `done` người đầu đã xong. */
interface Run {
  targets: LateReminderPersonDto[];
  done: number;
  /** `stopped`: không liên lạc được server nên bỏ những người còn lại. */
  status: 'sending' | 'done' | 'stopped';
}

const withPerson = (data: LateReminderMonthDto, person: LateReminderPersonDto): LateReminderMonthDto => ({
  ...data,
  people: data.people.map((p) => (p.personnelId === person.personnelId ? person : p)),
});

/** Danh sách của tháng, tick của từng người và việc gửi lần lượt cho những người được tick. */
function useBulkSend(month: string, onSendingChange: (sending: boolean) => void) {
  const path = `/api/admin/late-reminders/${month}`;
  const { state, retry, refresh, update } = useApi<LateReminderMonthDto>(path);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [run, setRun] = useState<Run | null>(null);
  const running = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const select = (people: LateReminderPersonDto[], on: boolean) =>
    setChoices((prev) => ({
      ...prev,
      ...Object.fromEntries(people.map((p) => [p.personnelId, on && { lastSendId: lastIdOf(p) }])),
    }));

  /** Rời trang thì `mounted` là `false`: người đang gửi vẫn được server gửi xong, những người sau thì thôi. */
  const send = async (targets: LateReminderPersonDto[]) => {
    if (running.current) return;
    running.current = true;
    onSendingChange(true);
    let status: Run['status'] = 'sending';
    setRun({ targets, done: 0, status });

    for (const [i, person] of targets.entries()) {
      const { personnelId, version } = person;
      const seenId = lastIdOf(person);
      const answer = await sendMail(month, personnelId, { version, lastSendId: seenId });
      if (!mounted.current) return;

      let outcome: Outcome;
      if (answer.kind === 'answered') {
        outcome = answer;
        update((data) => {
          const shown = data.people.find((p) => p.personnelId === personnelId);
          return shown === undefined ? data : withPerson(data, { ...shown, lastSend: answer.send });
        });
      } else {
        const fresh = await api.get<LateReminderMonthDto>(path).catch(() => null);
        if (!mounted.current) return;
        if (fresh !== null) update(() => fresh);
        const now = fresh?.people.find((p) => p.personnelId === personnelId);
        const nowId = now === undefined ? seenId : lastIdOf(now);
        if (answer.kind === 'refused') {
          outcome = { ...answer, lastSendId: nowId };
          select([person], false);
        } else {
          outcome = { kind: 'lost', lastSendId: seenId };
          // Có lượt gửi mới thì tick theo kết quả của lượt đó; không thì coi như chưa rõ, HR tự tick lại.
          if (nowId === seenId) select([person], false);
          if (fresh === null) status = 'stopped';
        }
      }
      setOutcomes((prev) => ({ ...prev, [personnelId]: outcome }));
      if (status !== 'stopped' && i === targets.length - 1) status = 'done';
      setRun({ targets, done: i + 1, status });
      if (status === 'stopped') break;
    }

    running.current = false;
    onSendingChange(false);
    refresh();
  };

  return { state, retry, refresh, choices, select, outcomes, run, send };
}

/** Đếm kết quả của những người đã xong trong `run`. Người mất kết nối thì theo lượt gửi mới server ghi được, nếu có. */
function countResults({ targets, done }: Run, outcomes: Record<string, Outcome>, people: LateReminderPersonDto[]) {
  const counts = { SENT: 0, FAILED: 0, UNKNOWN: 0, REFUSED: 0 };
  for (const { personnelId } of targets.slice(0, done)) {
    const outcome = outcomes[personnelId];
    if (outcome === undefined) continue;
    let result: LateReminderSendDto['result'] | 'REFUSED';
    if (outcome.kind === 'refused') result = 'REFUSED';
    else if (outcome.kind === 'answered') result = outcome.send.result;
    else {
      const last = people.find((p) => p.personnelId === personnelId)?.lastSend ?? null;
      result = last === null || last.id === outcome.lastSendId ? 'UNKNOWN' : last.result;
    }
    counts[result === 'SENDING' ? 'UNKNOWN' : result] += 1;
  }
  return counts;
}

/** Lý do của những người bị từ chối và không còn trong danh sách, nên không còn panel nào để ghi. */
function goneReasons({ targets, done }: Run, outcomes: Record<string, Outcome>, people: LateReminderPersonDto[]): string[] {
  return targets.slice(0, done).flatMap(({ personnelId, fullName }) => {
    const outcome = outcomes[personnelId];
    if (outcome?.kind !== 'refused' || people.some((p) => p.personnelId === personnelId)) return [];
    return [outcome.reason.includes(fullName) ? outcome.reason : `${fullName}: ${outcome.reason}`];
  });
}

const mails = (n: number) => (n === 1 ? '1 mail' : `${n} mails`);
const peopleWere = (n: number) => (n === 1 ? '1 person was' : `${n} people were`);

/** Dòng trạng thái của lượt gửi: đang tới ai, hoặc tổng kết. */
function runLabel(run: Run, counts: ReturnType<typeof countResults>): string {
  if (run.status === 'sending') {
    const current = run.targets[run.done];
    return `Sending ${run.done + 1} of ${run.targets.length}: ${current?.fullName ?? ''}`;
  }
  const total = `${counts.SENT} sent, ${counts.FAILED} failed, ${counts.UNKNOWN} unconfirmed`;
  return counts.REFUSED === 0 ? total : `${total}, ${counts.REFUSED} not sent`;
}

/** Việc HR cần làm sau lượt gửi. Lý do bị từ chối nằm ở panel từng người; ai đã rời danh sách thì ghi ở đây. */
function RunFollowUp({ run, counts, gone }: { run: Run; counts: ReturnType<typeof countResults>; gone: string[] }) {
  if (run.status === 'sending') return null;
  const left = run.targets.length - run.done;
  const notes = [
    run.status === 'stopped' &&
      `The server could not be reached, so sending stopped.${left === 0 ? '' : ` ${peopleWere(left)} not mailed and ${left === 1 ? 'is' : 'are'} still selected.`}`,
    counts.FAILED > 0 &&
      `Failed mails may still have gone out: ${CHECK_SENT_ITEMS}. These people stay selected: unselect anyone whose mail is there.`,
    counts.UNKNOWN > 0 && `Unconfirmed mails may already have gone out: ${CHECK_SENT_ITEMS}.`,
    counts.REFUSED > gone.length &&
      'Some people were not mailed for the reason shown at their name. Review them, and select them again if they should still get the mail.',
    ...gone,
  ].filter((note) => note !== false);
  if (notes.length === 0) return null;
  return (
    <Alert variant="warning" role="status">
      <AlertDescription>
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </AlertDescription>
    </Alert>
  );
}

/** Người đã gửi (hoặc có thể đã gửi) trong tháng nằm trong số sắp gửi. */
function confirmText(targets: LateReminderPersonDto[], month: string): string {
  const sent = targets.filter((p) => p.lastSend?.result === 'SENT').length;
  const maybe = targets.filter((p) => p.lastSend?.result === 'UNKNOWN' || p.lastSend?.result === 'SENDING').length;
  return [
    `${targets.length === 1 ? '1 person' : `${targets.length} people`} will be mailed about ${monthLabel(month)}.`,
    sent > 0 && `${sent} ${sent === 1 ? 'was' : 'were'} already mailed for this month.`,
    maybe > 0 && `${maybe} may already have been mailed for this month.`,
  ]
    .filter((s) => s !== false)
    .join(' ');
}

const bulkSendLabel = (n: number) => (n === 0 ? 'Send' : `Send ${mails(n)}`);

interface SendButtonProps {
  month: string;
  selected: LateReminderPersonDto[];
  sending: boolean;
  /** Dòng tiến độ: nhận focus sau khi xác nhận, vì nút Send lúc đó bị khóa. */
  statusRef: RefObject<HTMLParagraphElement | null>;
  onSend: (targets: LateReminderPersonDto[]) => void;
}

/** Send của cả danh sách, có hỏi lại. Số người và bản gửi chốt lúc mở hộp hỏi, danh sách tải lại phía sau không đổi được. */
function SendButton({ month, selected, sending, statusRef, onSend }: SendButtonProps) {
  const [targets, setTargets] = useState<LateReminderPersonDto[]>([]);
  const confirmed = useRef(false);
  const hintId = useId();
  /** Chưa chọn ai là còn thiếu dữ liệu, không phải bị chặn: nút viền như bị khóa nhưng không có icon khóa. */
  const nobody = !sending && selected.length === 0;
  return (
    <AlertDialog onOpenChange={(open) => open && setTargets(selected)}>
      {nobody && (
        <p id={hintId} className="text-sm text-muted-foreground">
          Select at least one person to send.
        </p>
      )}
      <AlertDialogTrigger asChild>
        <Button
          variant={nobody ? 'outline' : 'default'}
          className="h-11 md:h-9"
          loading={sending}
          disabled={nobody}
          aria-describedby={nobody ? hintId : undefined}
        >
          {bulkSendLabel(selected.length)}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          if (confirmed.current) {
            e.preventDefault();
            statusRef.current?.focus({ preventScroll: true });
          }
          confirmed.current = false;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Send {mails(targets.length)}?</AlertDialogTitle>
          <AlertDialogDescription>{confirmText(targets, month)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 md:h-9">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="h-11 md:h-9"
            onClick={() => {
              confirmed.current = true;
              onSend(targets);
            }}
          >
            Send {mails(targets.length)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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

/** Ô tick có label rộng hơn ô để chạm được bằng ngón tay (44px). */
function TouchCheckbox(props: ComponentProps<typeof Checkbox>) {
  return (
    <label className="-my-2 -ml-3.5 flex size-11 shrink-0 cursor-pointer items-center justify-center has-disabled:cursor-not-allowed">
      <Checkbox {...props} />
    </label>
  );
}

function WarningStrip({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 border-t bg-warning-soft px-3.5 py-2.5 text-sm text-warning-soft-foreground">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

interface PersonPanelProps extends PersonProps {
  selected: boolean;
  onSelect: (on: boolean) => void;
  /** Đang gửi cho cả danh sách: khóa tick. */
  locked: boolean;
  /** Đang tới lượt người này. */
  sendingNow: boolean;
  outcome: Outcome | undefined;
}

function PersonPanel({ selected, onSelect, locked, sendingNow, outcome, ...props }: PersonPanelProps) {
  const { person } = props;
  const headingId = useId();
  const result = sendingNow ? 'SENDING' : person.lastSend?.result;
  // Đã có lượt gửi mới hơn thì câu báo của lượt cũ không còn đúng.
  const problem =
    outcome !== undefined && outcome.kind !== 'answered' && outcome.lastSendId === lastIdOf(person) && !sendingNow
      ? outcome.kind === 'refused'
        ? outcome.reason
        : NO_ANSWER
      : null;
  return (
    <section aria-labelledby={headingId} className="@container overflow-hidden rounded-md border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-3.5 py-3">
        <div className="flex min-w-0 items-start">
          <TouchCheckbox
            aria-label={`Send to ${person.fullName}`}
            checked={selected}
            disabled={locked || !hasEmail(person)}
            onCheckedChange={(v) => onSelect(v === true)}
          />
          <div className="min-w-0">
            <h2 id={headingId} className="font-display text-lg font-semibold">
              {person.fullName}
            </h2>
            <p className="text-sm break-words text-muted-foreground">
              {person.personnelId} · {person.unit ?? 'No Unit'} · {person.email.trim() || 'No email'}
            </p>
            {result !== undefined && (
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Badge variant={SEND_RESULTS[result].variant}>{SEND_RESULTS[result].label}</Badge>
                {!sendingNow && person.lastSend !== null && (
                  <time dateTime={person.lastSend.at} className="text-[0.93em]">
                    {formatDateTime(person.lastSend.at)}
                  </time>
                )}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-muted-foreground">
            {person.cc.length === 0 ? 'No CC' : `CC ${person.cc.map((h) => h.fullName).join(', ')}`}
          </p>
          <PreviewButton {...props} />
        </div>
      </div>
      {problem !== null && <WarningStrip>{problem}</WarningStrip>}
      {person.graceWaiting && (
        <WarningStrip>
          A grace request is still pending. Decide it in{' '}
          <Link to="/duyet" className="font-medium underline underline-offset-4">
            Approvals
          </Link>
          .
        </WarningStrip>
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

interface LateListProps {
  month: string;
  /** Bắt đầu hoặc kết thúc gửi cho cả danh sách. */
  onSendingChange: (sending: boolean) => void;
}

function LateList({ month, onSendingChange }: LateListProps) {
  const { state, retry, refresh, choices, select, outcomes, run, send } = useBulkSend(month, onSendingChange);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const notSetUpId = useId();
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  const { people, onTimeWindowMinutes, sendingEnabled } = state.data;
  const sending = run?.status === 'sending';
  const selectable = people.filter(hasEmail);
  const selected = people.filter((p) => isSelected(p, choices[p.personnelId]));
  const counts = run === null ? null : countResults(run, outcomes, people);
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {people.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {people.length === 1 ? '1 person has' : `${people.length} people have`} at least one shift more than {onTimeWindowMinutes}{' '}
          minutes late. Their shorter delays are listed too.
        </p>
      )}
      {people.length > 0 && !sendingEnabled && (
        <Note id={notSetUpId} variant="warning">
          {NOT_SET_UP}
        </Note>
      )}
      {(people.length > 0 || run !== null) && (
        // Dính dưới header của app (56px) để nút Send và tiến độ luôn trong tầm mắt khi cuộn danh sách.
        <div className="sticky top-14 z-10 rounded-md border bg-card px-3.5 py-2.5">
          {people.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center">
                <TouchCheckbox
                  aria-label="Select all"
                  checked={selectable.length > 0 && selected.length === selectable.length}
                  disabled={sending || selectable.length === 0}
                  onCheckedChange={(v) => select(selectable, v === true)}
                />
                <span className="text-sm font-medium tabular-nums">
                  {selected.length} of {people.length} selected
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {sendingEnabled ? (
                  <SendButton
                    month={month}
                    selected={selected}
                    sending={sending}
                    statusRef={statusRef}
                    onSend={(targets) => void send(targets)}
                  />
                ) : (
                  <LockedSend reasonId={notSetUpId}>{bulkSendLabel(selected.length)}</LockedSend>
                )}
              </div>
            </div>
          )}
          <p ref={statusRef} role="status" tabIndex={-1} className="text-sm outline-none">
            {run !== null && counts !== null && (
              <span className="mt-2 block font-medium tabular-nums">{runLabel(run, counts)}</span>
            )}
          </p>
          {sending && <p className="text-sm text-muted-foreground">Keep this page open. Leaving it stops the rest.</p>}
        </div>
      )}
      {run !== null && counts !== null && <RunFollowUp run={run} counts={counts} gone={goneReasons(run, outcomes, people)} />}
      {people.length === 0 && (
        <EmptyState
          title={`Nobody to remind in ${monthLabel(month)}`}
          icon={<CheckCircleIcon className="size-5 text-success" aria-hidden="true" />}
        >
          No one has a shift more than {onTimeWindowMinutes} minutes late.
        </EmptyState>
      )}
      {people.map((p) => (
        <PersonPanel
          key={p.personnelId}
          month={month}
          person={p}
          sendingEnabled={sendingEnabled}
          onSent={refresh}
          selected={selected.includes(p)}
          onSelect={(on) => select([p], on)}
          locked={sending}
          sendingNow={sending && run.targets[run.done]?.personnelId === p.personnelId}
          outcome={outcomes[p.personnelId]}
        />
      ))}
    </div>
  );
}

interface MonthLinkProps {
  month: string;
  disabled: boolean;
  variant: 'outline' | 'secondary';
  className: string;
  'aria-label'?: string;
  children: ReactNode;
}

/** Link sang `month`; bị khóa thì là nút disabled, vì link không khóa được. */
function MonthLink({ month, disabled, variant, className, children, ...label }: MonthLinkProps) {
  if (disabled) {
    return (
      <Button variant={variant} className={className} disabled {...label}>
        {children}
      </Button>
    );
  }
  return (
    <Button asChild variant={variant} className={className}>
      <Link to={`?month=${month}`} {...label}>
        {children}
      </Link>
    </Button>
  );
}

/**
 * Tháng trước, tháng sau (tới tháng hiện tại) và nút về tháng hiện tại, như thanh tuần của trang Logwork. `locked`: đang gửi,
 * không đổi tháng được.
 */
function MonthToolbar({ month, current, locked }: { month: string; current: string; locked: boolean }) {
  const pager = { variant: 'outline', className: 'size-11 px-0 md:size-9' } as const;
  return (
    <div className="flex items-center gap-1.5">
      <MonthLink {...pager} month={addMonths(month, -1)} disabled={locked} aria-label="Previous month">
        <ChevronLeftIcon className="size-4" aria-hidden="true" />
      </MonthLink>
      <p className="px-2 font-mono text-sm font-semibold tabular-nums">{monthLabel(month)}</p>
      <MonthLink {...pager} month={addMonths(month, 1)} disabled={locked || month >= current} aria-label="Next month">
        <ChevronRightIcon className="size-4" aria-hidden="true" />
      </MonthLink>
      {month !== current && (
        <MonthLink variant="secondary" className="h-11 md:h-9" month={current} disabled={locked}>
          This month
        </MonthLink>
      )}
    </div>
  );
}

/** `/admin/nhac-di-muon?month=YYYY-MM`: ai có ca đi muộn quá khung đúng giờ trong tháng. Chỉ Admin và CEO. */
export function LateRemindersPage() {
  const me = useMe();
  const [params] = useSearchParams();
  const [sending, setSending] = useState(false);
  // Đang gửi thì nút Back và menu cũng không đổi được tháng; sang trang khác vẫn được, và việc gửi dừng lại.
  useBlocker(({ currentLocation, nextLocation }) => sending && currentLocation.pathname === nextLocation.pathname);
  if (!me.can.adminRights) return <Forbidden message={ADMIN_ONLY} />;
  const current = todayVn().slice(0, 7);
  const asked = params.get('month') ?? '';
  const month = MONTH.test(asked) && asked <= current ? asked : current;
  return (
    <section>
      <PageHeader
        title="Late reminders"
        description="Late check-ins of each person in a month, and the Head in CC"
        actions={<MonthToolbar month={month} current={current} locked={sending} />}
      />
      <LateList key={month} month={month} onSendingChange={setSending} />
    </section>
  );
}
