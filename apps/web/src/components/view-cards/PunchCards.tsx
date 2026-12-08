import type { CheckInViewDto, CheckOutViewDto, LatePromptDto } from '@hr-portal/contract';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  LogInIcon,
  LogOutIcon,
  SunriseIcon,
  SunsetIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { FormField } from '@/components/FormField';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { formatTime } from '@/lib/format';
import { EXPIRED_TEXT } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { LogworkEditorBlock } from './LogworkEditor';
import { busyProps, dateLine, Mark, shiftLabel, type Act, type PunchTone } from './shared';

/** Tiêu đề thẻ chấm công, dùng chung với khối "chưa mở" của trang Hôm nay. */
export const punchTitle = (kind: 'checkIn' | 'checkOut', shift: 'Sáng' | 'Chiều') =>
  `${shiftLabel(shift).charAt(0).toUpperCase() + shiftLabel(shift).slice(1)} ${kind === 'checkIn' ? 'Check-in' : 'Check-out'}`;

const DOT: Record<PunchTone, string> = {
  recorded: 'bg-info',
  open: 'bg-primary-ink',
  upcoming: 'border-[1.5px] border-muted-foreground',
  expired: 'bg-destructive',
};

/** Dòng đầu của một mốc trong panel ca (trang Hôm nay): chấm trạng thái, tiêu đề, giá trị bên phải. */
export function PunchHead({ title, tone, children }: { title: string; tone: PunchTone; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <div className="flex min-w-0 items-center gap-2.5">
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT[tone])} />
        <h2 className="font-display text-[15px] leading-snug font-semibold whitespace-nowrap">{title}</h2>
      </div>
      {children !== undefined && <div className="ml-auto">{children}</div>}
    </div>
  );
}

/** Dòng hết hạn trong panel ca, thẳng hàng với tiêu đề (bỏ qua chấm trạng thái). */
function ExpiredHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-1">
      <PunchHead title={title} tone="expired" />
      <p className="pl-4.5 text-sm font-medium text-destructive">{EXPIRED_TEXT}</p>
    </div>
  );
}

function ShiftIcon({ shift, active }: { shift: 'Sáng' | 'Chiều'; active?: boolean }) {
  const Icon = shift === 'Sáng' ? SunriseIcon : SunsetIcon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-lg border',
        active
          ? 'border-primary-border bg-primary-soft text-primary-soft-foreground'
          : 'border-border bg-muted text-muted-foreground',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

function LateBlock({ late }: { late: LatePromptDto }) {
  switch (late.kind) {
    case 'none':
      return null;
    case 'askReason':
      return (
        <Alert variant="warning" role="status">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertDescription>
            <p>You are {late.lateMinutes} minutes late. Enter a reason to request grace from Admin (optional).</p>
          </AlertDescription>
        </Alert>
      );
    case 'ineligible':
      return (
        <Alert variant="warning" role="status">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertDescription>
            <p>
              {late.why === 'TOO_LATE'
                ? `You are ${late.lateMinutes} minutes late. Arrivals 30+ minutes late are not eligible for grace.`
                : `You are ${late.lateMinutes} minutes late. You have already used your weekly grace allowance.`}
            </p>
          </AlertDescription>
        </Alert>
      );
    case 'graceRequested':
      return (
        <Alert variant="info" role="status">
          <CheckCircle2Icon aria-hidden="true" />
          <AlertDescription>
            <p>
              {`You are ${late.lateMinutes} minutes late. Your reason has been sent to Admin for grace approval.`}
            </p>
          </AlertDescription>
        </Alert>
      );
    case 'reasonSkipped':
      return (
        <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          You are {late.lateMinutes} minutes late. No reason provided, so no grace request was sent.
        </p>
      );
  }
}

/** Toast khi form người xem đang gõ biến mất vì việc đã xong ở nơi khác (tải lại ngầm theo realtime). */
export const UPDATED_ELSEWHERE = 'Updated from another device.';

/** `onDraft` nhận chữ đang gõ; gửi đi thì nhận chuỗi rỗng (form biến mất vì chính lượt gửi này, không báo). */
function LateReasonForm({ v, act, onDraft }: { v: CheckInViewDto; act: Act; onDraft: (text: string) => void }) {
  const [reason, setReason] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onDraft('');
    act.run('reason', { verb: 'lateReason', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, reason });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3.5">
      <FormField label="Reason for being late" counter={`${reason.length}/500`}>
        <Textarea
          name="reason"
          maxLength={500}
          rows={3}
          placeholder="Briefly explain why you are late for Admin grace review..."
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            onDraft(e.target.value);
          }}
        />
      </FormField>
      <Button type="submit" size="lg" className="self-start" {...busyProps(act, 'reason')}>
        Submit reason
      </Button>
    </form>
  );
}

