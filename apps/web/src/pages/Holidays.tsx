import type {
  HolidayAddDto,
  HolidayDeleteDto,
  HolidayDto,
  HolidayRenameDto,
  SwapWorkdayAddDto,
  SwapWorkdayDeleteDto,
  SwapWorkdayDto,
  SwapWorkdayRenameDto,
} from '@hr-portal/contract';
import {
  BriefcaseBusinessIcon,
  CalendarDaysIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { FormField } from '@/components/FormField';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatLongDate, todayVn } from '@/lib/format';
import { hasAdminRights } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { EMPLOYEES_FORBIDDEN } from './Employees';
import { Forbidden } from './Forbidden';
import { STACK_ICON_ACTION } from './Units';

/** Lý do một ngày chỉ xem: trước ngày 1 tháng trước, hệ thống không tính lại công nữa. */
const LOCKED_REASON = 'Before the previous month. Attendance for these days is no longer recomputed.';

/** Một dòng của bảng: các Ngày lễ liền nhau cùng tên. Chỉ để hiển thị, server lưu từng ngày. */
interface HolidayRun {
  name: string;
  days: HolidayDto[];
}

/** Ngày kế tiếp của `YYYY-MM-DD`. */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Gộp các ngày liền nhau cùng tên (danh sách đã theo ngày); cùng tên mà cách ngày thì thành dòng riêng. */
function runsOf(list: HolidayDto[]): HolidayRun[] {
  const runs: HolidayRun[] = [];
  for (const day of list) {
    const last = runs.at(-1);
    const prev = last?.days.at(-1);
    if (last !== undefined && prev !== undefined && last.name === day.name && nextDay(prev.date) === day.date) last.days.push(day);
    else runs.push({ name: day.name, days: [day] });
  }
  return runs;
}

