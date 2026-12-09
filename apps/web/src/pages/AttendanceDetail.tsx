import type {
  AttendanceDetailDto,
  AttendanceTableDayDto,
  AttendanceTableDto,
  AttendanceTablePunchDto,
  AttendanceTableRowDto,
  AttendanceSlotDto,
  PunchSlotDto,
  PunchTriggerDto,
  ShiftName,
  ShiftStatusDto,
} from '@hr-portal/contract';
import { ChevronLeftIcon, ChevronRightIcon, MessageSquareTextIcon, UserCogIcon, UserSearchIcon } from 'lucide-react';
import { useId } from 'react';
import { useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDate, formatLongDate, formatTime, todayVn } from '@/lib/format';
import { SHIFT_LABELS, SHIFT_STATUS_BADGES, SLOT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` có trên lịch (loại `2026-13-01`, `2026-02-30`): đổi qua UTC rồi đổi lại vẫn ra đúng chuỗi đó. */
function isCalendarDate(date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`);
  return DATE.test(date) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

const SLOTS: PunchSlotDto[] = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'];
const SHIFTS: ShiftName[] = ['Sáng', 'Chiều'];

const SOURCE: Record<PunchTriggerDto, { label: string; variant: 'info' | 'warning' | 'secondary' }> = {
  self: { label: 'Self-punched', variant: 'info' },
  proxy: { label: 'Proxy punch', variant: 'warning' },
  unknown: { label: 'Recorded before device tracking', variant: 'secondary' },
};

/** Thiết bị bấm của một mốc: nhãn, IP và User-Agent thô (ẩn trong details); mốc chấm hộ và mốc cũ không có, mốc quá 3 tháng đã bị xóa. */
function DeviceInfo({ slot }: { slot: AttendanceSlotDto }) {
  if (slot.device === 'expired') return <p className="text-sm text-muted-foreground">Device record no longer kept (over 3 months)</p>;
  if (slot.device !== null) {
    return (
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-medium">{slot.device.label}</p>
        <p className="font-mono text-muted-foreground">{slot.device.ip}</p>
        <details>
          <summary className="cursor-pointer text-muted-foreground">Show raw User-Agent</summary>
          <p className="mt-1 font-mono text-xs break-all">{slot.device.userAgent ?? 'Not sent'}</p>
        </details>
      </div>
    );
  }
  if (slot.source === 'proxy') return <p className="text-sm text-muted-foreground">No device: entered by Admin</p>;
  return null;
}

/** Một mốc: giờ, nguồn, ghi chú mốc (nếu có) và thiết bị bấm. */
function SlotPanel({ slot }: { slot: AttendanceSlotDto }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-md border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="label-caps text-label">
          {SLOT_LABELS[slot.slot]}
        </h2>
        {slot.source !== null && <Badge variant={SOURCE[slot.source].variant}>{SOURCE[slot.source].label}</Badge>}
      </div>
      {slot.time === null ? (
        <p className="text-sm text-muted-foreground">Not punched</p>
      ) : (
        <p className="font-mono text-2xl font-semibold tabular-nums">{formatTime(slot.time)}</p>
      )}
      {slot.note !== null && (
        <div className="flex flex-col gap-1 text-sm">
          <p className="text-muted-foreground">Note</p>
          <p className="break-words whitespace-pre-line">{slot.note}</p>
        </div>
      )}
      <DeviceInfo slot={slot} />
    </section>
  );
}

function DayDetail({ date, person }: { date: string; person: string }) {
  const { state, retry } = useApi<AttendanceDetailDto>(`/api/attendance-detail/${date}/${encodeURIComponent(person)}`);
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'error') {
    if (state.error instanceof ApiHttpError && state.error.status === 403) return <Forbidden message={state.error.message} />;
    if (state.error instanceof ApiHttpError && state.error.status === 404) {
      return <ErrorState title="No attendance record found">This person has no attendance record on this day.</ErrorState>;
    }
    return <ErrorState onRetry={retry}>{state.error.message}</ErrorState>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {state.data.slots.map((s) => (
        <SlotPanel key={s.slot} slot={s} />
      ))}
    </div>
  );
}

/** Dấu nhỏ cạnh giờ mốc: chấm hộ, có ghi chú mốc. */
function Marker({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex text-muted-foreground [&>svg]:size-3.5">
      {children}
    </span>
  );
}

