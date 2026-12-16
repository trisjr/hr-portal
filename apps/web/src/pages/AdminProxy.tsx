import { ADMIN_ONLY } from '@hr-portal/contract';
import type {
  ActionResultDto,
  AdminEmployeeOptionDto,
  AttendanceDetailDto,
  AttendanceSlotDto,
  AttendanceTableDto,
  AttendanceTableRowDto,
  PunchSlotDto,
  ShiftName,
  ShiftStatusDto,
} from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import CheckIcon from '~icons/solar/check-linear';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import SearchIcon from '~icons/solar/magnifier-linear';
import TrashIcon from '~icons/solar/trash-bin-trash-linear';
import UserCheckIcon from '~icons/solar/user-check-linear';
import UserIcon from '~icons/solar/user-linear';
import UsersIcon from '~icons/solar/users-group-rounded-linear';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { FormField } from '@/components/FormField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { PeriodLink } from '@/components/ui/period-link';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Textarea } from '@/components/ui/textarea';
import { formatDate, formatTime, todayVn } from '@/lib/format';
import { SHIFT_LABELS, SHIFT_STATUS_BADGES, SLOT_LABELS } from '@/lib/labels';
import { useAction } from '@/lib/use-action';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

type Mode = 'one' | 'all';
type Slot = PunchSlotDto;
type Hours = AttendanceTableDto['shifts'];
type Row = AttendanceTableRowDto;
type InScopeDay = Extract<Row['days'][number], { outOfScope: false }>;
/** Kết quả lượt gửi gần nhất: ghi xong (câu server trả), hoặc lời từ chối hay lỗi của server. */
type Outcome = { kind: 'done'; slot: Slot; lines: string[] } | { kind: 'problem'; text: string };

/** Hai ca theo thứ tự trong ngày, mỗi ca một mốc In rồi một mốc Out. */
const SHIFTS: { name: ShiftName; hours: keyof Hours; slots: [Slot, Slot] }[] = [
  { name: 'MORNING', hours: 'morning', slots: ['inMorning', 'outMorning'] },
  { name: 'AFTERNOON', hours: 'afternoon', slots: ['inAfternoon', 'outAfternoon'] },
];

/** Ca nghỉ (P, Ô, KL, L): chấm hộ cho mọi người bỏ qua người nghỉ, nên họ không tính là thiếu mốc. */
const OFF_SHIFT: ReadonlySet<ShiftStatusDto> = new Set<ShiftStatusDto>([
  'P',
  'Ô',
  'KL',
  'L',
]);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LIST_FOLD = 10;
const LIST_SHOWN = 8;

const isSlot = (s: string | null): s is Slot => s !== null && s in SLOT_LABELS;
const isIn = (slot: Slot) => slot === 'inMorning' || slot === 'inAfternoon';
const shiftOf = (slot: Slot) => SHIFTS[slot === 'inMorning' || slot === 'outMorning' ? 0 : 1]!;
const dayOfWeek = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** `Mon 07/12`. */
const shortDay = (date: string) => `${WEEKDAYS[dayOfWeek(date)] ?? ''} ${formatDate(date).slice(0, 5)}`;
/** `Mon 07/12/2026`. */
const longDay = (date: string) => `${WEEKDAYS[dayOfWeek(date)] ?? ''} ${formatDate(date)}`;
const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const minutesOf = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
/** Giờ VN lúc này, `HH:MM`; hàm riêng để không gọi đồng hồ ngay trong thân component. */
const clockNow = () => formatTime(new Date().toISOString());

/** So khớp không phân biệt dấu và hoa thường, như ô tìm kiếm của Attendance detail. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/giu, 'd').toLowerCase();

/** `workDate` của query: ngày có trên lịch và không sau hôm nay, không thì hôm nay. */
function dateParam(value: string | null, today: string): string {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return today;
  return value > today ? today : value;
}

/** Giờ ca của một mốc: In lấy giờ bắt đầu ca, Out lấy giờ hết ca. */
const shiftTime = (slot: Slot, hours: Hours) => hours[shiftOf(slot).hours][isIn(slot) ? 'start' : 'end'];

/**
 * Giờ không hợp với mốc: In từ giờ hết ca trở đi, Out từ giờ bắt đầu ca trở về trước, hoặc rơi hẳn sang ca kia (Out sáng
 * sau giờ bắt đầu ca chiều, In chiều trước giờ hết ca sáng). Đến sớm, về muộn vẫn hợp.
 */
function outsideShift(slot: Slot, time: string, hours: Hours): boolean {
  const t = minutesOf(time);
  const m = { start: minutesOf(hours.morning.start), end: minutesOf(hours.morning.end) };
  const a = { start: minutesOf(hours.afternoon.start), end: minutesOf(hours.afternoon.end) };
  switch (slot) {
    case 'inMorning':
      return t >= m.end;
    case 'outMorning':
      return t <= m.start || t > a.start;
    case 'inAfternoon':
      return t < m.end || t >= a.end;
    case 'outAfternoon':
      return t <= a.start;
  }
}

/** Cảnh báo giờ dưới ô Time: giờ chưa tới (ngày hôm nay) hoặc lệch ca. Chỉ cảnh báo, server vẫn nhận. */
function timeWarning(slot: Slot, time: string, hours: Hours, workDate: string, today: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  const now = clockNow();
  if (workDate === today && minutesOf(time) > minutesOf(now)) {
    return `${time} is later than now (${now}). Check the time.`;
  }
  if (outsideShift(slot, time, hours)) {
    const shift = shiftOf(slot);
    const h = hours[shift.hours];
    return `${time} is outside the ${SHIFT_LABELS[shift.name].toLowerCase()} shift (${h.start}–${h.end}). Check the time, or pick another punch.`;
  }
  return null;
}

