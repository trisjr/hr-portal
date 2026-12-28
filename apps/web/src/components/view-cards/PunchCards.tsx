import type { ActionRequestDto, CheckInViewDto, CheckOutViewDto, LatePromptDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import StopwatchPauseIcon from '~icons/solar/stopwatch-pause-linear';
import StopwatchPlayIcon from '~icons/solar/stopwatch-play-linear';
import SunriseIcon from '~icons/solar/sunrise-linear';
import SunsetIcon from '~icons/solar/sunset-linear';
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
import { LogworkEditorBlock, type LineFields } from './LogworkEditor';
import { busyProps, dateLine, Mark, shiftLabel, type Act, type PunchTone } from './shared';

/** Phần chung của thao tác bấm mốc trên một thẻ; nút nào gửi thì thêm `choice` (và `note`). */
type PunchBase = Omit<Extract<ActionRequestDto, { verb: 'punch' }>, 'choice' | 'note'>;

/** Tiêu đề thẻ chấm công, dùng cho cả thẻ đầy đủ và mốc trong panel ca của trang Hôm nay. */
export const punchTitle = (kind: 'checkIn' | 'checkOut', shift: 'MORNING' | 'AFTERNOON') =>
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

/** Khung chưa mở trong panel ca: chỉ tiêu đề và giờ mở, tuyệt đối không có nút (spec mục 6.2). */
function NotOpenHead({ title, opensAt }: { title: string; opensAt: string }) {
  return (
    <PunchHead title={title} tone="upcoming">
      <NotOpenLine opensAt={opensAt} />
    </PunchHead>
  );
}

function NotOpenLine({ opensAt }: { opensAt: string }) {
  return (
    <p className="text-[13px] text-muted-foreground">
      <span className="font-medium">Opens at</span>{' '}
      <time dateTime={opensAt} className="text-base font-bold text-foreground">
        {formatTime(opensAt)}
      </time>
    </p>
  );
}

const notOpenBadge = (
  <Badge variant="secondary">
    <span className="size-1.5 rounded-full border border-current" aria-hidden="true" />
    Not open
  </Badge>
);

/** Dòng hết hạn trong panel ca. Việc cần làm tiếp ghi một lần ở cuối panel (`ShiftPanel`), không lặp theo mốc. */
function ExpiredHead({ title }: { title: string }) {
  return (
    <PunchHead title={title} tone="expired">
      <p className="text-[13px] font-medium text-destructive">Not recorded</p>
    </PunchHead>
  );
}

function ShiftIcon({ shift, active }: { shift: 'MORNING' | 'AFTERNOON'; active?: boolean }) {
  const Icon = shift === 'MORNING' ? SunriseIcon : SunsetIcon;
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

/** Toast khi form lý do muộn đang có chữ chưa gửi mà biến mất vì khung In đã đóng (tải lại ngầm theo giờ). */
export const REASON_NOT_SENT = 'Check-in window closed. Your reason was not sent.';

/**
 * Form một ô chữ (tối đa 500 ký tự) và nút gửi, dùng cho lý do muộn và ghi chú mốc. `required`: nút khóa tới khi ô có chữ
 * (khoảng trắng không tính) và chỉ thành nút amber khi bấm được. `onSubmit` nhận chữ đúng như đã gõ.
 */
function TextNoteForm(p: {
  act: Act;
  busyKey: string;
  name: string;
  label: string;
  placeholder: string;
  required?: boolean;
  autoFocus?: boolean;
  intro?: ReactNode;
  onChange?: (text: string) => void;
  onSubmit: (text: string) => void;
  children: ReactNode;
}) {
  const [text, setText] = useState('');
  const busy = busyProps(p.act, p.busyKey);
  const missing = p.required === true && text.trim() === '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    p.onSubmit(text);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3.5">
      {p.intro}
      <FormField label={p.label} required={p.required} counter={`${text.length}/500`}>
        <Textarea
          name={p.name}
          autoFocus={p.autoFocus}
          maxLength={500}
          rows={3}
          placeholder={p.placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            p.onChange?.(e.target.value);
          }}
        />
      </FormField>
      <Button
        type="submit"
        size="lg"
        variant={missing ? 'outline' : 'default'}
        className="self-start"
        {...busy}
        disabled={busy.disabled || missing}
      >
        {p.children}
      </Button>
    </form>
  );
}