/** Dấu Chấm hộ và Ghi chú mốc của một mốc, dùng chung cho bảng ngày và bảng tuần. */
function PunchMarkers({ punch }: { punch: AttendanceTablePunchDto }) {
  return (
    <>
      {punch.proxyPunch && (
        <Marker label="Proxy punch">
          <UserCogIcon aria-hidden="true" />
        </Marker>
      )}
      {punch.hasPunchNote && (
        <Marker label="Has punch note">
          <MessageSquareTextIcon aria-hidden="true" />
        </Marker>
      )}
    </>
  );
}

/** Badge trạng thái một ca (Đúng giờ, Muộn, P, Ô, KL, L, Ro). */
function ShiftStatusBadge({ status }: { status: ShiftStatusDto }) {
  return <Badge variant={SHIFT_STATUS_BADGES[status].variant}>{SHIFT_STATUS_BADGES[status].text}</Badge>;
}

function PunchCell({ punch }: { punch: AttendanceTablePunchDto }) {
  return (
    <TableCell>
      {punch.time !== null && (
        <span className="inline-flex items-center gap-1 font-mono">
          {formatTime(punch.time)}
          <PunchMarkers punch={punch} />
        </span>
      )}
    </TableCell>
  );
}

/** Tên trong cột người: màn hình hẹp hiện mã và Tên ngắn (không có thì họ tên), màn hình rộng hiện nhãn đầy đủ. */
function PersonName({ row }: { row: AttendanceTableRowDto }) {
  return (
    <>
      <span className="flex flex-col whitespace-normal sm:hidden">
        <span className="font-mono text-xs text-muted-foreground">{row.personnelId}</span>
        <span>{row.shortName ?? row.fullName}</span>
      </span>
      <span className="hidden sm:inline">{row.label}</span>
    </>
  );
}