/**
 * Tên và Unit tách từ nhãn `TNM001 - Nguyễn Văn A (Ocean)` của `/api/admin/employees`, để tên đứng trước mã; nhãn
 * khác mẫu đó thì cả nhãn là tên.
 */
function nameParts(p: AdminEmployeeOptionDto): { name: string; unit: string | null } {
  const prefix = `${p.personnelId} - `;
  if (!p.label.startsWith(prefix)) return { name: p.label, unit: null };
  const rest = p.label.slice(prefix.length);
  const m = /^(.+) \(([^()]+)\)$/.exec(rest);
  return m === null ? { name: rest, unit: null } : { name: m[1]!, unit: m[2]! };
}

/** Ngày của một dòng bảng khi người xem được xem và ngày đó người đó còn làm; còn lại `null`. */
function dayOf(row: Row | undefined): InScopeDay | null {
  const day = row?.days[0];
  return day !== undefined && !day.outOfScope && day.employed ? day : null;
}

/** Nguồn của một mốc, như dòng chữ dưới giờ. */
function sourceText(s: AttendanceSlotDto | undefined): string {
  if (s === undefined || s.time === null) return 'Missing';
  if (s.source === 'proxy') return 'Proxy punch';
  if (s.source === 'self') return s.device !== null && s.device !== 'expired' ? `Self-punched on ${s.device.label}` : 'Self-punched';
  return 'Recorded before device tracking';
}

function PersonName({ person }: { person: AdminEmployeeOptionDto }) {
  const { name, unit } = nameParts(person);
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate font-medium text-foreground">{name}</span>{' '}
      <span className="shrink-0 font-mono text-xs text-muted-foreground">{person.personnelId}</span>
      {unit !== null && (
        <>
          {' '}
          <span className="truncate text-xs text-muted-foreground">{unit}</span>
        </>
      )}
    </span>
  );
}

/**
 * Ô chọn nhân viên: nút mở hộp tìm kiếm theo tên, mã hoặc Unit (không phân biệt dấu); mũi tên lên xuống chọn dòng, Enter
 * chọn, Esc đóng. Chưa tải xong danh sách thì khóa.
 */