/** Ghi chú mốc tùy chọn của In muộn không được ân hạn (ADR 0009): chỉ để Admin đọc, không tạo đơn, bỏ trống vẫn được. */
function LateNoteForm({ v, act }: { v: CheckInViewDto; act: Act }) {
  const [note, setNote] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act.run('note', { verb: 'lateReason', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, reason: note });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3.5">
      <FormField label="Note for Admin (optional)" counter={`${note.length}/500`}>
        <Textarea
          name="note"
          maxLength={500}
          rows={3}
          placeholder="Briefly explain why you are late. Admin reads this note; it does not request grace..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      <Button type="submit" size="lg" className="self-start" {...busyProps(act, 'note')}>
        Save note
      </Button>
    </form>
  );
}

/**
 * Thẻ Check-in. `inPanel`: dựng như một mốc trong panel ca của trang Hôm nay (không khung riêng; mốc đã ghi gọn
 * một dòng, chỉ mở rộng khi còn thao tác hoặc thông báo).
 */
export function CheckInCard({ view: v, act, inPanel = false }: { view: CheckInViewDto; act: Act; inPanel?: boolean }) {
  const title = punchTitle('checkIn', v.shift);
  const base = { verb: 'punch', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, card: 'CHECK_IN' };
  const s = v.state;

  // Form lý do đang có chữ chưa gửi mà biến mất (lý do đã gửi ở thiết bị khác): báo bằng toast.
  const asking = s.kind === 'done' && s.late.kind === 'askReason';
  const draft = useRef('');
  useEffect(() => {
    if (!asking && draft.current.trim() !== '') toast.info(UPDATED_ELSEWHERE);
    if (!asking) draft.current = '';
  }, [asking]);

  const badge =
    s.kind === 'open' ? (
      <Badge variant="primary">
        <span className="size-1.5 rounded-full bg-primary-ink" aria-hidden="true" />
        Open
      </Badge>
    ) : s.kind === 'done' ? (
      <Badge variant="info">
        <CheckCircle2Icon aria-hidden="true" />
        Recorded
      </Badge>
    ) : (
      <Badge variant="destructive">
        <AlertTriangleIcon aria-hidden="true" />
        Expired
      </Badge>
    );

  const checkIn = (
    <>
      <p className="text-sm text-muted-foreground">Click to record your shift check-in.</p>
      <Button size="punch" onClick={() => act.run('confirm', { ...base, choice: 'confirm' })} {...busyProps(act, 'confirm')}>
        <LogInIcon aria-hidden="true" />
        Check-in
      </Button>
    </>
  );

  const doneDetails = s.kind === 'done' && (
    <>
      <LateBlock late={s.late} />
      {s.late.kind === 'askReason' && <LateReasonForm v={v} act={act} onDraft={(text) => (draft.current = text)} />}
      {s.late.kind === 'ineligible' && !s.note && <LateNoteForm v={v} act={act} />}
      {s.note && <PunchNoteLine note={s.note} />}
      {s.outAt !== null && <Mark size="small" label="Left early at" iso={s.outAt} />}
    </>
  );

  const expiredMarks = s.kind === 'expired' && (
    <>
      {s.inAt !== null && <Mark size="small" label="Checked in at" iso={s.inAt} />}
      {s.outAt !== null && <Mark size="small" label="Left early at" iso={s.outAt} />}
    </>
  );

  if (inPanel) {
    return (
      <div className={cn('flex flex-col gap-3 px-3.5', s.kind === 'open' ? 'py-3.5' : 'py-2.5')}>
        {s.kind === 'open' && (
          <>
            <PunchHead title={title} tone="open" />
            {checkIn}
          </>
        )}
        {s.kind === 'done' && (
          <>
            <PunchHead title={title} tone="recorded">
              <Mark size="small" label="Checked in at" iso={s.inAt} className="text-[13px] [&_time]:text-info" />
            </PunchHead>
            {doneDetails}
          </>
        )}
        {s.kind === 'expired' && (
          <>
            <ExpiredHead title={title} />
            {expiredMarks}
          </>
        )}
      </div>
    );
  }

  const cardTone =
    s.kind === 'open' ? 'border-primary-edge' : s.kind === 'done' ? 'border-info-border' : 'border-destructive-border';

  return (
    <Card className={cn('gap-4 py-5', cardTone)}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShiftIcon shift={v.shift} active={s.kind === 'open'} />
          <div className="min-w-0">
            <CardTitle className="text-[15px]">
              <h2 className="whitespace-nowrap">{title}</h2>
            </CardTitle>
            <CardDescription className="text-xs whitespace-nowrap">{dateLine(v.workDate)}</CardDescription>
          </div>
        </div>
        {badge}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3.5 px-5">
        {s.kind === 'expired' && (
          <div className="flex flex-col gap-2.5">
            <Alert variant="destructive">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertDescription>
                <p className="font-medium">{EXPIRED_TEXT}</p>
              </AlertDescription>
            </Alert>
            {expiredMarks}
          </div>
        )}

        {s.kind === 'open' && checkIn}

        {s.kind === 'done' && (
          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-info-border bg-info-soft px-3.5 py-2.5">
              <Mark label="Checked in at" iso={s.inAt} className="[&_time]:text-info-soft-foreground" />
            </div>
            {doneDetails}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Form Out trước giờ hết ca (ADR 0009): ghi chú mốc bắt buộc, nút khóa tới khi ô có chữ (khoảng trắng không tính).
 * Ghi chú gửi kèm lượt bấm Check-out, đã bỏ khoảng trắng hai đầu.
 */
function EarlyOutForm({ base, endsAt, act }: { base: Record<string, string>; endsAt: string; act: Act }) {
  const [note, setNote] = useState('');
  const busy = busyProps(act, 'early');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act.run('early', { ...base, choice: 'confirm', note: note.trim() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3.5">
      <p className="text-sm text-muted-foreground">
        The shift ends at {formatTime(endsAt)}. Checking out now counts as leaving early, and Admin will read your note.
      </p>
      <FormField label="Reason for leaving early" required counter={`${note.length}/500`}>
        <Textarea
          name="note"
          maxLength={500}
          rows={3}
          placeholder="Briefly explain why you are leaving before the end of the shift..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      <Button type="submit" size="lg" className="self-start" {...busy} disabled={busy.disabled || note.trim() === ''}>
        <LogOutIcon aria-hidden="true" />
        Check out early
      </Button>
    </form>
  );
}

/** Ghi chú mốc đã ghi (In muộn hoặc Out sớm). */
function PunchNoteLine({ note }: { note: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium">Note:</span> <span className="text-foreground">{note}</span>
    </p>
  );
}

/** Thẻ Check-out. `inPanel` như ở `CheckInCard`. */
export function CheckOutCard({ view: v, act, inPanel = false }: { view: CheckOutViewDto; act: Act; inPanel?: boolean }) {
  const title = punchTitle('checkOut', v.shift);
  const base = { verb: 'punch', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, card: 'CHECK_OUT' };
  const s = v.state;

  const badge =
    s.kind === 'open' || s.kind === 'early' ? (
      <Badge variant="primary">
        <span className="size-1.5 rounded-full bg-primary-ink" aria-hidden="true" />
        Open
      </Badge>
    ) : s.kind === 'done' ? (
      <Badge variant="info">
        <CheckCircle2Icon aria-hidden="true" />
        Recorded
      </Badge>
    ) : (
      <Badge variant="destructive">
        <AlertTriangleIcon aria-hidden="true" />
        Expired
      </Badge>
    );

  const outRow = (outAt: string, className?: string) => (
    <Mark size="small" label="Checked out at" iso={outAt} className={className} />
  );

  const logwork = v.logworkEditor !== null ? <LogworkEditorBlock v={v} editor={v.logworkEditor} act={act} /> : null;

  const checkOut = (
    <>
      {logwork}
      <Button size="punch" onClick={() => act.run('confirm', { ...base, choice: 'confirm' })} {...busyProps(act, 'confirm')}>
        <LogOutIcon aria-hidden="true" />
        Confirm check-out
      </Button>
    </>
  );

  const early = s.kind === 'early' && (
    <>
      {logwork}
      <EarlyOutForm base={base} endsAt={s.endsAt} act={act} />
    </>
  );

  if (inPanel) {
    return (
      <div className={cn('flex flex-col gap-3 px-3.5', s.kind === 'open' || s.kind === 'early' ? 'py-3.5' : 'py-2.5')}>
        {s.kind === 'open' && <PunchHead title={title} tone="open" />}
        {s.kind === 'open' && checkOut}
        {s.kind === 'early' && (
          <>
            <PunchHead title={title} tone="upcoming">
              <p className="text-[13px] text-muted-foreground">
                <span className="font-medium">Shift ends at</span>{' '}
                <time dateTime={s.endsAt} className="text-base font-bold text-foreground">
                  {formatTime(s.endsAt)}
                </time>
              </p>
            </PunchHead>
            {early}
          </>
        )}
        {s.kind === 'done' && (
          <>
            <PunchHead title={title} tone="recorded">
              {outRow(s.outAt, 'text-[13px] [&_time]:text-info')}
            </PunchHead>
            {s.note !== null && <PunchNoteLine note={s.note} />}
            {logwork}
          </>
        )}
        {s.kind === 'expired' && (
          <>
            <ExpiredHead title={title} />
            {s.outAt !== null && outRow(s.outAt)}
          </>
        )}
      </div>
    );
  }

  const cardTone =
    s.kind === 'open' || s.kind === 'early'
      ? 'border-primary-edge'
      : s.kind === 'done'
        ? 'border-info-border'
        : 'border-destructive-border';

  return (
    <Card className={cn('gap-4 py-5', cardTone)}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShiftIcon shift={v.shift} active={s.kind === 'open' || s.kind === 'early'} />
          <div className="min-w-0">
            <CardTitle className="text-[15px]">
              <h2 className="whitespace-nowrap">{title}</h2>
            </CardTitle>
            <CardDescription className="text-xs whitespace-nowrap">{dateLine(v.workDate)}</CardDescription>
          </div>
        </div>
        {badge}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3.5 px-5">
        {s.kind === 'expired' && (
          <div className="flex flex-col gap-2.5">
            <Alert variant="destructive">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertDescription>
                <p className="font-medium">{EXPIRED_TEXT}</p>
              </AlertDescription>
            </Alert>
            {s.outAt !== null && <Mark size="small" label="Checked out at" iso={s.outAt} />}
          </div>
        )}

        {s.kind === 'open' && checkOut}

        {early}

        {s.kind === 'done' && (
          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-info-border bg-info-soft px-3.5 py-2.5">
              <Mark label="Checked out at" iso={s.outAt} className="[&_time]:text-info-soft-foreground" />
            </div>
            {s.note !== null && <PunchNoteLine note={s.note} />}
            {logwork}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