const daysLabel = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Khoảng ngày của dòng; dòng nhiều ngày có nút mở ra liệt kê từng ngày. */
function RunDates({
  run,
  open,
  onToggle,
  onDeleteDay,
}: {
  run: HolidayRun;
  open: boolean;
  onToggle: () => void;
  onDeleteDay: (day: HolidayDto) => void;
}) {
  const first = run.days[0]!;
  const last = run.days.at(-1)!;
  if (run.days.length === 1) return formatDate(first.date);
  const listId = `holiday-${first.date}-days`;
  return (
    <div className="flex flex-col gap-1.5 @max-[36rem]:items-end">
      <span className="flex items-center gap-1">
        {`${formatDate(first.date)} – ${formatDate(last.date)}`}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`${open ? 'Hide' : 'Show'} days of ${run.name}`}
          aria-expanded={open}
          aria-controls={listId}
          onClick={onToggle}
        >
          <ChevronDownIcon aria-hidden="true" className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </span>
      {open && (
        <ul id={listId} className="flex flex-col gap-0.5 text-muted-foreground">
          {run.days.map((d) => (
            <li key={d.date} className="flex items-center gap-1.5">
              {formatLongDate(d.date)}
              {d.editable ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="@max-[36rem]:size-11"
                  aria-label={`Delete ${formatLongDate(d.date)}`}
                  onClick={() => onDeleteDay(d)}
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              ) : (
                <LockIcon aria-label="Read-only" className="size-3.5" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Dòng có ngày ngoài khung sửa được: ghi rõ chỉ xem và lý do; mọi ngày còn sửa được thì ghi "Editable". */
function RunStatus({ run }: { run: HolidayRun }) {
  const locked = run.days.filter((d) => !d.editable).length;
  if (locked === 0) return <span className="text-muted-foreground">Editable</span>;
  return (
    <div className="flex flex-col gap-1 @max-[36rem]:items-end">
      <Badge variant="secondary" className="w-fit">
        <LockIcon aria-hidden="true" />
        {locked === run.days.length ? 'Read-only' : 'Partly read-only'}
      </Badge>
      <p className="text-xs whitespace-normal text-muted-foreground @max-[36rem]:text-right">{LOCKED_REASON}</p>
    </div>
  );
}

/**
 * Ngày lễ của một năm. Đổi năm thì dựng lại (`key`) để không hiện dòng của năm cũ trong lúc tải. `reload` đổi thì tải
 * lại ngầm (vừa thêm Ngày lễ).
 */
function HolidayYear({ year, reload }: { year: number; reload: number }) {
  const { state, retry, refresh } = useApi<HolidayDto[]>(`/api/holidays?year=${year}`);
  const mountedReload = useRef(reload);
  useEffect(() => {
    if (reload !== mountedReload.current) refresh();
  }, [reload, refresh]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<HolidayRun | null>(null);
  const [deleting, setDeleting] = useState<HolidayRun | null>(null);
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  if (state.status === 'loading') return <LoadingState variant="table" />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  if (state.data.length === 0) {
    return (
      <EmptyState title={`No holidays in ${year}`} icon={<CalendarDaysIcon className="size-5" aria-hidden="true" />}>
        Holidays added for this year show here.
      </EmptyState>
    );
  }
  return (
    <>
      <DataTable
        caption="Holiday list"
        columns={['Name', 'Dates', 'Days', 'Status', '']}
        rowHeader
        stack
        rows={runsOf(state.data).map((run) => {
          const key = run.days[0]!.date;
          return [
            <span className="font-sans text-sm font-medium tracking-normal whitespace-normal normal-case">{run.name}</span>,
            <RunDates
              run={run}
              open={open.has(key)}
              onToggle={() => toggle(key)}
              onDeleteDay={(d) => setDeleting({ name: run.name, days: [d] })}
            />,
            daysLabel(run.days.length),
            <RunStatus run={run} />,
            // Dòng có ngày chỉ xem thì không đổi tên, xóa cả dòng được (API từ chối); ngày còn sửa được xóa lẻ khi mở dòng.
            run.days.every((d) => d.editable) ? (
              <RunActions run={run} onRename={() => setRenaming(run)} onDelete={() => setDeleting(run)} />
            ) : null,
          ];
        })}
      />
      <RenameHolidayDialog run={renaming} onClose={() => setRenaming(null)} onSaved={refresh} />
      <DeleteHolidayDialog run={deleting} onClose={() => setDeleting(null)} onDone={refresh} />
    </>
  );
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Tháng `YYYY-MM` kế tiếp. */
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** Các tháng trước tháng hiện tại mà khoảng [`from`, `to`] chạm tới, dạng `MM/YYYY`: bảng công các tháng này đã chốt. */
function closedMonths(from: string, to: string, today: string): string[] {
  const current = today.slice(0, 7);
  const out: string[] = [];
  for (let m = from.slice(0, 7); m < current && m <= to.slice(0, 7); m = nextMonth(m)) out.push(`${m.slice(5)}/${m.slice(0, 4)}`);
  return out;
}

/**
 * Dialog thêm Ngày lễ theo khoảng ngày (#116). Lỗi 400 của server hiện dưới ô tên hoặc ô ngày kết thúc (`field`).
 * Khoảng có hôm nay hoặc ngày đã qua thì hỏi lại trước khi gửi; toàn ngày tương lai thì gửi luôn.
 */
function AddHolidayDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (from: string) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<{ field: 'name' | 'dates'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const nameRef = useRef<HTMLInputElement>(null);
  // Hộp xác nhận đóng vì bấm lưu: không trả focus về nút lưu, để lỗi của server (nếu có) giữ focus ở ô bị lỗi.
  const confirmedRef = useRef(false);
  const endId = useId();
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFrom('');
      setTo('');
      setName('');
      setError(null);
      setConfirming(false);
    }
  }
  const dirty = from !== '' || to !== '' || name !== '';
  const closed = from !== '' && to !== '' ? closedMonths(from, to, todayVn()) : [];

  const save = () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    api
      .post<HolidayDto[]>('/api/holidays', { from, to, name } satisfies HolidayAddDto)
      .then(
        () => {
          toast.success(`Added ${name.trim()}.`);
          onSaved(from);
          onClose();
        },
        (err: unknown) => {
          const field = err instanceof ApiHttpError && err.field === 'name' ? 'name' : 'dates';
          setError({ field, message: messageOf(err) });
          // Lỗi ô ngày (trùng, khóa, quá dài) hiện dưới ô ngày kết thúc; focus vào ô bị lỗi (DESIGN.md "Form field").
          if (field === 'name') nameRef.current?.focus();
          else document.getElementById(endId)?.focus();
        },
      )
      .finally(() => setBusy(false));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (from !== '' && from <= todayVn()) setConfirming(true);
    else save();
  };

  const changed = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent
          className="sm:max-w-md"
          onInteractOutside={(e) => {
            if (dirty) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (dirty) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Add holiday</DialogTitle>
            <DialogDescription>Every day in the range becomes a holiday, Saturdays and Sundays included.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Start date" required>
                <DatePicker value={from} onChange={changed(setFrom)} placeholder="Select date" captionLayout="dropdown" />
              </FormField>
              <FormField label="End date" required error={error?.field === 'dates' ? error.message : null}>
                <DatePicker id={endId} value={to} onChange={changed(setTo)} placeholder="Select date" captionLayout="dropdown" />
              </FormField>
            </div>
            <FormField label="Name" required error={error?.field === 'name' ? error.message : null}>
              <Input ref={nameRef} value={name} placeholder="E.g. Lunar New Year" onChange={(e) => changed(setName)(e.target.value)} />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                <PlusIcon aria-hidden="true" />
                Add holiday
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            if (confirmedRef.current) e.preventDefault();
            confirmedRef.current = false;
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Add a holiday on today or past days?</AlertDialogTitle>
            <PastDaysNotice lead="Days up to today become L for every employee, even with punches." closed={closed} />
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmedRef.current = true;
                save();
              }}
            >
              Add holiday
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Thân hộp xác nhận khi thêm hoặc xóa Ngày lễ có hôm nay hay ngày đã qua: hệ quả, rồi nhắc xuất lại các tháng đã chốt. */
function PastDaysNotice({ lead, closed }: { lead: string; closed: string[] }) {
  return (
    <AlertDialogDescription asChild>
      <div className="flex flex-col gap-2">
        <p>{`${lead} Notifications already sent and Admin decisions already recorded are not withdrawn.`}</p>
        {closed.map((m) => (
          <p key={m}>{`The ${m} timesheet is already closed. After saving, export it again on the Export page.`}</p>
        ))}
      </div>
    </AlertDialogDescription>
  );
}

/** Đổi tên, xóa cả dòng: chỉ hiện khi mọi ngày của dòng còn sửa được. */
function RunActions({ run, onRename, onDelete }: { run: HolidayRun; onRename: () => void; onDelete: () => void }) {
  return (
    <div className="flex justify-end gap-1 @max-[36rem]:w-full @max-[36rem]:gap-2">
      <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Rename ${run.name}`} onClick={onRename}>
        <PencilIcon aria-hidden="true" />
        <span className="hidden @max-[36rem]:inline">Rename</span>
      </Button>
      <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Delete ${run.name}`} onClick={onDelete}>
        <Trash2Icon aria-hidden="true" />
        <span className="hidden @max-[36rem]:inline">Delete</span>
      </Button>
    </div>
  );
}

/**
 * Đổi tên mọi ngày của dòng (#117). Không tính lại công nên không hỏi lại dù ngày đã qua. Lỗi tên hiện dưới ô tên; lỗi
 * khác (ngày vừa bị xóa ở lượt khác, ngày vừa bị khóa) báo toast và tải lại danh sách.
 */
function RenameHolidayDialog({ run, onClose, onSaved }: { run: HolidayRun | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<HolidayRun | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  if (run !== null && run !== shown) {
    setShown(run);
    setName(run.name);
    setError(null);
  }
  const dirty = shown !== null && name !== shown.name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || run === null) return;
    setError(null);
    setBusy(true);
    api
      .put<HolidayDto[]>('/api/holidays', { dates: run.days.map((d) => d.date), name } satisfies HolidayRenameDto)
      .then(
        () => {
          toast.success(`Renamed to ${name.trim()}.`);
          onSaved();
          onClose();
        },
        (err: unknown) => {
          if (err instanceof ApiHttpError && err.field === 'name') {
            setError(messageOf(err));
            nameRef.current?.focus();
            return;
          }
          toast.error(messageOf(err));
          onSaved();
          onClose();
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={run !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Rename holiday</DialogTitle>
          <DialogDescription>
            {`${shown !== null && shown.days.length > 1 ? 'Every day in this range gets' : 'This day gets'} the new name. Attendance does not change.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField label="Name" required error={error}>
            <Input
              ref={nameRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Xóa các ngày của `run` (cả dòng, hoặc một ngày khi mở dòng) (#117). Có hôm nay hoặc ngày đã qua thì hộp xác nhận nói
 * rõ hệ quả như khi thêm; toàn ngày tương lai thì chỉ hỏi xóa thường. Xong thì tải lại danh sách, lỗi báo toast.
 */
function DeleteHolidayDialog({ run, onClose, onDone }: { run: HolidayRun | null; onClose: () => void; onDone: () => void }) {
  const [shown, setShown] = useState<HolidayRun | null>(null);
  if (run !== null && run !== shown) setShown(run);
  // Giữ nội dung trong lúc hộp đóng lại.
  const target = run ?? shown;
  const first = target?.days[0]?.date ?? '';
  const last = target?.days.at(-1)?.date ?? '';
  const label = target === null ? '' : target.days.length === 1 ? `${target.name} on ${formatDate(first)}` : target.name;
  const past = first !== '' && first <= todayVn();

  const remove = () => {
    if (target === null) return;
    api
      .delete<HolidayDeleteDto>('/api/holidays', { dates: target.days.map((d) => d.date) } satisfies HolidayDeleteDto)
      .then(
        () => toast.success(`Deleted ${label}.`),
        (err: unknown) => toast.error(messageOf(err)),
      )
      .finally(onDone);
  };

  return (
    <AlertDialog open={run !== null} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{past ? 'Delete a holiday on today or past days?' : `Delete ${label}?`}</AlertDialogTitle>
          {past ? (
            <PastDaysNotice
              lead={`Deleting ${label}: days up to today go back to normal attendance, computed from punches and leaves.`}
              closed={closedMonths(first, last, todayVn())}
            />
          ) : (
            <AlertDialogDescription>
              {target !== null && target.days.length > 1 ? 'Every day in this range becomes a normal day again.' : 'This day becomes a normal day again.'}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              remove();
              onClose();
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Ngày làm thay đang đổi tên hoặc xóa. */
type SwapTarget = SwapWorkdayDto | null;

/**
 * Mục Ngày làm thay của năm `year` (ADR 0015): Thứ 7 hoặc CN cả công ty đi làm như ngày thường. Mỗi dòng một ngày;
 * ngày trước khung sửa được thì chỉ xem. Thêm, đổi tên, xóa gọi `/api/swap-workdays`, lỗi của API hiện như mục Ngày lễ.
 */
function SwapWorkdaySection({ year }: { year: number }) {
  const { state, retry, refresh } = useApi<SwapWorkdayDto[]>(`/api/swap-workdays?year=${year}`);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<SwapTarget>(null);
  const [deleting, setDeleting] = useState<SwapTarget>(null);
  const headingId = useId();

  let body;
  if (state.status === 'loading') body = <LoadingState variant="table" />;
  else if (state.status === 'error') body = <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  else if (state.data.length === 0) {
    body = (
      <EmptyState title={`No swap workdays in ${year}`} icon={<BriefcaseBusinessIcon className="size-5" aria-hidden="true" />}>
        Swap workdays added for this year show here.
      </EmptyState>
    );
  } else {
    body = (
      <DataTable
        caption="Swap workday list"
        columns={['Name', 'Date', 'Status', '']}
        rowHeader
        stack
        rows={state.data.map((s) => [
          <span className="font-sans text-sm font-medium tracking-normal whitespace-normal normal-case">{s.name}</span>,
          formatLongDate(s.date),
          s.editable ? (
            <span className="text-muted-foreground">Editable</span>
          ) : (
            <div className="flex flex-col gap-1 @max-[36rem]:items-end">
              <Badge variant="secondary" className="w-fit">
                <LockIcon aria-hidden="true" />
                Read-only
              </Badge>
              <p className="text-xs whitespace-normal text-muted-foreground @max-[36rem]:text-right">{LOCKED_REASON}</p>
            </div>
          ),
          s.editable ? (
            <RunActions
              run={{ name: s.name, days: [s] }}
              onRename={() => setRenaming(s)}
              onDelete={() => setDeleting(s)}
            />
          ) : null,
        ])}
      />
    );
  }

  return (
    <section aria-labelledby={headingId} className="mt-10 flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-lg font-semibold">
            Swap workdays
          </h2>
          <p className="text-sm text-muted-foreground">
            Saturdays or Sundays the whole company works like a normal weekday: two shifts, absences, logwork and leave as usual.
          </p>
        </div>
        <Button variant="outline" className="max-md:h-11" onClick={() => setAdding(true)}>
          <PlusIcon aria-hidden="true" />
          Add swap workday
        </Button>
      </div>
      {body}
      <AddSwapWorkdayDialog open={adding} onClose={() => setAdding(false)} onSaved={refresh} />
      <RenameSwapWorkdayDialog target={renaming} onClose={() => setRenaming(null)} onSaved={refresh} />
      <DeleteSwapWorkdayDialog target={deleting} onClose={() => setDeleting(null)} onDone={refresh} />
    </section>
  );
}

/** Dialog thêm một Ngày làm thay. Lỗi 400 của server hiện dưới ô ngày hoặc ô tên (`field`), focus vào ô đó. */
function AddSwapWorkdayDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<{ field: 'name' | 'dates'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const nameRef = useRef<HTMLInputElement>(null);
  const dateId = useId();
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDate('');
      setName('');
      setError(null);
    }
  }
  const dirty = date !== '' || name !== '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    api
      .post<SwapWorkdayDto>('/api/swap-workdays', { date, name } satisfies SwapWorkdayAddDto)
      .then(
        () => {
          toast.success(`Added ${name.trim()}.`);
          onSaved();
          onClose();
        },
        (err: unknown) => {
          const field = err instanceof ApiHttpError && err.field === 'name' ? 'name' : 'dates';
          setError({ field, message: messageOf(err) });
          if (field === 'name') nameRef.current?.focus();
          else document.getElementById(dateId)?.focus();
        },
      )
      .finally(() => setBusy(false));
  };

  const changed = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Add swap workday</DialogTitle>
          <DialogDescription>
            A Saturday or Sunday the whole company works. Attendance for the day is recomputed right away.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField label="Date" required error={error?.field === 'dates' ? error.message : null}>
            <DatePicker id={dateId} value={date} onChange={changed(setDate)} placeholder="Select date" captionLayout="dropdown" />
          </FormField>
          <FormField label="Name" required error={error?.field === 'name' ? error.message : null}>
            <Input ref={nameRef} value={name} placeholder="E.g. Make-up for 2/1" onChange={(e) => changed(setName)(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <PlusIcon aria-hidden="true" />
              Add swap workday
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Đổi tên một Ngày làm thay; không tính lại công. Lỗi tên hiện dưới ô tên; lỗi khác báo toast và tải lại danh sách. */
function RenameSwapWorkdayDialog({ target, onClose, onSaved }: { target: SwapTarget; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<SwapTarget>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  if (target !== null && target !== shown) {
    setShown(target);
    setName(target.name);
    setError(null);
  }
  const dirty = shown !== null && name !== shown.name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || target === null) return;
    setError(null);
    setBusy(true);
    api
      .put<SwapWorkdayDto>('/api/swap-workdays', { date: target.date, name } satisfies SwapWorkdayRenameDto)
      .then(
        () => {
          toast.success(`Renamed to ${name.trim()}.`);
          onSaved();
          onClose();
        },
        (err: unknown) => {
          if (err instanceof ApiHttpError && err.field === 'name') {
            setError(messageOf(err));
            nameRef.current?.focus();
            return;
          }
          toast.error(messageOf(err));
          onSaved();
          onClose();
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Rename swap workday</DialogTitle>
          <DialogDescription>This day gets the new name. Attendance does not change.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField label="Name" required error={error}>
            <Input
              ref={nameRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Xóa một Ngày làm thay: hỏi lại, xong thì tải lại danh sách; lỗi báo toast. */
function DeleteSwapWorkdayDialog({ target, onClose, onDone }: { target: SwapTarget; onClose: () => void; onDone: () => void }) {
  const [shown, setShown] = useState<SwapTarget>(null);
  if (target !== null && target !== shown) setShown(target);
  // Giữ nội dung trong lúc hộp đóng lại.
  const current = target ?? shown;
  const label = current === null ? '' : `${current.name} on ${formatDate(current.date)}`;

  const remove = () => {
    if (current === null) return;
    api
      .delete<SwapWorkdayDeleteDto>('/api/swap-workdays', { date: current.date } satisfies SwapWorkdayDeleteDto)
      .then(
        () => toast.success(`Deleted ${label}.`),
        (err: unknown) => toast.error(messageOf(err)),
      )
      .finally(onDone);
  };

  return (
    <AlertDialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete ${label}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            The day becomes a weekend again. Punches already recorded that day stay stored but no longer count.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              remove();
              onClose();
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function HolidaysContent() {
  const [year, setYear] = useState(() => Number(todayVn().slice(0, 4)));
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  // Thêm vào năm khác năm đang xem thì chuyển sang năm của ngày bắt đầu để thấy dòng mới.
  const saved = (from: string) => {
    const y = Number(from.slice(0, 4));
    if (y === year) setReload((n) => n + 1);
    else setYear(y);
  };
  return (
    <section>
      <PageHeader
        title="Holidays"
        description="Company-wide days off. Every shift on a holiday is marked L, including weekends inside the range."
        actions={
          <div className="flex items-center gap-1">
            <Button className="mr-2 max-md:h-11" onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" />
              Add holiday
            </Button>
            <Button variant="outline" size="icon" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <span className="min-w-14 text-center text-sm font-medium tabular-nums">{year}</span>
            <Button variant="outline" size="icon" aria-label="Next year" onClick={() => setYear((y) => y + 1)}>
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        }
      />
      <HolidayYear key={year} year={year} reload={reload} />
      <SwapWorkdaySection key={`swap-${year}`} year={year} />
      <AddHolidayDialog open={adding} onClose={() => setAdding(false)} onSaved={saved} />
    </section>
  );
}

export function HolidaysPage() {
  const me = useMe();
  if (!me.isOwner && !hasAdminRights(me.employee?.role)) return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <HolidaysContent />;
}