/** `onDraft` nhận chữ đang gõ; gửi đi thì nhận chuỗi rỗng (form biến mất vì chính lượt gửi này, không báo). */
function LateReasonForm({ v, act, onDraft }: { v: CheckInViewDto; act: Act; onDraft: (text: string) => void }) {
  return (
    <TextNoteForm
      act={act}
      busyKey="reason"
      name="reason"
      label="Reason for being late"
      placeholder="Briefly explain why you are late for Admin grace review..."
      onChange={onDraft}
      onSubmit={(reason) => {
        onDraft('');
        act.run('reason', { verb: 'lateReason', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, reason });
      }}
    >
      Submit reason
    </TextNoteForm>
  );
}

/**
 * Ghi chú mốc tùy chọn của In muộn không được ân hạn (ADR 0009): chỉ để Admin đọc, không tạo đơn, bỏ trống vẫn được.
 * Gửi qua trường `reason` của `lateReason`: In không được ân hạn thì server lưu nó thành ghi chú mốc của In.
 */
function LateNoteForm({ v, act }: { v: CheckInViewDto; act: Act }) {
  return (
    <TextNoteForm
      act={act}
      busyKey="note"
      name="note"
      label="Note for Admin (optional)"
      placeholder="Briefly explain why you are late. Admin reads this note; it does not request grace..."
      onSubmit={(note) =>
        act.run('note', { verb: 'lateReason', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, reason: note })
      }
    >
      Save note
    </TextNoteForm>
  );
}

/**
 * Thẻ Check-in. `inPanel`: dựng như một mốc trong panel ca của trang Hôm nay (không khung riêng; mốc đã ghi gọn
 * một dòng, chỉ mở rộng khi còn thao tác hoặc thông báo).
 */
