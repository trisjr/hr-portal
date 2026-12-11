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
import BriefcaseBusinessIcon from '~icons/solar/case-linear';
import CalendarDaysIcon from '~icons/solar/calendar-date-linear';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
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
                <LockIcon role="img" aria-hidden={false} aria-label="Read-only" className="size-3.5" />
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
      <RenameDialog
        target={renaming}
        title="Rename holiday"
        description={(run) => `${run.days.length > 1 ? 'Every day in this range gets' : 'This day gets'} the new name. Attendance does not change.`}
        save={(run, name) => api.put<HolidayDto[]>('/api/holidays', { dates: run.days.map((d) => d.date), name } satisfies HolidayRenameDto)}
        onClose={() => setRenaming(null)}
        onSaved={refresh}
      />
      <DeleteDialog target={deleting} copyOf={holidayDeleteCopy} onClose={() => setDeleting(null)} onDone={refresh} />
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
 * Khung dùng chung của các dialog form trên trang: tiêu đề, mô tả, và không đóng khi bấm ra ngoài hay Esc lúc form đã
 * sửa (`dirty`), để không mất dữ liệu đang nhập.
 */
function FormDialog({
  open,
  onClose,
  dirty,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  dirty: boolean;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const guard = (e: Event) => {
    if (dirty) e.preventDefault();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md" onInteractOutside={guard} onEscapeKeyDown={guard}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hộp hỏi lại khi thêm Ngày lễ hoặc Ngày làm thay có hôm nay hay ngày đã qua. Bấm `action` thì gọi `onConfirm`; hộp đóng
 * vì bấm lưu thì không trả focus về nút lưu, để lỗi của server (nếu có) giữ focus ở ô bị lỗi.
 */
function PastDaysConfirm({
  open,
  onOpenChange,
  title,
  lead,
  closed,
  action,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  lead: string;
  closed: string[];
  action: string;
  onConfirm: () => void;
}) {
  const confirmedRef = useRef(false);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          if (confirmedRef.current) e.preventDefault();
          confirmedRef.current = false;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <PastDaysNotice lead={lead} closed={closed} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              confirmedRef.current = true;
              onConfirm();
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Lỗi 400 của server cho form thêm: `name` hiện dưới ô tên, còn lại dưới ô ngày. */
type AddError = { field: 'name' | 'dates'; message: string } | null;

/**
 * Gửi form thêm: lỗi của server đặt vào `setError` và focus ô bị lỗi (DESIGN.md "Form field"); ô ngày là phần tử có id
 * `dateId`.
 */
function useAddSubmit(dateId: string, nameRef: RefObject<HTMLInputElement | null>) {
  const [error, setError] = useState<AddError>(null);
  const [busy, setBusy] = useState(false);
  const run = (request: () => Promise<unknown>, onDone: () => void) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    request()
      .then(onDone, (err: unknown) => {
        const field = err instanceof ApiHttpError && err.field === 'name' ? 'name' : 'dates';
        setError({ field, message: messageOf(err) });
        if (field === 'name') nameRef.current?.focus();
        else document.getElementById(dateId)?.focus();
      })
      .finally(() => setBusy(false));
  };
  return { error, setError, busy, run };
}

/**
 * Dialog thêm Ngày lễ theo khoảng ngày (#116). Lỗi 400 của server hiện dưới ô tên hoặc ô ngày kết thúc (`field`).
 * Khoảng có hôm nay hoặc ngày đã qua thì hỏi lại trước khi gửi; toàn ngày tương lai thì gửi luôn.
 */
function AddHolidayDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (from: string) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const nameRef = useRef<HTMLInputElement>(null);
  const endId = useId();
  const { error, setError, busy, run } = useAddSubmit(endId, nameRef);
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

  const save = () =>
    run(
      () => api.post<HolidayDto[]>('/api/holidays', { from, to, name } satisfies HolidayAddDto),
      () => {
        toast.success(`Added ${name.trim()}.`);
        onSaved(from);
        onClose();
      },
    );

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
      <FormDialog
        open={open}
        onClose={onClose}
        dirty={dirty}
        title="Add holiday"
        description="Every day in the range becomes a holiday, Saturdays and Sundays included."
      >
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
      </FormDialog>
      <PastDaysConfirm
        open={confirming}
        onOpenChange={setConfirming}
        title="Add a holiday on today or past days?"
        lead="Days up to today become L for every employee, even with punches."
        closed={from !== '' && to !== '' ? closedMonths(from, to, todayVn()) : []}
        action="Add holiday"
        onConfirm={save}
      />
    </>
  );
}

/** Thân hộp xác nhận khi thêm hoặc xóa Ngày lễ, Ngày làm thay có hôm nay hay ngày đã qua: hệ quả, rồi nhắc xuất lại các tháng đã chốt. */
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
 * Đổi tên Ngày lễ (mọi ngày của dòng, #117) hoặc Ngày làm thay: `save` gửi tên mới. Không tính lại công nên không hỏi lại
 * dù ngày đã qua. Lỗi tên hiện dưới ô tên; lỗi khác (ngày vừa bị xóa ở lượt khác, ngày vừa bị khóa) báo toast và tải lại
 * danh sách.
 */
function RenameDialog<T extends { name: string }>({
  target,
  title,
  description,
  save,
  onClose,
  onSaved,
}: {
  target: T | null;
  title: string;
  description: (t: T) => string;
  save: (t: T, name: string) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<T | null>(null);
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
    save(target, name)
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
    <FormDialog
      open={target !== null}
      onClose={onClose}
      dirty={dirty}
      title={title}
      description={shown === null ? '' : description(shown)}
    >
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
    </FormDialog>
  );
}

/** Nội dung hộp xóa của một mục: `first`, `last` là ngày đầu, cuối; `past` dùng khi có hôm nay hoặc ngày đã qua. */
interface DeleteCopy {
  label: string;
  first: string;
  last: string;
  description: string;
  past: { title: string; lead: string };
  remove: () => Promise<unknown>;
}

/**
 * Xóa Ngày lễ (cả dòng, hoặc một ngày khi mở dòng, #117) hoặc Ngày làm thay. Có hôm nay hoặc ngày đã qua thì hộp xác
 * nhận nói rõ hệ quả và nhắc xuất lại tháng đã chốt như khi thêm; toàn ngày tương lai thì chỉ hỏi xóa thường. Xong thì
 * tải lại danh sách, lỗi báo toast.
 */
function DeleteDialog<T>({
  target,
  copyOf,
  onClose,
  onDone,
}: {
  target: T | null;
  copyOf: (t: T) => DeleteCopy;
  onClose: () => void;
  onDone: () => void;
}) {
  const [shown, setShown] = useState<T | null>(null);
  if (target !== null && target !== shown) setShown(target);
  // Giữ nội dung trong lúc hộp đóng lại.
  const current = target ?? shown;
  const copy = current === null ? null : copyOf(current);
  const past = copy !== null && copy.first <= todayVn();

  const remove = () => {
    if (copy === null) return;
    copy
      .remove()
      .then(
        () => toast.success(`Deleted ${copy.label}.`),
        (err: unknown) => toast.error(messageOf(err)),
      )
      .finally(onDone);
  };

  return (
    <AlertDialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{past ? copy.past.title : `Delete ${copy?.label ?? ''}?`}</AlertDialogTitle>
          {past ? (
            <PastDaysNotice lead={copy.past.lead} closed={closedMonths(copy.first, copy.last, todayVn())} />
          ) : (
            <AlertDialogDescription>{copy?.description}</AlertDialogDescription>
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

/** Hộp xóa của một dòng Ngày lễ. */
function holidayDeleteCopy(run: HolidayRun): DeleteCopy {
  const first = run.days[0]!.date;
  const label = run.days.length === 1 ? `${run.name} on ${formatDate(first)}` : run.name;
  return {
    label,
    first,
    last: run.days.at(-1)!.date,
    description: run.days.length > 1 ? 'Every day in this range becomes a normal day again.' : 'This day becomes a normal day again.',
    past: {
      title: 'Delete a holiday on today or past days?',
      lead: `Deleting ${label}: days up to today go back to normal attendance, computed from punches and leaves.`,
    },
    remove: () => api.delete<HolidayDeleteDto>('/api/holidays', { dates: run.days.map((d) => d.date) } satisfies HolidayDeleteDto),
  };
}

/** Hộp xóa của một Ngày làm thay. */
function swapDeleteCopy(s: SwapWorkdayDto): DeleteCopy {
  const label = `${s.name} on ${formatDate(s.date)}`;
  return {
    label,
    first: s.date,
    last: s.date,
    description: 'The day becomes a weekend again. Punches already recorded that day stay stored but no longer count.',
    past: {
      title: 'Delete a swap workday on today or a past day?',
      lead: `Deleting ${label}: the day becomes a weekend again. Punches already recorded that day stay stored but no longer count.`,
    },
    remove: () => api.delete<SwapWorkdayDeleteDto>('/api/swap-workdays', { date: s.date } satisfies SwapWorkdayDeleteDto),
  };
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
      <RenameDialog
        target={renaming}
        title="Rename swap workday"
        description={() => 'This day gets the new name. Attendance does not change.'}
        save={(s, name) => api.put<SwapWorkdayDto>('/api/swap-workdays', { date: s.date, name } satisfies SwapWorkdayRenameDto)}
        onClose={() => setRenaming(null)}
        onSaved={refresh}
      />
      <DeleteDialog target={deleting} copyOf={swapDeleteCopy} onClose={() => setDeleting(null)} onDone={refresh} />
    </section>
  );
}

/**
 * Dialog thêm một Ngày làm thay. Lỗi 400 của server hiện dưới ô ngày hoặc ô tên (`field`), focus vào ô đó. Hôm nay hoặc
 * ngày đã qua thì hỏi lại trước khi gửi như khi thêm Ngày lễ; ngày tương lai thì gửi luôn.
 */
function AddSwapWorkdayDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const nameRef = useRef<HTMLInputElement>(null);
  const dateId = useId();
  const { error, setError, busy, run } = useAddSubmit(dateId, nameRef);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDate('');
      setName('');
      setError(null);
      setConfirming(false);
    }
  }
  const dirty = date !== '' || name !== '';

  const save = () =>
    run(
      () => api.post<SwapWorkdayDto>('/api/swap-workdays', { date, name } satisfies SwapWorkdayAddDto),
      () => {
        toast.success(`Added ${name.trim()}.`);
        onSaved();
        onClose();
      },
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (date !== '' && date <= todayVn()) setConfirming(true);
    else save();
  };

  const changed = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
  };

  return (
    <>
      <FormDialog
        open={open}
        onClose={onClose}
        dirty={dirty}
        title="Add swap workday"
        description="A Saturday or Sunday the whole company works. Attendance for the day is recomputed right away."
      >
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
      </FormDialog>
      <PastDaysConfirm
        open={confirming}
        onOpenChange={setConfirming}
        title="Add a swap workday on today or a past day?"
        lead="The day becomes a working day for every employee: punches count, and shifts missing a punch become Ro."
        closed={date !== '' ? closedMonths(date, date, todayVn()) : []}
        action="Add swap workday"
        onConfirm={save}
      />
    </>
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