/** Bảng một ngày: mỗi người một dòng, bấm dòng để mở panel chi tiết. Cột tên dính bên trái khi cuộn ngang. */
function DayTable({ rows, onOpen }: { rows: AttendanceTableRowDto[]; onOpen: (personnelId: string) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="sticky left-0 z-10 bg-background">Person</TableHead>
          {SLOTS.map((s) => (
            <TableHead key={s}>{SLOT_LABELS[s]}</TableHead>
          ))}
          {SHIFTS.map((s) => (
            <TableHead key={s}>{SHIFT_LABELS[s]}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const day = row.days[0];
          return (
            <TableRow key={row.personnelId} className="cursor-pointer" onClick={() => onOpen(row.personnelId)}>
              <TableCell className="sticky left-0 z-10 bg-background">
                <button type="button" aria-label={row.label} className="text-left font-medium outline-none focus-visible:underline">
                  <PersonName row={row} />
                </button>
              </TableCell>
              {day !== undefined && !day.outOfScope && (
                <>
                  {SLOTS.map((s) => (
                    <PunchCell key={s} punch={day.punches[s]} />
                  ))}
                  {SHIFTS.map((s) => {
                    const status = day.shiftStatus[s];
                    return (
                      <TableCell key={s}>{status !== null && <ShiftStatusBadge status={status} />}</TableCell>
                    );
                  })}
                </>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Tiêu đề cột ngày ở Week: `Mon 07/12`. */
function weekdayLabel(date: string): string {
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${formatDate(date).slice(0, 5)}`;
}

/** Giờ một mốc trong ô tuần, kèm dấu chấm hộ và ghi chú mốc; mốc trống là "—". */
function WeekPunch({ punch }: { punch: AttendanceTablePunchDto }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {formatTime(punch.time)}
      <PunchMarkers punch={punch} />
    </span>
  );
}

/**
 * Một ca trong ô tuần: `in – out`; ca không có mốc nào mà có mã P, Ô, KL, L, Ro thì hiện mã thay cho giờ. Ca Muộn tô màu
 * cảnh báo, kèm chữ "Late" ẩn cho trình đọc màn hình.
 */
function WeekShift({ punchIn, punchOut, status }: { punchIn: AttendanceTablePunchDto; punchOut: AttendanceTablePunchDto; status: ShiftStatusDto | null }) {
  if (punchIn.time === null && punchOut.time === null) {
    const code = status !== null && status !== 'Đúng giờ' && status !== 'Muộn';
    return <span className="block min-h-5">{code && <ShiftStatusBadge status={status} />}</span>;
  }
  const late = status === 'Muộn';
  return (
    <span className={cn('flex min-h-5 w-fit items-center gap-1 rounded-sm font-mono', late && 'bg-warning-soft px-1 text-warning-soft-foreground')}>
      <WeekPunch punch={punchIn} /> – <WeekPunch punch={punchOut} />
      {late && <span className="sr-only">Late</span>}
    </span>
  );
}

/**
 * Ô một ngày của một người ở Week: nút mở panel, tên là người và ngày, mô tả là giờ hai ca (kể cả chữ "Late") để trình
 * đọc màn hình đọc được. Ngày lễ chưa có mã ca hiện L, trừ ngày người đó chưa vào làm hoặc đã nghỉ việc.
 */
function WeekCell({
  row,
  day,
  holiday,
  onOpen,
}: {
  row: AttendanceTableRowDto;
  day: Extract<AttendanceTableDayDto, { outOfScope: false }>;
  holiday: boolean;
  onOpen: (date: string, personnelId: string) => void;
}) {
  const contentId = useId();
  const status = (shift: ShiftName) => day.shiftStatus[shift] ?? (holiday && day.employed ? 'Nghỉ lễ (L)' : null);
  return (
    <TableCell className="p-1">
      <button
        type="button"
        aria-label={`${row.label}, ${formatLongDate(day.date)}`}
        aria-describedby={contentId}
        onClick={() => onOpen(day.date, row.personnelId)}
        className="flex w-full cursor-pointer flex-col rounded-md px-1 py-1 text-left outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span id={contentId} className="flex flex-col gap-1">
          <WeekShift punchIn={day.punches.inMorning} punchOut={day.punches.outMorning} status={status('Sáng')} />
          <WeekShift punchIn={day.punches.inAfternoon} punchOut={day.punches.outAfternoon} status={status('Chiều')} />
        </span>
      </button>
    </TableCell>
  );
}

/**
 * Bảng một tuần: mỗi người một dòng, mỗi ngày một ô hai dòng (ca sáng, ca chiều). Ngày lễ chưa có mã ca hiện L. Ngày
 * ngoài phạm vi của Head hiện "Other Unit" và không bấm được; bấm ô khác để mở panel ngày đó của người đó.
 */
function WeekTable({ table, onOpen }: { table: AttendanceTableDto; onOpen: (date: string, personnelId: string) => void }) {
  const today = todayVn();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="sticky left-0 z-10 bg-background">Person</TableHead>
          {table.days.map((d) => (
            <TableHead key={d.date} aria-current={d.date === today ? 'date' : undefined} className={cn(d.date === today && 'text-primary')}>
              {weekdayLabel(d.date)}
              {d.holiday && <span className="block text-[10px] normal-case">Holiday</span>}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.rows.map((row) => (
          <TableRow key={row.personnelId}>
            <TableCell className="sticky left-0 z-10 bg-background font-medium">
              <PersonName row={row} />
            </TableCell>
            {row.days.map((day, i) => {
              if (day.outOfScope) {
                return (
                  <TableCell key={day.date} className="text-muted-foreground">
                    Other Unit
                  </TableCell>
                );
              }
              return <WeekCell key={day.date} row={row} day={day} holiday={table.days[i]?.holiday === true} onOpen={onOpen} />;
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type View = 'day' | 'week';

/** `YYYY-MM-DD` cộng `n` ngày (tính theo UTC để không lệch múi giờ). */
function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Thứ 2 của tuần chứa `date` (Chủ nhật thuộc tuần kết thúc hôm đó). */
function mondayOf(date: string): string {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

/** Khoảng ngày cần tải: một ngày ở Day, Thứ 2 đến Thứ 6 của tuần chứa `date` ở Week. */
function rangeOf(view: View, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: date };
  const from = mondayOf(date);
  return { from, to: addDays(from, 4) };
}

/**
 * Tải lại ngầm theo tín hiệu `attendance` (bản ghi của ai đó đổi) và `today` (Ngày lễ đổi phát cho mọi người), khi tab
 * hiện lại và khi có mạng lại; chỉ gắn khi khoảng đang xem có hôm nay.
 */
function LiveReload({ reload }: { reload: () => void }) {
  useLiveReload(['attendance', 'today'], reload);
  return null;
}

/**
 * Bảng mọi người trong phạm vi người xem, một ngày (Day) hoặc Thứ 2 đến Thứ 6 (Week), panel 4 mốc bên phải cho
 * `person`. Lựa chọn nằm trên URL (`?view=&date=&person=`) để chia sẻ link được.
 */
function AttendanceTable({ view, date, person }: { view: View; date: string; person: string | null }) {
  const [, setParams] = useSearchParams();
  const { from, to } = rangeOf(view, date);
  // ‹ › lùi, tiến một ngày ở Day, một tuần ở Week.
  const step = view === 'day' ? 1 : 7;
  const { state, retry, refresh } = useApi<AttendanceTableDto>(`/api/attendance-detail?from=${from}&to=${to}`);
  const today = todayVn();
  const live = from <= today && today <= to;
  const dateId = useId();

  /** Đổi vài tham số URL, giữ nguyên các tham số khác (`null`: bỏ tham số). */
  const update = (patch: Record<string, string | null>) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      return next;
    });

  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  const table = state.status === 'ready' ? state.data : null;
  const label = table?.rows.find((r) => r.personnelId === person)?.label ?? person;

  return (
    <section>
      {live && <LiveReload reload={refresh} />}
      <PageHeader
        title="Attendance detail"
        description="Everyone's punches for a day or a week. Select a person to see the source, note and device of each punch."
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Tabs value={view} onValueChange={(v) => update({ view: v })}>
          <TabsList aria-label="View">
            <TabsTrigger value="day">Day</TabsTrigger>
            <TabsTrigger value="week">Week</TabsTrigger>
          </TabsList>
        </Tabs>
        <label htmlFor={dateId} className="shrink-0 text-sm font-medium">
          Date
        </label>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="icon" aria-label={view === 'day' ? 'Previous day' : 'Previous week'} onClick={() => update({ date: addDays(date, -step), person: null })}>
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <DatePicker id={dateId} value={date} onChange={(d) => d !== '' && update({ date: d, person: null })} />
          <Button variant="outline" size="icon" aria-label={view === 'day' ? 'Next day' : 'Next week'} onClick={() => update({ date: addDays(date, step), person: null })}>
            <ChevronRightIcon aria-hidden="true" />
          </Button>
          <Button variant="secondary" onClick={() => update({ date: todayVn(), person: null })}>
            Today
          </Button>
        </div>
        {view === 'week' && (
          <span className="text-sm text-muted-foreground">
            Week {formatDate(from).slice(0, 5)} – {formatDate(to)}
          </span>
        )}
      </div>
      {state.status === 'loading' && <LoadingState />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {table !== null && table.rows.length === 0 && (
        <EmptyState title={view === 'day' ? 'No one to show on this day' : 'No one to show this week'} icon={<UserSearchIcon className="size-5" aria-hidden="true" />}>
          {view === 'day'
            ? `Nobody in your scope had to punch or punched on ${formatLongDate(date)}.`
            : `Nobody in your scope had to punch or punched from ${formatDate(from)} to ${formatDate(to)}.`}{' '}
          Pick another date.
        </EmptyState>
      )}
      {table !== null && table.rows.length > 0 && view === 'day' && (
        <DayTable rows={table.rows} onOpen={(p) => update({ date, person: p })} />
      )}
      {table !== null && table.rows.length > 0 && view === 'week' && (
        <WeekTable table={table} onOpen={(d, p) => update({ date: d, person: p })} />
      )}
      <Sheet open={person !== null} onOpenChange={(open) => !open && update({ person: null })}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{label}</SheetTitle>
            <SheetDescription>{formatLongDate(date)}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">{person !== null && <DayDetail key={`${date}:${person}`} date={date} person={person} />}</div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

/**
 * `/chi-tiet-cham-cong`: bảng chấm công một ngày hoặc một tuần của mọi người trong phạm vi người xem, bấm một người để
 * xem 4 mốc kèm Thiết bị bấm, chỉ xem (ADR 0007). Mặc định là Day, hôm nay. Người không có quyền nhận 403 từ API và thấy
 * trang Forbidden.
 */
export function AttendanceDetailPage() {
  const [params] = useSearchParams();
  const view: View = params.get('view') === 'week' ? 'week' : 'day';
  const date = params.get('date') ?? todayVn();
  if (!isCalendarDate(date)) return <NotFoundPage />;
  // Week giữ một lượt tải cho cả tuần: bấm ô đổi `date` trong tuần không tải lại bảng.
  return <AttendanceTable key={`${view}:${rangeOf(view, date).from}`} view={view} date={date} person={params.get('person')} />;
}