export function CheckInCard({ view: v, act, inPanel = false }: { view: CheckInViewDto; act: Act; inPanel?: boolean }) {
  const title = punchTitle('checkIn', v.shift);
  const base: PunchBase = { verb: 'punch', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, card: 'CHECK_IN' };
  const s = v.state;

  // Form lý do đang có chữ chưa gửi mà biến mất: báo bằng toast. `reasonSkipped` không được lưu, nên thẻ tải lại mang
  // `reasonSkipped` chỉ có nghĩa khung In đã đóng, lý do chưa gửi; còn lại là lý do đã gửi ở thiết bị khác.
  const asking = s.kind === 'done' && s.late.kind === 'askReason';
  const windowClosed = s.kind === 'done' && s.late.kind === 'reasonSkipped';
  const draft = useRef('');
  useEffect(() => {
    if (!asking && draft.current.trim() !== '') toast.info(windowClosed ? REASON_NOT_SENT : UPDATED_ELSEWHERE);
    if (!asking) draft.current = '';
  }, [asking, windowClosed]);

  const badge =
    s.kind === 'notOpen' ? (
      notOpenBadge
    ) : s.kind === 'open' ? (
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
    <Button size="punch" onClick={() => act.run('confirm', { ...base, choice: 'confirm' })} {...busyProps(act, 'confirm')}>
      <StopwatchPlayIcon aria-hidden="true" />
      Check in
    </Button>
  );

  const doneDetails = s.kind === 'done' && (
    <>
      <LateBlock late={s.late} />
      {s.late.kind === 'askReason' && <LateReasonForm v={v} act={act} onDraft={(text) => (draft.current = text)} />}
      {s.acceptsNote && <LateNoteForm v={v} act={act} />}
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
        {s.kind === 'notOpen' && <NotOpenHead title={title} opensAt={s.opensAt} />}
        {s.kind === 'open' && (
          <>
            <PunchHead title={title} tone="open" />
            {checkIn}
          </>
        )}
        {s.kind === 'done' && (
          <>
            <PunchHead title={title} tone="recorded">
              <Mark size="small" label="In at" iso={s.inAt} className="text-[13px] [&_time]:text-info" />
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
    s.kind === 'notOpen'
      ? 'border-border'
      : s.kind === 'open'
        ? 'border-primary-edge'
        : s.kind === 'done'
          ? 'border-info-border'
          : 'border-destructive-border';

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

        {s.kind === 'notOpen' && <NotOpenLine opensAt={s.opensAt} />}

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
 * Out trước giờ hết ca (ADR 0009): thẻ ở trạng thái này suốt từ lúc Check-in tới hết ca, nên form chỉ mở khi bấm nút.
 * Ghi chú mốc bắt buộc, nút gửi khóa tới khi ô có chữ (khoảng trắng không tính). Ghi chú gửi kèm thao tác Check-out,
 * đã bỏ khoảng trắng hai đầu.
 */
function EarlyOutForm({ base, endsAt, act }: { base: PunchBase; endsAt: string; act: Act }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="outline" size="lg" className="self-start" disabled={act.busy !== null} onClick={() => setOpen(true)}>
        <StopwatchPauseIcon aria-hidden="true" />
        Check out early
      </Button>
    );
  }
  return (
    <TextNoteForm
      act={act}
      busyKey="early"
      name="note"
      label="Reason for leaving early"
      placeholder="Briefly explain why you are leaving before the end of the shift..."
      required
      autoFocus
      intro={
        <p className="text-sm text-muted-foreground">
          The shift ends at {formatTime(endsAt)}. Checking out now counts as leaving early, and Admin will read your note.
        </p>
      }
      onSubmit={(note) => act.run('early', { ...base, choice: 'confirm', note: note.trim() })}
    >
      <StopwatchPauseIcon aria-hidden="true" />
      Check out early
    </TextNoteForm>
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

/**
 * Thẻ Check-out. `inPanel` như ở `CheckInCard`. Nút bấm mốc đứng trước khối logwork để không bị form dài đẩy khỏi màn hình
 * đầu. `feedback` là lời báo của lượt bấm mốc, đặt ngay dưới nút thay vì dưới form logwork.
 */
export function CheckOutCard({
  view: v,
  act,
  inPanel = false,
  feedback,
}: {
  view: CheckOutViewDto;
  act: Act;
  inPanel?: boolean;
  feedback?: ReactNode;
}) {
  const title = punchTitle('checkOut', v.shift);
  const base: PunchBase = { verb: 'punch', personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, card: 'CHECK_OUT' };
  const s = v.state;
  // Thẻ còn thao tác được: khung Check-out đang mở, hoặc trước giờ hết ca mà ca đã có In (Out sớm).
  const actionable = s.kind === 'open' || s.kind === 'early';
  // Dòng logwork còn gõ dở ở form thêm dòng: gửi kèm lượt Check-out, server lưu dòng trước rồi mới ghi Out.
  const [pending, setPending] = useState<LineFields | null>(null);
  const punchBase = { ...base, ...pending };

  const badge =
    s.kind === 'notOpen' ? (
      notOpenBadge
    ) : s.kind === 'open' ? (
      <Badge variant="primary">
        <span className="size-1.5 rounded-full bg-primary-ink" aria-hidden="true" />
        Open
      </Badge>
    ) : s.kind === 'early' ? (
      <Badge variant="warning">
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
        Early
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

  // Một chỗ dựng chung cho mọi trạng thái, nên dòng đang gõ không mất khi thẻ đổi từ Out sớm sang mở khung.
  const logwork = v.logworkEditor !== null && (actionable || s.kind === 'done') && (
    <LogworkEditorBlock v={v} editor={v.logworkEditor} act={act} onDraftChange={setPending} />
  );

  const checkOut = (
    <Button size="punch" onClick={() => act.run('confirm', { ...punchBase, choice: 'confirm' })} {...busyProps(act, 'confirm')}>
      <StopwatchPauseIcon aria-hidden="true" />
      Check out
    </Button>
  );

  const early = s.kind === 'early' && <EarlyOutForm base={punchBase} endsAt={s.endsAt} act={act} />;

  if (inPanel) {
    return (
      <div className={cn('flex flex-col gap-3 px-3.5', actionable ? 'py-3.5' : 'py-2.5')}>
        {s.kind === 'notOpen' && <NotOpenHead title={title} opensAt={s.opensAt} />}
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
              <Mark size="small" label="Out at" iso={s.outAt} className="text-[13px] [&_time]:text-info" />
            </PunchHead>
            {s.note !== null && <PunchNoteLine note={s.note} />}
          </>
        )}
        {s.kind === 'expired' && (
          <>
            <ExpiredHead title={title} />
            {s.outAt !== null && <Mark size="small" label="Checked out at" iso={s.outAt} />}
          </>
        )}
        {feedback}
        {logwork}
      </div>
    );
  }

  const cardTone = actionable
    ? 'border-primary-edge'
    : s.kind === 'notOpen'
      ? 'border-border'
      : s.kind === 'done'
        ? 'border-info-border'
        : 'border-destructive-border';

  return (
    <Card className={cn('gap-4 py-5', cardTone)}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShiftIcon shift={v.shift} active={actionable} />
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

        {s.kind === 'notOpen' && <NotOpenLine opensAt={s.opensAt} />}

        {s.kind === 'open' && checkOut}

        {early}

        {s.kind === 'done' && (
          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-info-border bg-info-soft px-3.5 py-2.5">
              <Mark label="Checked out at" iso={s.outAt} className="[&_time]:text-info-soft-foreground" />
            </div>
            {s.note !== null && <PunchNoteLine note={s.note} />}
          </div>
        )}
        {feedback}
        {logwork}
      </CardContent>
    </Card>
  );
}
