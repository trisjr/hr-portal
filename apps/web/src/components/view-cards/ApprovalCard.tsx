import type { ApprovalViewDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import CheckIcon from '~icons/solar/check-linear';
import ClockIcon from '~icons/solar/clock-circle-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import PauseCircleIcon from '~icons/solar/pause-circle-linear';
import RefreshCwIcon from '~icons/solar/refresh-linear';
import RotateCcwIcon from '~icons/solar/restart-linear';
import ShieldAlertIcon from '~icons/solar/shield-warning-linear';
import XCircleIcon from '~icons/solar/close-circle-linear';
import XIcon from '~icons/solar/close-linear';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { ChoiceRow, FormField } from '@/components/FormField';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { formatDate, formatTime, initialsOf } from '@/lib/format';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { absenceLabel, REQUEST_STATUS_LABELS, REQUEST_TITLE, SHIFT_LABELS, SLOT_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { busyProps, REQUEST_SHORT_LABEL, RequestTypeMark, type Act } from './shared';

type State = ApprovalViewDto['state'];
type Decided = Extract<State, { kind: 'decided' }>;

/** Nhãn quyết định chuẩn nghiệp vụ: "Accepted", "Rejected"; trạng thái khác giữ nguyên. */
const decidedVerb = (status: Decided['status']) => REQUEST_STATUS_LABELS[status];

function StatusBadge({ state }: { state: State }) {
  if (state.kind === 'pending') return <Badge variant="warning">{state.heldBy === null ? 'Open' : 'Pending'}</Badge>;
  if (state.kind === 'forbidden') return <Badge variant="secondary">View only</Badge>;
  if (state.status === 'ACCEPTED') return <Badge variant="success">Accepted</Badge>;
  if (state.status === 'REJECTED') return <Badge variant="destructive">Rejected</Badge>;
  return <Badge variant="secondary">{REQUEST_STATUS_LABELS[state.status]}</Badge>;
}

/** Một mốc trong ngày, như dòng mốc của trang Hôm nay: chấm Track Cyan và giờ cyan khi đã ghi, vòng rỗng và "—" khi thiếu. */
function PunchCell({ label, iso }: { label: string; iso: string | null }) {
  const text = formatTime(iso);
  const missing = text === '—';
  return (
    <div className="flex flex-col gap-1.5 bg-card px-3.5 py-3">
      <dt className="label-caps flex items-center gap-2 text-muted-foreground">
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-full', missing ? 'border-[1.5px] border-muted-foreground' : 'bg-info')}
        />
        {label}
      </dt>
      <dd className={cn('pl-4 font-mono text-lg leading-none font-semibold', missing ? 'text-muted-foreground' : 'text-info')}>
        {missing ? text : <time dateTime={iso ?? undefined}>{text}</time>}
      </dd>
    </div>
  );
}

/** Hộp xác nhận từ chối đơn kèm ghi chú không bắt buộc (tối đa 500 ký tự). */
function RejectDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reject request</DialogTitle>
          <DialogDescription>The note will be saved with this request and shown to the employee. Optional.</DialogDescription>
        </DialogHeader>
        <FormField label="Rejection note (optional)" counter={`${note.length}/500`}>
          <Textarea
            name="note"
            maxLength={500}
            rows={3}
            placeholder="Enter a reason for rejection if clarification is needed..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => onConfirm(note)}>
            Confirm rejection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Hộp mở lại đơn đã quyết: lý do bắt buộc (tối đa 500 ký tự), được ghi vào nhật ký điều chỉnh. */
function ReopenDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reopen request</DialogTitle>
          <DialogDescription>The request goes back to open so it can be decided again. The reason is saved in the adjustment log.</DialogDescription>
        </DialogHeader>
        <FormField label="Reason" counter={`${reason.length}/500`}>
          <Textarea
            name="reason"
            maxLength={500}
            rows={3}
            placeholder="Why does this decision need to change?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={reason.trim() === ''} onClick={() => onConfirm(reason)}>
            Confirm reopen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type AbsenceCode = 'P' | 'KL' | 'Ro';

const ABSENCE_OPTIONS: { value: AbsenceCode; label: string; description: string }[] = [
  { value: 'P', label: 'Leave (P)', description: 'Paid leave.' },
  { value: 'KL', label: 'Unpaid leave (KL)', description: 'No pay for this shift.' },
  { value: 'Ro', label: 'Absent without leave (Ro)', description: 'No credit and one violation.' },
];

/** Từ chối là nút phụ: viền Instrument Edge như nút viền, chữ và icon Alarm Red (đặt trên nền panel, đúng The Red Ground Rule). */
const REJECT_CLASS = 'text-destructive hover:bg-destructive-soft hover:text-destructive-soft-foreground';

/** Quyết định một ca vắng còn mở: P, KL, Vắng không phép, kèm phạm vi (ca sáng) và ô vi phạm nội quy; Chấm hộ; Pending. */
function AbsentDecision({ request: r, act, version }: { request: ApprovalViewDto['request']; act: Act; version: string }) {
  const [code, setCode] = useState<AbsenceCode>('P');
  const [fullDay, setFullDay] = useState(false);
  const [ruleBreach, setRuleBreach] = useState(false);
  const morning = r.shift === 'MORNING';
  const slot = morning ? 'inMorning' : 'inAfternoon';
  const proxyHref = `/admin/cham-ho?${new URLSearchParams({ personnelId: r.personnelId, workDate: r.workDate, slot }).toString()}`;
  const decide = (decision: AbsenceCode | 'pending') =>
    act.run(decision === 'pending' ? 'pending' : 'decide', {
      verb: 'decideAbsence',
      requestId: r.requestId,
      decision,
      fullDay: morning && fullDay ? 'true' : 'false',
      ruleBreach: code !== 'Ro' && ruleBreach ? 'true' : 'false',
      version,
    });

  return (
    <div className="flex flex-col gap-3">
      <RadioGroup value={code} onValueChange={(v) => setCode(v as AbsenceCode)} aria-label="Decision" className="gap-2">
        {ABSENCE_OPTIONS.map((o) => (
          <ChoiceRow key={o.value} label={o.label} description={o.description} selected={code === o.value} className="p-3">
            <RadioGroupItem value={o.value} />
          </ChoiceRow>
        ))}
      </RadioGroup>
      {morning && (
        <RadioGroup value={fullDay ? 'day' : 'shift'} onValueChange={(v) => setFullDay(v === 'day')} aria-label="Scope" className="grid grid-cols-2 gap-2">
          <ChoiceRow label="Morning only" selected={!fullDay} className="p-3">
            <RadioGroupItem value="shift" />
          </ChoiceRow>
          <ChoiceRow label="Full day" selected={fullDay} className="p-3">
            <RadioGroupItem value="day" />
          </ChoiceRow>
        </RadioGroup>
      )}
      <label className={cn('flex min-h-11 items-center gap-2.5 text-sm', code === 'Ro' && 'opacity-50')}>
        <Checkbox checked={code !== 'Ro' && ruleBreach} disabled={code === 'Ro'} onCheckedChange={(v) => setRuleBreach(v === true)} />
        Time-rule breach (adds one violation)
      </label>
      <div className="flex flex-col gap-2.5">
        <Button size="lg" className="w-full" onClick={() => decide(code)} {...busyProps(act, 'decide')}>
          <CheckIcon aria-hidden="true" />
          Confirm
        </Button>
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" asChild>
            <Link to={proxyHref}>
              <ClockIcon aria-hidden="true" />
              Proxy punch
            </Link>
          </Button>
          <Button variant="outline" size="lg" onClick={() => decide('pending')} {...busyProps(act, 'pending')}>
            <PauseCircleIcon aria-hidden="true" />
            Pending
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ApprovalCard({ view: v, act }: { view: ApprovalViewDto; act: Act }) {
  const [rejecting, setRejecting] = useState(false);
  const [reopening, setReopening] = useState(false);
  const r = v.request;
  const s = v.state;
  const who = `${v.requester.fullName} (${v.requester.personnelId})${v.requester.unit ? ` · ${v.requester.unit}` : ''}`;
  // Server so phiên bản: Admin kia đã quyết hoặc mở lại từ lúc trang này mở thì thao tác bị từ chối kèm lời nhắn.
  const version = String(r.version);
  const blocked = s.kind === 'pending' && s.approveBlocked === 'WEEK_USED';
  // Panel có nút amber đang mời bấm (Accept hoặc Confirm của ca vắng) thì viền Amber Edge, như ca đang mở ở trang Hôm nay.
  const invites = s.kind === 'pending' && (r.type === 'ABSENT_SHIFT' || !blocked);

  const decide = (decision: 'approve' | 'pending' | 'reject', note = '') =>
    act.run(decision, { verb: 'decide', requestId: r.requestId, decision, note, from: 'approval', version });
  const reopen = (reason: string) => act.run('reopen', { verb: 'reopen', requestId: r.requestId, reason, version });

  const detailRows: [string, ReactNode][] = [
    ['Requester', who],
    ['Date', <time dateTime={r.workDate}>{formatDate(r.workDate)}</time>],
  ];
  if (r.shift) detailRows.push(['Shift', SHIFT_LABELS[r.shift]]);
  detailRows.push(['Reason', r.reason || '—']);
  detailRows.push(['Note', r.note ?? '—']);

  return (
    <div className="@container">
      <div className="grid items-start gap-3 sm:gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:gap-8">
        <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
          <section className="@container rounded-md border bg-card">
            {/* Mã loại và mã đơn đi sau tiêu đề, cạnh badge trạng thái; panel hẹp thì xuống dòng dưới tên, không đứng trên h2. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
              <Avatar className="size-10 border border-border">
                <AvatarFallback className="bg-secondary text-sm font-semibold text-secondary-foreground">
                  {initialsOf(v.requester.fullName)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 font-display text-lg leading-snug font-semibold text-foreground">
                  <RequestTypeMark type={r.type} />
                  {REQUEST_TITLE[r.type]}
                </h2>
                <p className="truncate text-sm text-muted-foreground">{who}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2.5 @max-xl:w-full @max-xl:pl-13">
                <p className="label-caps text-muted-foreground">
                  {REQUEST_SHORT_LABEL[r.type]}
                </p>
                <StatusBadge state={s} />
              </div>
            </div>
            <dl className="divide-y border-t">
              {detailRows.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 px-3.5 py-2.5 @md:grid-cols-[8rem_minmax(0,1fr)]">
                  <dt className="label-caps text-muted-foreground">{label}</dt>
                  <dd className={cn('text-sm font-medium wrap-anywhere whitespace-pre-line', value === '—' ? 'text-muted-foreground' : 'text-foreground')}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-label="Attendance data for the day" className="@container rounded-md border bg-card">
            <div className="px-3.5 py-2">
              <p className="label-caps text-label">Attendance data for the day</p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">Actual punches recorded for verification before deciding</p>
            </div>
            {v.punches === null ? (
              <dl className="border-t border-dashed px-3.5 py-3">
                <dt className="label-caps text-muted-foreground">Punches</dt>
                <dd className="mt-1 text-sm font-medium text-muted-foreground">No attendance record yet</dd>
              </dl>
            ) : (
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-b-md border-t bg-border @md:grid-cols-4">
                <PunchCell label={SLOT_LABELS.inMorning} iso={v.punches.inMorning} />
                <PunchCell label={SLOT_LABELS.outMorning} iso={v.punches.outMorning} />
                <PunchCell label={SLOT_LABELS.inAfternoon} iso={v.punches.inAfternoon} />
                <PunchCell label={SLOT_LABELS.outAfternoon} iso={v.punches.outAfternoon} />
              </dl>
            )}
          </section>
        </div>

        <section
          aria-label="Admin decision"
          className={cn('rounded-md border bg-card @4xl:sticky @4xl:top-20', invites && 'border-primary-edge')}
        >
          <div className="px-3.5 py-2">
            <p className="label-caps text-label">Admin decision</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {s.kind === 'pending'
                ? 'Review the punch times and reason carefully before deciding.'
                : 'The decision has been recorded in the attendance history.'}
            </p>
          </div>
          <div className="flex flex-col gap-3 border-t px-3.5 py-3.5">
            {s.kind === 'forbidden' && (
              <Alert variant="warning">
                <ShieldAlertIcon aria-hidden="true" />
                <AlertDescription>
                  <p className="font-medium">You do not have permission to decide on this request.</p>
                </AlertDescription>
              </Alert>
            )}

            {s.kind === 'decided' && (
              <>
                <Alert variant={s.status === 'ACCEPTED' ? 'success' : s.status === 'REJECTED' ? 'destructive' : 'default'} role="status">
                  {s.status === 'ACCEPTED' ? <CheckCircle2Icon aria-hidden="true" /> : <XCircleIcon aria-hidden="true" />}
                  <AlertDescription>
                    <p className="font-semibold">
                      {r.absence !== null ? absenceLabel(r.absence) : decidedVerb(s.status)} by {s.decidedByName} at{' '}
                      {formatTime(s.decidedAt)}
                    </p>
                  </AlertDescription>
                </Alert>

                {s.canReopen && (
                  <>
                    <Button variant="outline" size="lg" className="w-full" onClick={() => setReopening(true)} {...busyProps(act, 'reopen')}>
                      <RotateCcwIcon aria-hidden="true" />
                      Reopen
                    </Button>
                    <ReopenDialog
                      open={reopening}
                      onOpenChange={setReopening}
                      onConfirm={(reason) => {
                        setReopening(false);
                        reopen(reason);
                      }}
                    />
                  </>
                )}

                {s.retry === true && (
                  <>
                    <Alert variant="warning" role="status">
                      <AlertTriangleIcon aria-hidden="true" />
                      <AlertDescription>
                        <p>Failed to update attendance record; click again to retry.</p>
                      </AlertDescription>
                    </Alert>
                    <Button variant="outline" size="lg" className="w-full" onClick={() => decide('approve')} {...busyProps(act, 'approve')}>
                      <RefreshCwIcon aria-hidden="true" />
                      Retry update
                    </Button>
                  </>
                )}
              </>
            )}

            {s.kind === 'pending' && (
              <>
                {s.heldBy !== null && (
                  <p role="status" className="flex items-center gap-2 text-sm text-subtle-foreground">
                    <PauseCircleIcon className="size-4 shrink-0" aria-hidden="true" />
                    Pending by {s.heldBy.name} at {formatTime(s.heldBy.at)}
                  </p>
                )}
                {r.type === 'ABSENT_SHIFT' ? (
                  <AbsentDecision request={r} act={act} version={version} />
                ) : (
                  <>
                    {blocked && (
                      <Alert variant="warning" role="status">
                        <AlertTriangleIcon aria-hidden="true" />
                        <AlertDescription>
                          <p>Grace has already been used this week, so this cannot be accepted. You can still reject it.</p>
                        </AlertDescription>
                      </Alert>
                    )}
                    <div className="flex flex-col gap-2.5">
                      {blocked ? (
                        // Khóa thì không còn mời bấm: nút viền kèm icon khóa, không giữ amber mờ.
                        <Button variant="outline" size="lg" className="w-full" disabled>
                          <LockIcon aria-hidden="true" />
                          Accept
                        </Button>
                      ) : (
                        <Button
                          size="lg"
                          className="w-full"
                          onClick={() => decide('approve')}
                          loading={act.busy === 'approve'}
                          disabled={act.busy !== null}
                        >
                          <CheckIcon aria-hidden="true" />
                          Accept
                        </Button>
                      )}
                      <div className="grid grid-cols-2 gap-2.5">
                        <Button variant="outline" size="lg" onClick={() => decide('pending')} {...busyProps(act, 'pending')}>
                          <PauseCircleIcon aria-hidden="true" />
                          Pending
                        </Button>
                        <Button
                          variant="outline"
                          size="lg"
                          className={REJECT_CLASS}
                          onClick={() => setRejecting(true)}
                          {...busyProps(act, 'reject')}
                        >
                          <XIcon aria-hidden="true" />
                          Reject
                        </Button>
                      </div>
                    </div>
                    <RejectDialog
                      open={rejecting}
                      onOpenChange={setRejecting}
                      onConfirm={(note) => {
                        setRejecting(false);
                        decide('reject', note);
                      }}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