function PersonPicker({
  people,
  value,
  onChange,
  className,
}: {
  people: AdminEmployeeOptionDto[] | null;
  value: string;
  onChange: (personnelId: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const selected = people?.find((p) => p.personnelId === value) ?? null;
  const q = fold(query.trim());
  const matches = (people ?? []).filter((p) => q === '' || fold(p.label).includes(q));
  const activeOption = matches[active];

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (p: AdminEmployeeOptionDto) => {
    onChange(p.personnelId);
    setOpen(false);
  };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => Math.min(Math.max(i + step, 0), Math.max(matches.length - 1, 0)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeOption !== undefined) pick(activeOption);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery('');
          setActive(Math.max(0, (people ?? []).findIndex((p) => p.personnelId === value)));
        }
      }}
    >
      <span id={`${id}-label`} className="sr-only">
        Employee
      </span>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-labelledby={`${id}-label ${id}-value`}
          disabled={people === null}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(
            'flex h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-base transition-[color,box-shadow] outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 md:h-9 md:text-sm',
            className,
          )}
        >
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span id={`${id}-value`} className="min-w-0 flex-1">
            {selected !== null ? <PersonName person={selected} /> : <span className="text-muted-foreground">Search by name or ID</span>}
          </span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[min(22rem,calc(100vw-2rem))] p-0 shadow-none">
        <div className="border-b p-1.5">
          <input
            type="text"
            role="combobox"
            aria-label="Search employees"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={activeOption !== undefined ? `${id}-option-${active}` : undefined}
            autoComplete="off"
            placeholder="Search by name or ID"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
            className="h-11 w-full rounded-sm bg-transparent px-2 text-base outline-none placeholder:text-muted-foreground md:h-9 md:text-sm"
          />
        </div>
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label="Employees" className="max-h-72 overflow-y-auto p-1 empty:hidden">
          {matches.map((p, i) => (
            <li
              key={p.personnelId}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={p.personnelId === value}
              data-active={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(i)}
              onClick={() => pick(p)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2.5 text-sm data-[active=true]:bg-accent md:min-h-9 dark:data-[active=true]:bg-border"
            >
              <PersonName person={p} />
              {p.personnelId === value && <CheckIcon className="ml-auto size-4 shrink-0 text-primary-ink" aria-hidden="true" />}
            </li>
          ))}
        </ul>
        {matches.length === 0 && (
          <p className="px-3.5 py-3 text-sm text-muted-foreground">No employee matches “{query.trim()}”.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Lưới hai cột như trang chi tiết đơn: panel mốc co giãn bên trái, panel ghi mốc 22rem bên phải (hẹp thì đứng sau). */
function Panels({ children, decision }: { children: ReactNode; decision: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid items-start gap-3 sm:gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:gap-8">
        <div className="flex min-w-0 flex-col gap-3 sm:gap-4">{children}</div>
        {decision}
      </div>
    </div>
  );
}

/** Panel ghi mốc: nhãn là việc sẽ làm, mô tả là người và ngày; viền Amber Edge khi đang mời bấm. */
function DecisionPanel({
  label,
  description,
  invites = false,
  children,
}: {
  label: string;
  description?: ReactNode;
  invites?: boolean;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('rounded-md border bg-card @4xl:sticky @4xl:top-20', invites && 'border-primary-edge')}>
      <div className="px-3.5 py-2">
        <h2 id={headingId} className="label-caps text-label">
          {label}
        </h2>
        {description !== undefined && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      <div className="flex flex-col gap-3 border-t px-3.5 py-3.5">{children}</div>
    </section>
  );
}

/** Panel mốc: nhãn kèm số đọc bên phải, một dòng mô tả, rồi thân panel. */
function PunchPanel({ label, readout, description, children }: { label: string; readout?: string; description?: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="@container rounded-md border bg-card">
      <div className="px-3.5 py-2">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={headingId} className="label-caps text-label">
            {label}
          </h2>
          {readout !== undefined && <p className="label-caps shrink-0 text-muted-foreground">{readout}</p>}
        </div>
        {description !== undefined && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Hai khối ca (cạnh nhau khi panel rộng từ 42rem) trong một nhóm radio: mỗi mốc là một dòng chọn. */
function SlotGroups({
  hours,
  value,
  onValue,
  badges,
  renderSlot,
}: {
  hours: Hours;
  value: Slot | null;
  onValue: (slot: Slot) => void;
  badges?: Partial<Record<ShiftName, ShiftStatusDto | null>>;
  renderSlot: (slot: Slot) => ReactNode;
}) {
  return (
    <RadioGroup
      value={value ?? ''}
      onValueChange={(v) => {
        if (isSlot(v)) onValue(v);
      }}
      aria-label="Punch"
      className="grid gap-0 divide-y border-t @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0"
    >
      {SHIFTS.map((shift) => {
        const status = badges?.[shift.name] ?? null;
        const h = hours[shift.hours];
        return (
          <div key={shift.name} role="group" aria-label={`${SHIFT_LABELS[shift.name]} shift`} className="min-w-0">
            <div className="flex min-h-10 items-center justify-between gap-3 border-b px-3.5 py-2">
              <p className="label-caps min-w-0 text-label">
                {SHIFT_LABELS[shift.name]} shift
                <span className="text-muted-foreground">
                  {' · '}
                  {h.start}–{h.end}
                </span>
              </p>
              {status !== null && <Badge variant={SHIFT_STATUS_BADGES[status].variant}>{SHIFT_STATUS_BADGES[status].text}</Badge>}
            </div>
            <div className="divide-y">{shift.slots.map((slot) => renderSlot(slot))}</div>
          </div>
        );
      })}
    </RadioGroup>
  );
}

/** Một mốc chọn được: cả dòng là vùng bấm của radio; đang chọn thì nền amber mềm, viền Amber Edge. */
function SlotRow({
  slot,
  selected,
  disabled = false,
  name,
  children,
}: {
  slot: Slot;
  selected: boolean;
  disabled?: boolean;
  /** Tên đọc cho trình đọc màn hình, đủ mốc, giờ và nguồn; phần hiện ra thì ẩn khỏi cây truy cập. */
  name: string;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex min-h-15 items-center gap-3 px-3.5 py-2.5 transition-colors duration-150 ease-out has-focus-visible:relative has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset',
        disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-accent',
        selected && 'bg-primary-soft ring-1 ring-primary-edge ring-inset hover:bg-primary-soft',
      )}
    >
      <RadioGroupItem value={slot} disabled={disabled} aria-label={name} />
      <span aria-hidden="true" className={cn('label-caps w-8 shrink-0 text-muted-foreground', disabled && 'opacity-60')}>
        {isIn(slot) ? 'In' : 'Out'}
      </span>
      <span aria-hidden="true" className="flex min-w-0 flex-col gap-0.5">
        {children}
      </span>
    </label>
  );
}

/**
 * Form ghi mốc: Time mặc định là giờ ca, Reason bắt buộc. Bấm gửi mà còn lỗi thì báo cạnh ô và focus ô lỗi đầu tiên;
 * hợp lệ thì gọi `onSubmit`.
 */
function PunchForm({
  hint,
  time,
  onTime,
  reason,
  onReason,
  warning,
  replaces,
  problem,
  busy,
  submitLabel,
  submitIcon,
  note,
  onSubmit,
  remove,
}: {
  hint: string;
  time: string;
  onTime: (value: string) => void;
  reason: string;
  onReason: (value: string) => void;
  warning: string | null;
  /** Alert trước nút khi lượt ghi xóa mất dữ liệu (ghi đè mốc tự bấm). */
  replaces?: ReactNode;
  problem: string | null;
  busy: boolean;
  submitLabel: string;
  submitIcon: ReactNode;
  note?: string;
  onSubmit: () => void;
  /** Xóa mốc: chỉ có khi slot đang chọn là mốc chấm hộ; dùng chung ô lý do, không cần giờ. */
  remove?: { label: string; onRemove: () => void };
}) {
  const [errors, setErrors] = useState<{ time?: string; reason?: string }>({});
  const timeRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = {
      time: time === '' ? 'Time is required.' : undefined,
      reason: reason.trim() === '' ? 'Reason is required.' : undefined,
    };
    setErrors(found);
    if (found.time !== undefined) timeRef.current?.focus();
    else if (found.reason !== undefined) reasonRef.current?.focus();
    else onSubmit();
  };

  const submitRemove = () => {
    if (busy || remove === undefined) return;
    const reasonError = reason.trim() === '' ? 'Reason is required.' : undefined;
    setErrors({ reason: reasonError });
    if (reasonError !== undefined) reasonRef.current?.focus();
    else remove.onRemove();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <FormField label="Time" required hint={hint} error={errors.time}>
        <Input
          ref={timeRef}
          type="time"
          name="time"
          value={time}
          onChange={(e) => {
            onTime(e.target.value);
            setErrors((prev) => ({ ...prev, time: undefined }));
          }}
          className="font-mono tabular-nums"
        />
      </FormField>
      {warning !== null && (
        <Alert variant="warning" role="status">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{warning}</p>
          </AlertDescription>
        </Alert>
      )}
      <FormField label="Reason" required counter={`${reason.length}/500`} error={errors.reason}>
        <Textarea
          ref={reasonRef}
          name="reason"
          maxLength={500}
          rows={2}
          placeholder="What happened, and who confirmed it?"
          value={reason}
          onChange={(e) => {
            onReason(e.target.value);
            setErrors((prev) => ({ ...prev, reason: undefined }));
          }}
        />
      </FormField>
      {replaces}
      {problem !== null && (
        <Alert variant="destructive">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{problem}</p>
          </AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" loading={busy} className="w-full">
        {submitIcon}
        {submitLabel}
      </Button>
      {note !== undefined && <p className="text-[13px] text-muted-foreground">{note}</p>}
      {remove !== undefined && (
        <>
          <Button type="button" variant="outline" size="lg" disabled={busy} className="w-full" onClick={submitRemove}>
            <TrashIcon aria-hidden="true" />
            {remove.label}
          </Button>
          <p className="text-[13px] text-muted-foreground">Wrong time? Replace it with the right time instead of removing it.</p>
        </>
      )}
    </form>
  );
}

/** Kết quả ghi xong: câu server trả, nhận focus vì nút gửi vừa biến mất. */
function DoneAlert({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <Alert ref={ref} tabIndex={-1} variant="success" role="status" className="outline-none">
      <CheckCircle2Icon aria-hidden="true" />
      <AlertDescription>
        {lines.map((line, i) => (
          <p key={i} className={cn(i === 0 && 'font-medium')}>
            {line}
          </p>
        ))}
      </AlertDescription>
    </Alert>
  );
}

const linkClass = 'font-medium text-primary-ink underline-offset-4 hover:underline';
const linesOf = (result: Extract<ActionResultDto, { kind: 'view' }>, fallback: string) =>
  result.view.kind === 'notice' && result.view.lines.length > 0 ? result.view.lines : [fallback];

/** One person khi chưa chọn ai. */
function NoPerson({ workDate }: { workDate: string }) {
  return (
    <Panels
      decision={
        <DecisionPanel label="New punch">
          <p className="text-sm text-muted-foreground">Pick an employee and a punch first.</p>
        </DecisionPanel>
      }
    >
      <PunchPanel label="Punches">
        <div className="flex flex-col gap-1.5 border-t px-3.5 py-3 text-sm">
          <p className="text-muted-foreground">Pick an employee to see their punches on {shortDay(workDate)}.</p>
          <Link to="/duyet" className={cn(linkClass, 'w-fit')}>
            Or start from an absent shift in Approvals
          </Link>
        </div>
      </PunchPanel>
    </Panels>
  );
}

interface Selection {
  workDate: string;
  today: string;
  slot: Slot | null;
  onSlot: (slot: Slot | null) => void;
  reason: string;
  onReason: (value: string) => void;
}

/** One person: 4 mốc của người đó (nguồn, thiết bị) cộng trạng thái ca từ bảng ngày. 404 là chưa có bản ghi. */
function OnePerson({
  personnelId,
  person,
  table,
  refreshTable,
  ...selection
}: Selection & { personnelId: string; person: AdminEmployeeOptionDto | null; table: AttendanceTableDto; refreshTable: () => void }) {
  const detail = useApi<AttendanceDetailDto>(`/api/attendance-detail/${selection.workDate}/${encodeURIComponent(personnelId)}`);
  const { state } = detail;
  if (state.status === 'loading') return <LoadingState variant="proxy" />;
  const noRecord = state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 404;
  if (state.status === 'error' && !noRecord) return <ErrorState onRetry={detail.retry}>{state.error.message}</ErrorState>;
  const row = table.rows.find((r) => r.personnelId === personnelId);
  const fullName =
    state.status === 'ready' ? state.data.person.fullName : (row?.fullName ?? (person !== null ? nameParts(person).name : personnelId));
  return (
    <OnePersonPanels
      {...selection}
      personnelId={personnelId}
      fullName={fullName}
      slots={state.status === 'ready' ? state.data.slots : []}
      day={dayOf(row)}
      hours={table.shifts}
      refresh={() => {
        detail.refresh();
        refreshTable();
      }}
    />
  );
}

function OnePersonPanels({
  workDate,
  today,
  slot,
  onSlot,
  reason,
  onReason,
  personnelId,
  fullName,
  slots,
  day,
  hours,
  refresh,
}: Selection & {
  personnelId: string;
  fullName: string;
  slots: AttendanceSlotDto[];
  day: InScopeDay | null;
  hours: Hours;
  refresh: () => void;
}) {
  const [edited, setEdited] = useState<{ slot: Slot; time: string } | null>(null);
  const action = useAction();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // Mốc vừa ghi ở trang này: chỉ client biết ai ghi và lúc nào, bản ghi không trả người chấm hộ.
  const [justRecorded, setJustRecorded] = useState<{ slot: Slot; time: string } | null>(null);

  const bySlot = (s: Slot) => slots.find((x) => x.slot === s);
  const recordedCount = SHIFTS.flatMap((s) => s.slots).filter((s) => bySlot(s)?.time != null).length;
  const time = slot === null ? '' : edited?.slot === slot ? edited.time : shiftTime(slot, hours);
  const current = slot === null ? undefined : bySlot(slot);
  const old = current?.time != null ? formatTime(current.time) : null;

  const pick = (s: Slot | null) => {
    setOutcome(null);
    setEdited(null);
    onSlot(s);
  };

  const submit = () => {
    if (slot === null) return;
    const sent = action.run('proxy', { verb: 'proxy', mode: 'one', personnelId, slot, workDate, time, reason });
    if (sent === null) return;
    setOutcome(null);
    void sent.then((result) => {
      if (result.kind === 'view') {
        setOutcome({ kind: 'done', slot, lines: linesOf(result, `Recorded ${SLOT_LABELS[slot]} at ${time}.`) });
        setJustRecorded({ slot, time });
        setEdited(null);
        onSlot(null);
      } else {
        setOutcome({ kind: 'problem', text: result.text });
      }
      refresh();
    });
  };

  const remove = () => {
    if (slot === null) return;
    const sent = action.run('removePunch', { verb: 'removePunch', personnelId, slot, workDate, reason });
    if (sent === null) return;
    setOutcome(null);
    void sent.then((result) => {
      if (result.kind === 'view') {
        setOutcome({ kind: 'done', slot, lines: linesOf(result, `Removed ${SLOT_LABELS[slot]}.`) });
        if (justRecorded?.slot === slot) setJustRecorded(null);
        setEdited(null);
        onSlot(null);
      } else {
        setOutcome({ kind: 'problem', text: result.text });
      }
      refresh();
    });
  };

  const description =
    recordedCount === 0
      ? 'No punches recorded on this day. Pick the punch to add.'
      : recordedCount === 4
        ? 'All 4 punches are recorded. Pick one to replace it.'
        : 'Pick the punch to add or fix.';

  const renderSlot = (s: Slot) => {
    const punch = bySlot(s);
    const shown = punch?.time != null ? formatTime(punch.time) : null;
    const fresh = justRecorded?.slot === s ? justRecorded : null;
    const source = fresh !== null ? 'Proxy punch by you, just now' : sourceText(punch);
    const name = [SLOT_LABELS[s], fresh?.time ?? shown ?? 'not recorded', fresh !== null || shown !== null ? source : null]
      .filter(Boolean)
      .join(', ');
    return (
      <SlotRow key={s} slot={s} selected={slot === s} name={name}>
        {slot === s ? (
          <span className="flex items-center gap-2 font-mono text-lg leading-tight tabular-nums">
            {shown !== null ? <s className="text-muted-foreground">{shown}</s> : <span className="text-muted-foreground">—</span>}
            <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="font-semibold text-foreground">{time === '' ? '--:--' : time}</span>
          </span>
        ) : fresh !== null ? (
          <span className="w-fit rounded-sm bg-info-soft px-1 font-mono text-lg leading-tight font-semibold text-info-soft-foreground tabular-nums">
            {fresh.time}
          </span>
        ) : shown !== null ? (
          <span className="font-mono text-lg leading-tight font-semibold text-info tabular-nums">{shown}</span>
        ) : (
          <span className="font-mono text-lg leading-tight text-muted-foreground">—</span>
        )}
        <span className="text-[13px] text-muted-foreground">{source}</span>
      </SlotRow>
    );
  };

  const forWhom = `For ${fullName} on ${longDay(workDate)}`;
  const attendanceHref = `/chi-tiet-cham-cong?${new URLSearchParams({ date: workDate, person: personnelId }).toString()}`;
  let decision: ReactNode;
  if (slot === null && outcome?.kind === 'done') {
    decision = (
      <DecisionPanel label={SLOT_LABELS[outcome.slot]} description={forWhom}>
        <DoneAlert lines={outcome.lines} />
        <p className="text-sm text-muted-foreground">
          Pick another punch to fix, or{' '}
          <Link to={attendanceHref} className={linkClass}>
            open Attendance detail
          </Link>
          .
        </p>
      </DecisionPanel>
    );
  } else if (slot === null) {
    decision = (
      <DecisionPanel label="New punch" description={forWhom}>
        <p className="text-sm text-muted-foreground">Pick a punch first.</p>
      </DecisionPanel>
    );
  } else {
    const device = current?.device;
    decision = (
      <DecisionPanel label={SLOT_LABELS[slot]} description={forWhom} invites>
        <PunchForm
          key={slot}
          hint={isIn(slot) ? 'Shift start. Change it if they arrived at another time.' : 'Shift end. Change it if they left at another time.'}
          time={time}
          onTime={(value) => setEdited({ slot, time: value })}
          reason={reason}
          onReason={onReason}
          warning={timeWarning(slot, time, hours, workDate, today)}
          replaces={
            old !== null &&
            current?.source === 'self' && (
              <Alert variant="destructive" role="status">
                <AlertTriangleIcon aria-hidden="true" />
                <AlertTitle>This replaces a self-punch</AlertTitle>
                <AlertDescription>
                  <p>
                    {device != null && device !== 'expired'
                      ? `${old} was punched on ${device.label}. Its device record is deleted.`
                      : `${old} was punched by the employee.`}
                  </p>
                </AlertDescription>
              </Alert>
            )
          }
          problem={outcome?.kind === 'problem' ? outcome.text : null}
          busy={action.busy !== null}
          submitLabel={old !== null ? `Replace ${SLOT_LABELS[slot]} with ${time || '--:--'}` : `Record ${SLOT_LABELS[slot]} at ${time || '--:--'}`}
          submitIcon={<UserCheckIcon aria-hidden="true" />}
          onSubmit={submit}
          remove={old !== null && current?.source === 'proxy' ? { label: `Remove ${SLOT_LABELS[slot]}`, onRemove: remove } : undefined}
        />
      </DecisionPanel>
    );
  }

  return (
    <Panels decision={decision}>
      <PunchPanel label={`Punches on ${shortDay(workDate)}`} readout={`${recordedCount}/4 recorded`} description={description}>
        <SlotGroups
          hours={hours}
          value={slot}
          onValue={pick}
          badges={day?.shiftStatus}
          renderSlot={renderSlot}
        />
      </PunchPanel>
    </Panels>
  );
}

/** Ai thiếu, ai đã có một mốc trong ngày; người nghỉ ca đó (P, Ô, KL, L) không tính là thiếu. */
function slotPeople(rows: Row[], slot: Slot) {
  const shift = shiftOf(slot).name;
  const missing: Row[] = [];
  const recorded: { row: Row; time: string }[] = [];
  for (const row of rows) {
    const day = dayOf(row);
    if (day === null) continue;
    const at = day.punches[slot].time;
    if (at !== null) recorded.push({ row, time: formatTime(at) });
    else if (!OFF_SHIFT.has(day.shiftStatus[shift] as ShiftStatusDto)) missing.push(row);
  }
  return { missing, recorded };
}

/** Danh sách ngắn nhiều cột (mẫu `ListSection` của báo cáo): quá 10 người thì gập còn 8. */
function PeopleList({ label, items, empty }: { label: string; items: { key: string; name: string; extra: ReactNode }[]; empty: string }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const foldable = items.length > LIST_FOLD;
  const shown = foldable && !expanded ? items.slice(0, LIST_SHOWN) : items;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 px-3.5 py-2">
        <h3 className="label-caps text-label">{label}</h3>
        <p className="label-caps shrink-0 text-muted-foreground">{people(items.length)}</p>
      </div>
      {items.length === 0 ? (
        <p className="border-t px-3.5 py-2.5 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul id={listId} className="grid gap-x-6 border-t px-3.5 py-2 @xl:grid-cols-2 @3xl:grid-cols-3">
          {shown.map((item) => (
            <li key={item.key} className="flex min-w-0 items-baseline gap-2 py-1 text-sm">
              <span className="truncate text-foreground">{item.name}</span> {item.extra}
            </li>
          ))}
        </ul>
      )}
      {foldable && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((v) => !v)}
          className="flex h-11 w-full items-center justify-center border-t text-sm font-medium text-foreground transition-colors duration-150 ease-out hover:bg-accent md:h-9"
        >
          {expanded ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

/**
 * Everyone: điền một mốc cho mọi người còn thiếu (server không ghi đè, bỏ qua người nghỉ phép, từ chối Ngày lễ và cuối
 * tuần). Web không biết ai nghỉ phép khi chưa có bản ghi, nên chỉ nêu người thiếu theo bảng và nói rõ quy tắc nghỉ phép.
 */
function Everyone({
  workDate,
  today,
  slot,
  onSlot,
  reason,
  onReason,
  table,
  refreshTable,
}: Selection & { table: AttendanceTableDto; refreshTable: () => void }) {
  const [edited, setEdited] = useState<{ slot: Slot; time: string } | null>(null);
  const action = useAction();
  const [confirming, setConfirming] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const holiday = table.days[0]?.holiday ?? false;
  const blocked = holiday || table.days[0]?.weekend === true;
  const rows = table.rows.filter((r) => dayOf(r) !== null);
  const counts = Object.fromEntries(SHIFTS.flatMap((s) => s.slots).map((s) => [s, slotPeople(rows, s)])) as Record<
    Slot,
    ReturnType<typeof slotPeople>
  >;
  const chosen = slot !== null && !blocked && counts[slot].missing.length > 0 ? slot : null;
  const time = chosen === null ? '' : edited?.slot === chosen ? edited.time : shiftTime(chosen, table.shifts);
  const missing = chosen === null ? 0 : counts[chosen].missing.length;

  const pick = (s: Slot | null) => {
    setOutcome(null);
    setEdited(null);
    onSlot(s);
  };

  const run = () => {
    if (chosen === null) return;
    setConfirming(false);
    const sent = action.run('proxy', { verb: 'proxy', mode: 'all', personnelId: '', slot: chosen, workDate, time, reason });
    if (sent === null) return;
    setOutcome(null);
    void sent.then((result) => {
      if (result.kind === 'view') {
        setOutcome({ kind: 'done', slot: chosen, lines: linesOf(result, `Recorded ${SLOT_LABELS[chosen]} at ${time}.`) });
        setEdited(null);
        onSlot(null);
      } else {
        setOutcome({ kind: 'problem', text: result.text });
      }
      refreshTable();
    });
  };

  const onDay = `On ${longDay(workDate)}`;
  let decision: ReactNode;
  if (blocked) {
    decision = (
      <DecisionPanel label="Punch for everyone" description={onDay}>
        <Alert variant="warning">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertDescription>
            <p>Punches for everyone can't be recorded on holidays or weekends. Pick a working day.</p>
          </AlertDescription>
        </Alert>
        <Button variant="outline" size="lg" disabled className="w-full">
          <LockIcon aria-hidden="true" />
          Record punch for everyone
        </Button>
      </DecisionPanel>
    );
  } else if (chosen === null && outcome?.kind === 'done') {
    decision = (
      <DecisionPanel label={`${SLOT_LABELS[outcome.slot]} for everyone`} description={onDay}>
        <DoneAlert lines={outcome.lines} />
        <Link to={`/chi-tiet-cham-cong?${new URLSearchParams({ date: workDate }).toString()}`} className={cn(linkClass, 'w-fit text-sm')}>
          Open Attendance detail for {shortDay(workDate)}
        </Link>
      </DecisionPanel>
    );
  } else if (chosen === null) {
    decision = (
      <DecisionPanel label="Punch for everyone" description={onDay}>
        <p className="text-sm text-muted-foreground">Pick a punch first.</p>
      </DecisionPanel>
    );
  } else {
    decision = (
      <DecisionPanel label={`${SLOT_LABELS[chosen]} for everyone`} description={`${onDay}, only for people missing it.`} invites>
        <PunchForm
          key={chosen}
          hint={isIn(chosen) ? 'Shift start. Everyone missing it gets this time.' : 'Shift end. Everyone missing it gets this time.'}
          time={time}
          onTime={(value) => setEdited({ slot: chosen, time: value })}
          reason={reason}
          onReason={onReason}
          warning={timeWarning(chosen, time, table.shifts, workDate, today)}
          problem={outcome?.kind === 'problem' ? outcome.text : null}
          busy={action.busy !== null}
          submitLabel={`Record ${SLOT_LABELS[chosen]} at ${time || '--:--'}`}
          submitIcon={<UsersIcon aria-hidden="true" />}
          note="You confirm on the next step."
          onSubmit={() => setConfirming(true)}
        />
      </DecisionPanel>
    );
  }

  const renderSlot = (s: Slot) => {
    const { missing: m, recorded: r } = counts[s];
    const open = m.length > 0;
    const name = open
      ? `${SLOT_LABELS[s]}, ${m.length} missing, ${r.length} recorded`
      : `${SLOT_LABELS[s]}, all ${r.length} recorded`;
    return (
      <SlotRow key={s} slot={s} selected={chosen === s} disabled={!open} name={name}>
        {open ? (
          <span className="flex flex-wrap items-baseline gap-x-3 text-[15px]">
            <span className="font-medium text-foreground">{m.length} missing</span>
            <span className="text-muted-foreground">{r.length} recorded</span>
          </span>
        ) : (
          <span className="text-[15px] text-muted-foreground">All {r.length} recorded</span>
        )}
      </SlotRow>
    );
  };

  return (
    <Panels decision={decision}>
      {blocked ? (
        <PunchPanel label={`Punches on ${shortDay(workDate)}`}>
          <p className="border-t border-dashed px-3.5 py-3 text-sm text-muted-foreground">
            {holiday ? `${shortDay(workDate)} is a holiday.` : `${shortDay(workDate)} falls on a weekend.`} Nobody needs to punch.
          </p>
        </PunchPanel>
      ) : rows.length === 0 ? (
        <PunchPanel label={`Punches on ${shortDay(workDate)}`}>
          <p className="border-t px-3.5 py-3 text-sm text-muted-foreground">Nobody needs to punch on {shortDay(workDate)}.</p>
        </PunchPanel>
      ) : (
        <PunchPanel
          label={`Punches on ${shortDay(workDate)}`}
          readout={people(rows.length)}
          description="Pick the punch to fill in for everyone missing it."
        >
          <SlotGroups hours={table.shifts} value={chosen} onValue={pick} renderSlot={renderSlot} />
        </PunchPanel>
      )}
      {chosen !== null && (
        <section aria-label={`Who gets ${SLOT_LABELS[chosen]}`} className="@container overflow-hidden rounded-md border bg-card">
          <PeopleList
            key={`missing-${chosen}`}
            label={`Missing ${SLOT_LABELS[chosen]}`}
            empty="Nobody is missing it."
            items={counts[chosen].missing.map((row) => ({
              key: row.personnelId,
              name: row.fullName,
              extra: <span className="shrink-0 font-mono text-xs text-muted-foreground">{row.personnelId}</span>,
            }))}
          />
          <div className="border-t">
            <PeopleList
              key={`recorded-${chosen}`}
              label="Already recorded"
              empty="Nobody has it yet."
              items={counts[chosen].recorded.map(({ row, time: at }) => ({
                key: row.personnelId,
                name: row.fullName,
                extra: <span className="shrink-0 font-mono text-xs text-info tabular-nums">{at}</span>,
              }))}
            />
          </div>
          <p className="border-t px-3.5 py-2.5 text-[13px] text-muted-foreground">People on leave that day are skipped.</p>
        </section>
      )}
      {chosen !== null && (
        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="font-display leading-snug">
                Record {SLOT_LABELS[chosen]} for the {people(missing)} missing it?
              </DialogTitle>
              <DialogDescription>
                They each get {SLOT_LABELS[chosen]} at {time} on {longDay(workDate)}. People who already punched keep their time,
                and anyone on leave that day is skipped.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-md border px-3.5 py-2.5">
              <p className="label-caps text-muted-foreground">Reason</p>
              <p className="mt-1 text-sm break-words whitespace-pre-line text-foreground">{reason.trim()}</p>
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="outline" size="lg" className="md:h-9" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button size="lg" className="md:h-9" onClick={run}>
                Record {SLOT_LABELS[chosen]}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Panels>
  );
}

/** Một ngày: bảng Attendance detail của ngày đó (giờ ca, Ngày lễ, mốc và trạng thái ca của mọi người). */
function ProxyDay({
  mode,
  personnelId,
  person,
  ...selection
}: Selection & { mode: Mode; personnelId: string; person: AdminEmployeeOptionDto | null }) {
  const { workDate } = selection;
  const { state, retry, refresh } = useApi<AttendanceTableDto>(`/api/attendance-detail?from=${workDate}&to=${workDate}`);
  if (state.status === 'loading') return <LoadingState variant="proxy" />;
  if (state.status === 'error') return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  if (mode === 'all') return <Everyone {...selection} table={state.data} refreshTable={refresh} />;
  if (personnelId === '') return <NoPerson workDate={workDate} />;
  return <OnePerson key={personnelId} {...selection} personnelId={personnelId} person={person} table={state.data} refreshTable={refresh} />;
}

/**
 * Thanh công cụ và nội dung theo query: `mode=all` (Everyone), `personnelId`, `workDate` và `slot`; nút Chấm hộ
 * của ca vắng mở trang này kèm người, ngày và mốc. Đổi người, ngày hay mốc thì thay query tại chỗ, không thêm lịch sử.
 */
function ProxyScreen({ people }: { people: AdminEmployeeOptionDto[] | null }) {
  const [params, setParams] = useSearchParams();
  const [reason, setReason] = useState('');
  const today = todayVn();
  const mode: Mode = params.get('mode') === 'all' ? 'all' : 'one';
  const workDate = dateParam(params.get('workDate'), today);
  const personnelId = params.get('personnelId') ?? '';
  const slotParam = params.get('slot');
  const slot = isSlot(slotParam) ? slotParam : null;
  const person = people?.find((p) => p.personnelId === personnelId) ?? null;

  const select = (next: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(next)) {
          if (value === null || value === '') p.delete(key);
          else p.set(key, value);
        }
        return p;
      },
      { replace: true },
    );
  const modeHref = (m: Mode) => {
    const p = new URLSearchParams();
    if (m === 'all') p.set('mode', 'all');
    if (personnelId !== '') p.set('personnelId', personnelId);
    p.set('workDate', workDate);
    return `?${p.toString()}`;
  };

  return (
    <>
      <div className="@container mb-4">
        <div className="flex flex-col gap-2 @4xl:flex-row @4xl:items-center @4xl:justify-between @4xl:gap-4">
          <div role="group" aria-label="Punch for" className="grid grid-cols-2 gap-1.5 @4xl:flex">
            <PeriodLink to={modeHref('one')} current={mode === 'one'}>
              <UserIcon className="size-4" aria-hidden="true" />
              One person
            </PeriodLink>
            <PeriodLink to={modeHref('all')} current={mode === 'all'}>
              <UsersIcon className="size-4" aria-hidden="true" />
              Everyone
            </PeriodLink>
          </div>
          <div className="flex flex-col gap-2 @md:flex-row @md:items-center">
            {mode === 'one' && (
              <PersonPicker
                people={people}
                value={personnelId}
                onChange={(id) => select({ personnelId: id, slot: null })}
                className="@md:flex-1 @4xl:w-[22rem] @4xl:flex-none"
              />
            )}
            <DatePicker
              aria-label="Date"
              value={workDate}
              max={today}
              onChange={(date) => select({ workDate: date, slot: null })}
              align="end"
              className="@md:w-44 @md:flex-none"
            />
          </div>
        </div>
      </div>
      <ProxyDay
        key={workDate}
        mode={mode}
        personnelId={personnelId}
        person={person}
        workDate={workDate}
        today={today}
        slot={slot}
        onSlot={(s) => select({ slot: s })}
        reason={reason}
        onReason={setReason}
      />
    </>
  );
}

/** `/admin/cham-ho`: cần quyền Admin; server vẫn trả 403 cho người khác. Kết quả hiện ngay trong panel ghi mốc, không tải lại. */
export function AdminProxyPage() {
  if (!useMe().can.adminRights) return <Forbidden message={ADMIN_ONLY} />;
  return <AdminProxyContent />;
}

function AdminProxyContent() {
  const { state, retry } = useApi<AdminEmployeeOptionDto[]>('/api/admin/employees');
  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  return (
    <section>
      <PageHeader
        title="Proxy punch"
        description="Add or fix a punch after its window has closed. Changes are saved with your name and reason."
      />
      {state.status === 'error' ? (
        <ErrorState onRetry={retry}>{state.error.message}</ErrorState>
      ) : (
        <ProxyScreen people={state.status === 'ready' ? state.data : null} />
      )}
    </section>
  );
}
