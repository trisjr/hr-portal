import { ATTENDANCE_DETAIL_FORBIDDEN } from '@hr-portal/contract';
import type {
  AttendanceDetailDto,
  AttendanceTableDayDto,
  AttendanceTableDto,
  AttendanceTablePunchDto,
  AttendanceTableRowDto,
  AttendanceSlotDto,
  PunchDeviceKindDto,
  PunchSlotDto,
  PunchTriggerDto,
  ShiftName,
  ShiftStatusDto,
} from '@hr-portal/contract';
import CalendarDaysIcon from '~icons/solar/calendar-date-linear';
import CalendarRangeIcon from '~icons/solar/calendar-range-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import MessageSquareTextIcon from '~icons/solar/chat-square-line-linear';
import MonitorIcon from '~icons/solar/monitor-linear';
import SearchIcon from '~icons/solar/magnifier-linear';
import SmartphoneIcon from '~icons/solar/smartphone-linear';
import TabletIcon from '~icons/solar/tablet-linear';
import UserCogIcon from '~icons/solar/user-cog-linear';
import UserSearchIcon from '~icons/solar/user-search-linear';
import XIcon from '~icons/solar/close-linear';
import { Fragment, useId, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OverflowCue, PINNED_COLUMN, PINNED_COLUMN_CAP, useOverflowCue } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { chipCount, FilterChip } from '@/components/ui/filter-chip';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { PeriodLink } from '@/components/ui/period-link';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatLongDate, formatTime, todayVn, vnMinutes } from '@/lib/format';
import { SHIFT_LABELS, SHIFT_STATUS_BADGES, SLOT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` có trên lịch (loại `2026-13-01`, `2026-02-30`): đổi qua UTC rồi đổi lại vẫn ra đúng chuỗi đó. */
function isCalendarDate(date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`);
  return DATE.test(date) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

/** Nguồn mốc: tự bấm là chuyện bình thường nên chỉ là chữ mờ, để Chấm hộ nổi lên; mốc cũ không rõ nguồn thì `DeviceInfo` ghi. */
function SourceMark({ source }: { source: PunchTriggerDto }) {
  if (source === 'proxy') return <Badge variant="warning">Proxy punch</Badge>;
  if (source === 'self') return <span className="text-xs text-muted-foreground">Self-punched</span>;
  return null;
}

/** Thiết bị bấm của một mốc: nhãn, IP và User-Agent thô (ẩn trong details); mốc chấm hộ và mốc cũ không có, mốc quá 3 tháng đã bị xóa. */
function DeviceInfo({ slot }: { slot: AttendanceSlotDto }) {
  if (slot.device === 'expired') return <p className="text-sm text-muted-foreground">Device record no longer kept (over 3 months)</p>;
  if (slot.device !== null) {
    return (
      <div className="text-sm">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span>{slot.device.label}</span>
          <span className="font-mono text-[0.93em] break-all text-muted-foreground">{slot.device.ip}</span>
        </p>
        <details className="group/ua -mb-2.5 md:-mb-1">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-sm text-xs text-muted-foreground group-open/ua:text-foreground hover:text-foreground focus-visible:outline-offset-0 md:min-h-7 [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="size-3.5 transition-transform group-open/ua:rotate-90" aria-hidden="true" />
            Show raw User-Agent
          </summary>
          <p className="mb-2.5 rounded-md bg-muted px-3 py-2 font-mono text-xs break-words">{slot.device.userAgent ?? 'Not sent'}</p>
        </details>
      </div>
    );
  }
  if (slot.source === 'proxy') return <p className="text-sm text-muted-foreground">No device: entered by Admin</p>;
  if (slot.source === 'unknown') return <p className="text-sm text-muted-foreground">Recorded before device tracking</p>;
  return null;
}

/** Khung một dòng mốc, dùng chung với skeleton: cột chấm và In / Out, cột nội dung. */
const SLOT_ROW = 'grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 px-3.5 py-3';

/** Một mốc: giờ, nguồn, ghi chú mốc (nếu có) rồi thiết bị bấm. */
function SlotRow({ slot, label }: { slot: AttendanceSlotDto; label: 'In' | 'Out' }) {
  const punched = slot.time !== null;
  return (
    <section aria-label={SLOT_LABELS[slot.slot]} className={SLOT_ROW}>
      <h3 className="flex h-7 items-center gap-2 font-sans text-sm font-medium tracking-normal">
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', punched ? 'bg-info' : 'border border-muted-foreground')} />
        {label}
      </h3>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3">
          {punched ? (
            <time dateTime={slot.time!} className="text-lg leading-7 font-semibold">
              {formatTime(slot.time)}
            </time>
          ) : (
            <p className="text-sm text-muted-foreground">Not punched</p>
          )}
          {slot.source !== null && <SourceMark source={slot.source} />}
        </div>
        {slot.note !== null && (
          <div className="my-1 flex gap-2 rounded-md bg-muted px-3 py-2 text-sm">
            <MessageSquareTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <p className="min-w-0 break-words whitespace-pre-line">
              <span className="sr-only">Note: </span>
              <span>{slot.note}</span>
            </p>
          </div>
        )}
        <DeviceInfo slot={slot} />
      </div>
    </section>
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

/** Icon theo loại Thiết bị bấm. */
const DEVICE_ICONS: Record<PunchDeviceKindDto, typeof SmartphoneIcon> = {
  phone: SmartphoneIcon,
  tablet: TabletIcon,
  desktop: MonitorIcon,
};

/** Dấu Thiết bị bấm: icon theo loại, tên đọc và tooltip là nhãn đầy đủ (ví dụ "iPhone · Safari"). */
function DeviceMarker({ device }: { device: NonNullable<AttendanceTablePunchDto['device']> }) {
  const Icon = DEVICE_ICONS[device.kind];
  return (
    <Marker label={device.label}>
      <Icon aria-hidden="true" />
    </Marker>
  );
}

/** Dấu Thiết bị bấm, Chấm hộ và Ghi chú mốc của một mốc, dùng chung cho bảng ngày và bảng tuần; không rõ thiết bị thì không có dấu. */
function PunchMarkers({ punch }: { punch: AttendanceTablePunchDto }) {
  return (
    <>
      {punch.device !== null && <DeviceMarker device={punch.device} />}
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

/** Badge trạng thái một ca (Đúng giờ, Muộn, P, Ô, KL, L, Ro); Đúng giờ là chữ thường để ngoại lệ nổi lên. */
function ShiftStatusBadge({ status }: { status: ShiftStatusDto }) {
  return <Badge variant={SHIFT_STATUS_BADGES[status].variant}>{SHIFT_STATUS_BADGES[status].text}</Badge>;
}

/** Mốc hoặc ô trống. */
function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

type InScopeDay = Extract<AttendanceTableDayDto, { outOfScope: false }>;

/** Mốc In, Out của từng ca và khóa giờ ca trong `AttendanceTableDto.shifts`. */
const SHIFT_PARTS: Record<ShiftName, { in: PunchSlotDto; out: PunchSlotDto; hours: keyof AttendanceTableDto['shifts'] }> = {
  MORNING: { in: 'inMorning', out: 'outMorning', hours: 'morning' },
  AFTERNOON: { in: 'inAfternoon', out: 'outAfternoon', hours: 'afternoon' },
};

/** Trạng thái một ca; Ngày lễ chưa có mã ca là L, trừ ngày người đó chưa vào làm hoặc đã nghỉ việc. */
function statusOf(day: InScopeDay, shift: ShiftName, holiday: boolean): ShiftStatusDto | null {
  return day.shiftStatus[shift] ?? (holiday && day.employed ? 'L' : null);
}

/** Hôm nay, phút hiện tại theo giờ VN và phút bắt đầu từng ca theo cấu hình. */
interface Now {
  date: string;
  minutes: number;
  starts: Record<ShiftName, number>;
}

/** Phút trong ngày của `HH:MM`. */
function minutesOf(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function nowFor(shifts: AttendanceTableDto['shifts']): Now {
  return {
    date: todayVn(),
    minutes: vnMinutes(new Date().toISOString()) ?? 0,
    starts: { MORNING: minutesOf(shifts.morning.start), AFTERNOON: minutesOf(shifts.afternoon.start) },
  };
}

type OpenFact = 'Open' | 'No In yet';

/**
 * Ca hôm nay chưa có trạng thái (Ca đang mở) chỉ nói điều các mốc cho biết, không suy ra Muộn: `Open` khi đã có In mà
 * chưa có Out, `No In yet` khi chưa có In mà đồng hồ máy đã qua giờ bắt đầu ca. Chữ chỉ đổi khi bảng tải lại.
 */
function openFact(day: InScopeDay, shift: ShiftName, status: ShiftStatusDto | null, now: Now): OpenFact | null {
  if (status !== null || day.date !== now.date || !day.employed) return null;
  const parts = SHIFT_PARTS[shift];
  if (day.punches[parts.in].time !== null) return day.punches[parts.out].time === null ? 'Open' : null;
  return now.minutes >= now.starts[shift] ? 'No In yet' : null;
}

/** Chữ mờ cho ca đang mở: là sự thật từ mốc, không phải trạng thái, nên không dùng badge. */
function OpenFactText({ fact }: { fact: OpenFact }) {
  return <span className="font-sans text-xs text-muted-foreground">{fact}</span>;
}

/** Trạng thái một ca ở Day: badge; ca hôm nay chưa có trạng thái thì Open hoặc No In yet; còn lại "—". */
function ShiftMark({ status, fact }: { status: ShiftStatusDto | null; fact: OpenFact | null }) {
  if (status !== null) return <ShiftStatusBadge status={status} />;
  if (fact !== null) return <OpenFactText fact={fact} />;
  return <Dash />;
}

const NO_UNIT = 'No Unit';

/** Tên một người cho nút và trình đọc màn hình: mã nhân viên rồi họ tên. */
const personLabel = (row: AttendanceTableRowDto) => `${row.personnelId} ${row.fullName}`;

interface Group {
  unit: string | null;
  rows: AttendanceTableRowDto[];
}

/** Nhóm dòng theo Unit: theo tên Unit, nhóm không thuộc Unit nào xếp cuối; trong nhóm giữ thứ tự mã nhân viên API trả về. */
function groupByUnit(rows: AttendanceTableRowDto[]): Group[] {
  const groups = new Map<string | null, AttendanceTableRowDto[]>();
  for (const row of rows) {
    const list = groups.get(row.unit);
    if (list === undefined) groups.set(row.unit, [row]);
    else list.push(row);
  }
  return [...groups]
    .map(([unit, list]) => ({ unit, rows: list }))
    .sort((a, b) => (a.unit === null ? 1 : b.unit === null ? -1 : a.unit.localeCompare(b.unit, 'vi')));
}

type Exception = 'late' | 'ro' | 'leave' | 'proxy' | 'note';

/** Ngoại lệ theo thứ tự nút lọc; ba loại đầu là trạng thái ca nên cũng được đếm trên dòng tiêu đề nhóm Unit. */
const EXCEPTIONS: { key: Exception; label: string }[] = [
  { key: 'late', label: 'Late' },
  { key: 'ro', label: 'Ro' },
  { key: 'leave', label: 'Leave' },
  { key: 'proxy', label: 'Proxy' },
  { key: 'note', label: 'Note' },
];
const BAND_EXCEPTIONS = EXCEPTIONS.slice(0, 3);

/** Trạng thái ca là ngoại lệ: Muộn, Ro, và Nghỉ phép (P, Ô, KL gộp làm Leave). Đúng giờ và L không phải ngoại lệ. */
const STATUS_EXCEPTION: Partial<Record<ShiftStatusDto, Exception>> = {
  LATE: 'late',
  Ro: 'ro',
  P: 'leave',
  'Ô': 'leave',
  KL: 'leave',
};

/**
 * Các ngoại lệ của một người trong khoảng đang xem, chỉ tính ngày thuộc phạm vi người xem (bỏ ngày "Other Unit"). Nút lọc,
 * số đếm trên dòng nhóm và bộ lọc dòng cùng dùng hàm này nên số trên nút luôn bằng số dòng hiện ra khi bấm nó.
 */
function exceptionsOf(row: AttendanceTableRowDto): Set<Exception> {
  const found = new Set<Exception>();
  for (const day of row.days) {
    if (day.outOfScope) continue;
    for (const shift of SHIFTS) {
      const status = day.shiftStatus[shift];
      const exception = status === null ? undefined : STATUS_EXCEPTION[status];
      if (exception !== undefined) found.add(exception);
    }
    for (const p of Object.values(day.punches)) {
      if (p.proxyPunch) found.add('proxy');
      if (p.hasPunchNote) found.add('note');
    }
  }
  return found;
}

type Flags = Map<string, Set<Exception>>;

/** Số người trong `rows` có ngoại lệ `key`. */
const countOf = (rows: AttendanceTableRowDto[], flags: Flags, key: Exception) => rows.filter((r) => flags.get(r.personnelId)?.has(key)).length;

/** Chuỗi so khớp tìm kiếm: bỏ dấu tiếng Việt và chữ hoa; đ, Đ không tách dấu khi chuẩn hóa nên đổi tay. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/giu, 'd').toLowerCase();

/** Người khớp ô tìm kiếm theo mã nhân viên, họ tên hoặc Tên ngắn, không phân biệt dấu và chữ hoa. */
function matchesQuery(row: AttendanceTableRowDto, query: string): boolean {
  const q = fold(query.trim());
  return q === '' || [row.personnelId, row.fullName, row.shortName ?? ''].some((s) => fold(s).includes(q));
}

/** Bộ lọc của bảng: ô tìm kiếm và một nút ngoại lệ (`null`: All). Giữ khi đổi ngày, đổi Day / Week. */
interface Filter {
  query: string;
  exception: Exception | null;
}

/** Ô tiêu đề cột: Label Muted Gray, chữ nằm đáy ô để hai tầng tiêu đề thẳng hàng. */
const HEAD = 'label-caps px-3 pb-2 text-left align-bottom whitespace-nowrap text-muted-foreground';
/** Ô thân bảng, dòng ngăn Hairline. */
const CELL = 'border-b px-3 py-2 align-middle whitespace-nowrap';
/** Cột tên (tiêu đề dòng) dính trái, nền đặc để che phần cuộn ngang, đổi nền theo dòng khi hover. */
const NAME_CELL = cn(PINNED_COLUMN, 'z-[1] bg-card text-left font-normal group-hover:bg-accent');

/**
 * Panel cuộn của bảng (DESIGN.md "Bảng dày kiểu bảng event"). Vùng cuộn cả hai chiều để tiêu đề cột dính trên và cột tên
 * dính trái; từ `md` panel cao tối đa phần còn lại của màn hình. Vùng cuộn là container (`enterprise-table-container`)
 * mà các lớp `@xl:`, `@max-xl:` bên trong đo theo. `cueClassName` cho ô chevron cao bằng phần đầu bảng.
 */
function TablePanel({
  caption,
  cueClassName,
  tableClassName,
  children,
}: {
  caption: string;
  cueClassName: string;
  tableClassName?: string;
  children: ReactNode;
}) {
  const ref = useOverflowCue(true);
  return (
    // `isolate`: lớp z-index của bảng (tiêu đề dính, ô chevron) không đè lên thanh trên cùng khi cuộn cả trang.
    <div className="relative isolate min-h-0 flex-1 md:min-h-64">
      <div
        ref={ref}
        role="region"
        aria-label={caption}
        tabIndex={0}
        className="enterprise-table-container group/table peer relative max-h-full overflow-auto rounded-md border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <table
          className={cn(
            'w-full min-w-max border-separate border-spacing-0 text-sm tabular-nums [&_tbody:last-child>tr:last-child>*]:border-b-0',
            tableClassName,
          )}
        >
          <caption className="sr-only">{caption}</caption>
          {children}
        </table>
      </div>
      <OverflowCue className={cueClassName} />
    </div>
  );
}

/**
 * Dòng tiêu đề nhóm Unit trải hết bề ngang bảng: tên Unit, số người, rồi số người Late, Ro, Leave của nhóm (chỉ loại có
 * người). Khi cuộn dọc nó dính ngay dưới tiêu đề cột (`stickyTop` bằng chiều cao phần đầu bảng) tới khi nhóm sau đẩy lên;
 * tên Unit dính trái khi cuộn ngang. `stack`: bảng ngày xếp chồng dưới 36rem, không còn tiêu đề cột nên dính sát đỉnh.
 */
function UnitHeader({
  unit,
  rows,
  flags,
  span,
  stickyTop,
  stack = false,
}: {
  unit: string | null;
  rows: AttendanceTableRowDto[];
  flags: Flags;
  span: number;
  stickyTop: string;
  stack?: boolean;
}) {
  const counts = BAND_EXCEPTIONS.map((e) => ({ label: e.label, n: countOf(rows, flags, e.key) })).filter((c) => c.n > 0);
  return (
    // Xếp chồng: ô ở trong dòng `block` nên chỉ dính được trong dòng đó; cho cả dòng dính để nó trượt theo suốt nhóm.
    <tr className={cn(stack && '@max-xl:sticky @max-xl:top-0 @max-xl:z-[2] @max-xl:block')}>
      <th
        scope="rowgroup"
        colSpan={span}
        className={cn('label-caps sticky z-[2] border-b bg-muted px-3 py-1.5 text-left text-label', stickyTop, stack && '@max-xl:static @max-xl:block')}
      >
        <span className="sticky left-3 inline-block">
          {unit ?? NO_UNIT} · {rows.length}
          <span className="sr-only"> {rows.length === 1 ? 'person' : 'people'}</span>
          {counts.map((c) => (
            <span key={c.label} className="whitespace-nowrap text-muted-foreground">
              {' '}
              · {c.n} {c.label}
            </span>
          ))}
        </span>
      </th>
    </tr>
  );
}

/**
 * Mã nhân viên mờ rồi tên (Unit đã là tiêu đề nhóm). Bảng tuần hẹp dưới 36rem xếp mã trên Tên ngắn (không có thì họ tên),
 * rộng tối đa 8rem và tên dài xuống dòng, để còn chỗ cho các cột ngày. `inline`: luôn một dòng mã và họ tên (bảng ngày, vì
 * dưới 36rem bảng ngày xếp chồng nên tên có cả bề ngang).
 */
function PersonName({ row, inline = false }: { row: AttendanceTableRowDto; inline?: boolean }) {
  if (inline) {
    return (
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-xs text-muted-foreground">{row.personnelId}</span>
        <span className="font-medium">{row.fullName}</span>
      </span>
    );
  }
  return (
    <span className={cn('flex flex-col @xl:flex-row @xl:items-baseline @xl:gap-2', PINNED_COLUMN_CAP)}>
      <span className="font-mono text-xs text-muted-foreground">{row.personnelId}</span>
      {row.shortName === null ? (
        <span className="font-medium">{row.fullName}</span>
      ) : (
        <>
          <span className="font-medium @xl:hidden">{row.shortName}</span>
          <span className="hidden font-medium @xl:inline">{row.fullName}</span>
        </>
      )}
    </span>
  );
}

/** Vành focus của nút tên: 2px `--ring` cách 2px (nằm trong lề ô nên không bị vùng cuộn cắt). */
const NAME_FOCUS = 'rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * Ô một mốc ở Day: giờ kèm dấu chấm hộ, ghi chú mốc; chưa bấm thì "—". `stackLabel`: chữ đứng trước giờ khi bảng xếp chồng
 * (AM, PM trước In; dấu – trước Out đã bấm, để Out trống chỉ còn "—").
 */
function PunchCell({ punch, stackLabel, className }: { punch: AttendanceTablePunchDto; stackLabel?: string; className?: string }) {
  return (
    <td data-label={stackLabel} className={cn(CELL, STACK_CELL, stackLabel !== undefined && STACK_LABEL, className)}>
      {punch.time === null ? (
        <Dash />
      ) : (
        <span className="inline-flex items-center gap-1 font-mono">
          {formatTime(punch.time)}
          <PunchMarkers punch={punch} />
        </span>
      )}
    </td>
  );
}

const DAY_COLUMNS = ['In', 'Out', 'Status'];
/** Nhãn ca ngắn đứng đầu dòng ca khi bảng ngày xếp chồng. */
const SHIFT_SHORT: Record<ShiftName, string> = { MORNING: 'AM', AFTERNOON: 'PM' };

/*
 * Bảng ngày xếp chồng khi vùng bảng hẹp dưới 36rem (điện thoại, tablet có sidebar), cùng DOM với bảng: tiêu đề cột ẩn, mỗi
 * người một khối lưới ba cột, dòng đầu là tên, rồi mỗi ca một dòng `AM 08:05 – 12:00  Late`.
 */
const STACK_TABLE = '@max-xl:block @max-xl:min-w-0 @max-xl:[&_tbody:last-child>tr:last-child]:border-b-0';
const STACK_ROW = '@max-xl:grid @max-xl:grid-cols-[auto_auto_1fr] @max-xl:items-center @max-xl:gap-x-3 @max-xl:gap-y-1 @max-xl:border-b @max-xl:px-3 @max-xl:py-2.5';
const STACK_CELL = '@max-xl:border-0 @max-xl:p-0';
const STACK_LABEL =
  '@max-xl:before:mr-2 @max-xl:before:label-caps @max-xl:before:text-muted-foreground @max-xl:before:content-[attr(data-label)]';

/**
 * Bảng một ngày, nhóm theo Unit: mỗi người một dòng, cột gom theo ca (In, Out, Status) dưới tiêu đề ca kèm giờ ca. Bấm
 * dòng để mở panel chi tiết.
 */
function DayTable({
  table,
  groups,
  flags,
  caption,
  onOpen,
}: {
  table: AttendanceTableDto;
  groups: Group[];
  flags: Flags;
  caption: string;
  onOpen: (personnelId: string) => void;
}) {
  const now = nowFor(table.shifts);
  const holiday = table.days[0]?.holiday === true;
  return (
    <TablePanel caption={caption} cueClassName="h-16" tableClassName={STACK_TABLE}>
      <thead className="sticky top-0 z-10 bg-card @max-xl:hidden">
        <tr>
          <th rowSpan={2} scope="col" className={cn(HEAD, PINNED_COLUMN, 'z-20 border-b bg-card')}>
            Person
          </th>
          {SHIFTS.map((shift, i) => {
            const hours = table.shifts[SHIFT_PARTS[shift].hours];
            return (
              <th key={shift} colSpan={DAY_COLUMNS.length} scope="colgroup" className={cn(HEAD, 'h-8 text-label', i > 0 && 'border-l')}>
                {SHIFT_LABELS[shift]} <span className="text-muted-foreground">· {hours.start}–{hours.end}</span>
              </th>
            );
          })}
        </tr>
        <tr>
          {SHIFTS.map((shift, i) =>
            DAY_COLUMNS.map((label, j) => (
              <th key={`${shift}-${label}`} scope="col" className={cn(HEAD, 'h-8 border-b', i > 0 && j === 0 && 'border-l')}>
                {label}
              </th>
            )),
          )}
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.unit ?? ''} className="@max-xl:block">
          <UnitHeader unit={group.unit} rows={group.rows} flags={flags} span={1 + SHIFTS.length * DAY_COLUMNS.length} stickyTop="top-16" stack />
          {group.rows.map((row) => {
            const day = row.days[0];
            return (
              <tr key={row.personnelId} className={cn('group cursor-pointer hover:bg-accent', STACK_ROW)} onClick={() => onOpen(row.personnelId)}>
                <th scope="row" className={cn(CELL, NAME_CELL, STACK_CELL, '@max-xl:static @max-xl:col-span-full')}>
                  <button type="button" aria-label={personLabel(row)} className={NAME_FOCUS}>
                    <PersonName row={row} inline />
                  </button>
                </th>
                {day === undefined || day.outOfScope ? (
                  <td colSpan={SHIFTS.length * DAY_COLUMNS.length} className={cn(CELL, STACK_CELL, 'text-muted-foreground @max-xl:col-span-full')}>
                    Other Unit
                  </td>
                ) : (
                  SHIFTS.map((shift, i) => {
                    const parts = SHIFT_PARTS[shift];
                    const status = statusOf(day, shift, holiday);
                    return (
                      <Fragment key={shift}>
                        <PunchCell punch={day.punches[parts.in]} stackLabel={SHIFT_SHORT[shift]} className={cn(i > 0 && 'border-l')} />
                        <PunchCell punch={day.punches[parts.out]} stackLabel={day.punches[parts.out].time === null ? undefined : '–'} />
                        <td className={cn(CELL, STACK_CELL)}>
                          <ShiftMark status={status} fact={openFact(day, shift, status, now)} />
                        </td>
                      </Fragment>
                    );
                  })
                )}
              </tr>
            );
          })}
        </tbody>
      ))}
    </TablePanel>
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
      {punch.time === null ? <Dash /> : formatTime(punch.time)}
      <PunchMarkers punch={punch} />
    </span>
  );
}

/**
 * Một ca trong ô tuần: `in – out` khi đã có mốc, rồi mã ca (P, Ô, KL, L, Ro) nếu có, kể cả khi ca đã có một mốc. Ca Muộn
 * tô màu cảnh báo, kèm chữ "Late" ẩn cho trình đọc màn hình; Đúng giờ chỉ có giờ. Ca hôm nay chưa có trạng thái: có In thì
 * `in – Open`, chưa có In mà đã tới giờ ca thì `No In yet`. Ca không có gì là "—".
 */
function WeekShift({
  punchIn,
  punchOut,
  status,
  fact,
}: {
  punchIn: AttendanceTablePunchDto;
  punchOut: AttendanceTablePunchDto;
  status: ShiftStatusDto | null;
  fact: OpenFact | null;
}) {
  const late = status === 'LATE';
  const code = status !== 'ON_TIME' && !late ? status : null;
  const punched = punchIn.time !== null || punchOut.time !== null;
  return (
    <span className="flex min-h-5 items-center gap-1.5">
      {punched && (
        <span className={cn('flex w-fit items-center gap-1 rounded-sm font-mono', late && 'bg-warning-soft px-1 text-warning-soft-foreground')}>
          <WeekPunch punch={punchIn} /> – {fact === 'Open' ? <OpenFactText fact={fact} /> : <WeekPunch punch={punchOut} />}
          {late && <span className="sr-only">Late</span>}
        </span>
      )}
      {fact === 'No In yet' && <OpenFactText fact={fact} />}
      {code !== null && <ShiftStatusBadge status={code} />}
      {!punched && fact === null && code === null && <Dash />}
    </span>
  );
}

/**
 * Ô một ngày của một người ở Week: nút mở panel, tên là người và ngày, mô tả là hai ca (kể cả chữ "Late") để trình đọc màn
 * hình đọc được. Ngày chưa tới mà chưa có mốc hay mã ca thì ô trống, không phải nút: không có gì để mở.
 */
function WeekCell({
  row,
  day,
  holiday,
  now,
  className,
  onOpen,
}: {
  row: AttendanceTableRowDto;
  day: InScopeDay;
  holiday: boolean;
  now: Now;
  className?: string;
  onOpen: (date: string, personnelId: string) => void;
}) {
  const contentId = useId();
  const statuses = SHIFTS.map((shift) => statusOf(day, shift, holiday));
  const blank = statuses.every((s) => s === null) && Object.values(day.punches).every((p) => p.time === null);
  if (day.date > now.date && blank) return <td className={cn(CELL, className)} />;
  return (
    <td className={cn(CELL, 'p-1', className)}>
      <button
        type="button"
        aria-label={`${personLabel(row)}, ${formatLongDate(day.date)}`}
        aria-describedby={contentId}
        onClick={() => onOpen(day.date, row.personnelId)}
        className="flex w-full cursor-pointer flex-col rounded-sm px-2 py-1 text-left outline-none hover:ring-1 hover:ring-input focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span id={contentId} className="flex flex-col gap-1">
          {SHIFTS.map((shift, i) => {
            const parts = SHIFT_PARTS[shift];
            const status = statuses[i] ?? null;
            return (
              <WeekShift
                key={shift}
                punchIn={day.punches[parts.in]}
                punchOut={day.punches[parts.out]}
                status={status}
                fact={openFact(day, shift, status, now)}
              />
            );
          })}
        </span>
      </button>
    </td>
  );
}

/**
 * Bảng một tuần, nhóm theo Unit: mỗi người một dòng, mỗi ngày một ô hai dòng (ca sáng, ca chiều). Ngày ngoài phạm vi của
 * Head hiện "Other Unit" và không bấm được; bấm ô khác để mở panel ngày đó của người đó. Dưới 36rem bảng vẫn cuộn ngang,
 * cột tên ghim bên trái.
 */
function WeekTable({
  table,
  groups,
  flags,
  caption,
  onOpen,
}: {
  table: AttendanceTableDto;
  groups: Group[];
  flags: Flags;
  caption: string;
  onOpen: (date: string, personnelId: string) => void;
}) {
  const now = nowFor(table.shifts);
  return (
    <TablePanel caption={caption} cueClassName="h-12">
      <thead className="sticky top-0 z-10 bg-card">
        <tr>
          <th scope="col" className={cn(HEAD, PINNED_COLUMN, 'z-20 h-12 border-b bg-card')}>
            Person
          </th>
          {table.days.map((d, i) => {
            const today = d.date === now.date;
            return (
              <th key={d.date} scope="col" aria-current={today ? 'date' : undefined} className={cn(HEAD, 'h-12 border-b', i > 0 && 'border-l')}>
                <span className={cn(today && 'text-foreground underline decoration-2 underline-offset-4')}>{weekdayLabel(d.date)}</span>
                {d.holiday && <span className="block text-[10px] normal-case">Holiday</span>}
              </th>
            );
          })}
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.unit ?? ''}>
          <UnitHeader unit={group.unit} rows={group.rows} flags={flags} span={1 + table.days.length} stickyTop="top-12" />
          {group.rows.map((row) => (
            <tr key={row.personnelId} className="group hover:bg-accent">
              <th scope="row" className={cn(CELL, NAME_CELL)}>
                <PersonName row={row} />
              </th>
              {row.days.map((day, i) =>
                day.outOfScope ? (
                  <td key={day.date} className={cn(CELL, 'text-muted-foreground', i > 0 && 'border-l')}>
                    Other Unit
                  </td>
                ) : (
                  <WeekCell
                    key={day.date}
                    row={row}
                    day={day}
                    holiday={table.days[i]?.holiday === true}
                    now={now}
                    className={cn(i > 0 && 'border-l')}
                    onOpen={onOpen}
                  />
                ),
              )}
            </tr>
          ))}
        </tbody>
      ))}
    </TablePanel>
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

/** Khoảng ngày cần tải: một ngày ở Day, Thứ 2 đến CN của tuần chứa `date` ở Week (Week chỉ hiện ngày không phải cuối tuần). */
function rangeOf(view: View, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: date };
  const from = mondayOf(date);
  return { from, to: addDays(from, 6) };
}

/**
 * Bảng Week bỏ các ngày API đánh dấu `weekend`: còn Thứ 2 đến Thứ 6 cộng Ngày làm thay trong tuần (ADR 0015).
 */
function withoutWeekends(table: AttendanceTableDto): AttendanceTableDto {
  const shown = new Set(table.days.filter((d) => d.weekend !== true).map((d) => d.date));
  return {
    ...table,
    days: table.days.filter((d) => shown.has(d.date)),
    rows: table.rows.map((r) => ({ ...r, days: r.days.filter((d) => shown.has(d.date)) })),
  };
}

/**
 * Tải lại ngầm theo tín hiệu `attendance` (bản ghi của ai đó đổi) và `today` (Ngày lễ đổi phát cho mọi người), khi tab
 * hiện lại và khi có mạng lại; chỉ gắn khi khoảng đang xem có hôm nay.
 */
function LiveReload({ reload }: { reload: () => void }) {
  useLiveReload(['attendance', 'today'], reload);
  return null;
}

/** Thanh lọc: ô tìm kiếm theo tên hoặc mã, rồi nút All và nút từng ngoại lệ có số người (ẩn loại không có ai, trừ nút đang chọn). */
function FilterBar({
  rows,
  flags,
  filter,
  onFilter,
}: {
  rows: AttendanceTableRowDto[];
  flags: Flags;
  filter: Filter;
  onFilter: (filter: Filter) => void;
}) {
  const chips = EXCEPTIONS.map((e) => ({ ...e, n: countOf(rows, flags, e.key) })).filter((c) => c.n > 0 || c.key === filter.exception);
  return (
    <div role="search" aria-label="Filter people" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="relative w-full sm:w-80">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search by name or ID"
          placeholder="Name or ID"
          value={filter.query}
          onChange={(e) => onFilter({ ...filter, query: e.target.value })}
          className="pr-10 pl-9"
        />
        {filter.query !== '' && (
          <button
            type="button"
            onClick={() => onFilter({ ...filter, query: '' })}
            aria-label="Clear search"
            className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Filter by exception"
        className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:py-0"
      >
        <FilterChip pressed={filter.exception === null} onClick={() => onFilter({ ...filter, exception: null })}>
          All {chipCount(rows.length)}
        </FilterChip>
        {chips.map((c) => (
          <FilterChip key={c.key} pressed={filter.exception === c.key} onClick={() => onFilter({ ...filter, exception: c.key })}>
            {c.label} {chipCount(c.n)}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}

/**
 * Thanh công cụ cùng khung với `ReportToolbar`: link Daily / Weekly, rồi nút lùi, ô chọn ngày, nút tiến và "Today" khi khoảng
 * đang xem không có hôm nay. Container từ 42rem thì một dòng, hẹp hơn thì hai dòng; dưới 28rem nút lùi, tiến chỉ còn
 * chevron (tên đầy đủ vẫn đọc cho trình đọc màn hình). Mọi link bỏ `person` (đóng panel).
 */
function AttendanceToolbar({ view, date, live, onDate }: { view: View; date: string; live: boolean; onDate: (date: string) => void }) {
  const [params] = useSearchParams();
  const step = view === 'day' ? 1 : 7;
  const pager = 'h-11 w-11 px-0 md:h-9 2xl:w-auto 2xl:px-3';
  /** Đường dẫn giữ tham số hiện có, đổi `patch` và bỏ `person`. */
  const href = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete('person');
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    return `?${next.toString()}`;
  };
  return (
    // Nằm trong ô actions của PageHeader: điện thoại xếp hai hàng full ngang, từ sm nằm cạnh tiêu đề.
    <div className="w-full sm:w-auto">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
        <div role="group" aria-label="Switch view" className="grid grid-cols-2 gap-1.5 sm:flex">
          <PeriodLink to={href({ view: 'day' })} current={view === 'day'}>
            <CalendarDaysIcon className="size-4" aria-hidden="true" />
            Daily
          </PeriodLink>
          <PeriodLink to={href({ view: 'week' })} current={view === 'week'}>
            <CalendarRangeIcon className="size-4" aria-hidden="true" />
            Weekly
          </PeriodLink>
        </div>
        <div className="flex items-center gap-1.5">
          <Button asChild variant="outline" className={pager}>
            <Link to={href({ date: addDays(date, -step) })}>
              <ChevronLeftIcon className="size-4" aria-hidden="true" />
              <span className="sr-only 2xl:not-sr-only">{view === 'day' ? 'Previous day' : 'Previous week'}</span>
            </Link>
          </Button>
          <DatePicker
            aria-label="Select date"
            value={date}
            onChange={(d) => d !== '' && onDate(d)}
            align="end"
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
          />
          <Button asChild variant="outline" className={pager}>
            <Link to={href({ date: addDays(date, step) })}>
              <span className="sr-only 2xl:not-sr-only">{view === 'day' ? 'Next day' : 'Next week'}</span>
              <ChevronRightIcon className="size-4" aria-hidden="true" />
            </Link>
          </Button>
          {!live && (
            <Button asChild variant="secondary" className="h-11 md:h-9">
              <Link to={href({ date: todayVn() })}>Today</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Thanh giờ một ca: rãnh là giờ ca theo cấu hình, khe mỗi giờ tròn; phần Track Cyan là từ In tới Out (ca đang mở: tới giờ
 * hiện tại), phần Signal Orange là từ đầu ca tới In khi ca Muộn. Chỉ có một mốc thì là một vạch. Mốc ngoài giờ ca nằm ở mép.
 */
function ShiftBar({
  hours,
  status,
  inAt,
  outAt,
}: {
  hours: { start: string; end: string };
  status: ShiftStatusDto | null;
  inAt: number | null;
  outAt: number | null;
}) {
  const start = minutesOf(hours.start);
  const end = minutesOf(hours.end);
  const at = (minutes: number) => (Math.min(Math.max(minutes, start), end) - start) / (end - start);
  const marks = [];
  for (let m = Math.floor(start / 60) * 60 + 60; m < end; m += 60) marks.push(m);
  const from = inAt ?? outAt;
  const to = outAt ?? inAt;
  return (
    <div className="flex items-center gap-2.5 font-mono text-xs text-muted-foreground tabular-nums">
      {hours.start}
      <div aria-hidden="true" className="relative h-2 flex-1 overflow-hidden rounded-sm bg-chart-track">
        {status === 'LATE' && inAt !== null && <span className="absolute inset-y-0 left-0 bg-warning" style={{ width: `${at(inAt) * 100}%` }} />}
        {from !== null && to !== null && (
          <span
            className="absolute inset-y-0 min-w-0.5 bg-info"
            style={{ left: `min(${at(from) * 100}%, 100% - 2px)`, width: `${Math.max(at(to) - at(from), 0) * 100}%` }}
          />
        )}
        {marks.map((m) => (
          <span key={m} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-card" style={{ left: `${at(m) * 100}%` }} />
        ))}
      </div>
      {hours.end}
    </div>
  );
}

/** Tên ca, trạng thái như trên bảng và thanh giờ: lấy từ bảng đã tải nên hiện ngay, không chờ chi tiết mốc. */
function ShiftSummary({ table, day, shift }: { table: AttendanceTableDto; day: InScopeDay; shift: ShiftName }) {
  const holiday = table.days.find((d) => d.date === day.date)?.holiday === true;
  const now = nowFor(table.shifts);
  const status = statusOf(day, shift, holiday);
  const fact = openFact(day, shift, status, now);
  const parts = SHIFT_PARTS[shift];
  return (
    <div className="flex flex-col gap-2 px-3.5 py-3">
      <dl className="flex min-h-6 items-center justify-between gap-3">
        <dt className="font-display text-[0.9375rem] font-semibold">{SHIFT_LABELS[shift]}</dt>
        <dd className="flex">
          <ShiftMark status={status} fact={fact} />
        </dd>
      </dl>
      <ShiftBar
        hours={table.shifts[parts.hours]}
        status={status}
        inAt={vnMinutes(day.punches[parts.in].time)}
        outAt={vnMinutes(day.punches[parts.out].time) ?? (fact === 'Open' ? now.minutes : null)}
      />
    </div>
  );
}

/** Lỗi khi tải 4 mốc của một người. */
function DetailError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  if (error instanceof ApiHttpError && error.status === 403) return <Forbidden message={error.message} />;
  if (error instanceof ApiHttpError && error.status === 404) {
    // Người nghỉ phép hoặc chưa bấm mốc nào: chuyện bình thường, không phải lỗi.
    return <EmptyState title="No attendance record found">This person has no attendance record on this day.</EmptyState>;
  }
  return <ErrorState onRetry={onRetry}>{error.message}</ErrorState>;
}

/** Mỗi ca một panel: tóm tắt ca từ bảng (nếu người đó có trên bảng), rồi mốc In và Out tải riêng. */
function DayDetail({ table, day, date, person }: { table: AttendanceTableDto | null; day: InScopeDay | null; date: string; person: string }) {
  const { state, retry } = useApi<AttendanceDetailDto>(`/api/attendance-detail/${date}/${encodeURIComponent(person)}`);
  return (
    <>
      {state.status === 'loading' && (
        <p role="status" className="sr-only">
          Loading
        </p>
      )}
      {(day !== null || state.status !== 'error') &&
        SHIFTS.map((shift) => (
          <div key={shift} className="divide-y rounded-md border bg-card">
            {table !== null && day !== null ? (
              <ShiftSummary table={table} day={day} shift={shift} />
            ) : (
              <p className="px-3.5 py-3 font-display text-[0.9375rem] font-semibold">{SHIFT_LABELS[shift]}</p>
            )}
            {state.status !== 'error' &&
              (['in', 'out'] as const).map((part) => {
                const slot = state.status === 'ready' ? state.data.slots.find((s) => s.slot === SHIFT_PARTS[shift][part]) : undefined;
                if (slot !== undefined) return <SlotRow key={part} slot={slot} label={part === 'in' ? 'In' : 'Out'} />;
                return (
                  <div key={part} className={SLOT_ROW}>
                    <Skeleton className="my-1.5 h-4 w-10" />
                    <Skeleton className="my-1 h-5 w-20" />
                  </div>
                );
              })}
          </div>
        ))}
      {state.status === 'error' && <DetailError error={state.error} onRetry={retry} />}
    </>
  );
}

/** Nút icon sang người trước hoặc người sau; tên người đó là tên đọc và tooltip. */
function PersonStep({
  label,
  to,
  onPerson,
  children,
}: {
  label: string;
  to: AttendanceTableRowDto | undefined;
  onPerson: (personnelId: string) => void;
  children: ReactNode;
}) {
  const name = to === undefined ? label : `${label}: ${personLabel(to)}`;
  return (
    <Button
      variant="outline"
      size="icon"
      className="size-11 md:size-8"
      disabled={to === undefined}
      aria-label={name}
      title={name}
      onClick={() => to !== undefined && onPerson(to.personnelId)}
    >
      {children}
    </Button>
  );
}

/**
 * Panel chi tiết một người một ngày. Phần đầu đứng yên: thanh sang người trước, người sau (theo thứ tự đang hiện trên bảng,
 * bỏ người mà ngày đó thuộc Unit khác) và nút đóng, rồi tên, mã · Unit · ngày. Phần dưới cuộn: mỗi ca một panel.
 */
function DetailSheet({
  table,
  order,
  date,
  person,
  onPerson,
  onClose,
}: {
  table: AttendanceTableDto | null;
  order: AttendanceTableRowDto[];
  date: string;
  person: string | null;
  onPerson: (personnelId: string) => void;
  onClose: () => void;
}) {
  const selected = table?.rows.find((r) => r.personnelId === person);
  const day = selected?.days.find((d) => d.date === date);
  const openable = order.filter((r) => r.days.some((d) => d.date === date && !d.outOfScope));
  const at = openable.findIndex((r) => r.personnelId === person);
  return (
    <Sheet open={person !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent showCloseButton={false} className="w-full gap-0 sm:max-w-lg">
        <SheetHeader className="gap-0 border-b px-4 pt-3 pb-4 sm:px-5">
          <div className="mb-3 flex items-center gap-1.5">
            {openable.length > 1 && at >= 0 && (
              <>
                <PersonStep label="Previous person" to={openable[at - 1]} onPerson={onPerson}>
                  <ChevronLeftIcon className="size-4" aria-hidden="true" />
                </PersonStep>
                <PersonStep label="Next person" to={openable[at + 1]} onPerson={onPerson}>
                  <ChevronRightIcon className="size-4" aria-hidden="true" />
                </PersonStep>
                <p className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                  {at + 1} of {openable.length}
                </p>
              </>
            )}
            <SheetClose asChild>
              <Button variant="ghost" size="icon" aria-label="Close" className="-mr-2 ml-auto size-11 md:size-8">
                <XIcon className="size-4" aria-hidden="true" />
              </Button>
            </SheetClose>
          </div>
          <SheetTitle className="text-xl leading-7">{selected?.fullName ?? person}</SheetTitle>
          <SheetDescription>
            {selected === undefined ? formatLongDate(date) : `${selected.personnelId} · ${selected.unit ?? NO_UNIT} · ${formatLongDate(date)}`}
          </SheetDescription>
        </SheetHeader>
        <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto bg-background p-4 sm:px-5">
          {person !== null && (
            <DayDetail key={`${date}:${person}`} table={table} day={day === undefined || day.outOfScope ? null : day} date={date} person={person} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Bảng mọi người trong phạm vi người xem, một ngày (Day) hoặc Thứ 2 đến Thứ 6 (Week), panel 4 mốc bên phải cho
 * `person`. Lựa chọn nằm trên URL (`?view=&date=&person=`) để chia sẻ link được; bộ lọc nằm ở trang cha nên giữ khi đổi
 * ngày.
 */
function AttendanceTable({
  view,
  date,
  person,
  filter,
  onFilter,
}: {
  view: View;
  date: string;
  person: string | null;
  filter: Filter;
  onFilter: (filter: Filter) => void;
}) {
  const [, setParams] = useSearchParams();
  const { from, to: loadTo } = rangeOf(view, date);
  const { state, retry, refresh } = useApi<AttendanceTableDto>(`/api/attendance-detail?from=${from}&to=${loadTo}`);
  const table = useMemo(
    () => (state.status !== 'ready' ? null : view === 'week' ? withoutWeekends(state.data) : state.data),
    [state, view],
  );
  // Ngày cuối đang hiện: Week là ngày cuối không phải cuối tuần (Thứ 6, hoặc Ngày làm thay), lúc chưa tải xong là Thứ 6.
  const to = view === 'day' ? from : (table?.days.at(-1)?.date ?? addDays(from, 4));
  const today = todayVn();
  const live = from <= today && today <= to;
  const flags = useMemo<Flags>(() => new Map(table?.rows.map((r) => [r.personnelId, exceptionsOf(r)])), [table]);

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
  const searched = table?.rows.filter((r) => matchesQuery(r, filter.query)) ?? [];
  const { exception } = filter;
  const shown = exception === null ? searched : searched.filter((r) => flags.get(r.personnelId)?.has(exception));
  const groups = groupByUnit(shown);
  const range = `${formatDate(from).slice(0, 5)} – ${formatDate(to)}`;
  const caption = view === 'day' ? `Attendance on ${formatLongDate(date)}` : `Attendance for the week ${range}`;

  return (
    // Từ md trang cao vừa màn hình (trừ thanh trên và lề của main) để bảng cuộn trong panel, giữ tiêu đề cột luôn thấy.
    <section className="flex flex-col md:h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-7rem)]">
      {live && <LiveReload reload={refresh} />}
      <PageHeader
        title="Attendance detail"
        description={view === 'day' ? formatLongDate(date) : `Week ${range}`}
        actions={
          <AttendanceToolbar view={view} date={date} live={view === 'day' ? date === today : live} onDate={(d) => update({ date: d, person: null })} />
        }
      />
      {state.status === 'loading' && <LoadingState variant="attendance" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {table !== null && table.rows.length === 0 && (
        <EmptyState title={view === 'day' ? 'No one to show on this day' : 'No one to show this week'} icon={<UserSearchIcon className="size-5" aria-hidden="true" />}>
          {view === 'day'
            ? `Nobody in your scope had to punch or punched on ${formatLongDate(date)}.`
            : `Nobody in your scope had to punch or punched from ${formatDate(from)} to ${formatDate(to)}.`}{' '}
          Pick another date.
        </EmptyState>
      )}
      {table !== null && table.rows.length > 0 && (
        <>
          <FilterBar rows={searched} flags={flags} filter={filter} onFilter={onFilter} />
          {shown.length === 0 && (
            <EmptyState
              title="No one matches"
              icon={<UserSearchIcon className="size-5" aria-hidden="true" />}
              action={
                <Button variant="outline" onClick={() => onFilter({ query: '', exception: null })}>
                  Clear filters
                </Button>
              }
            >
              Nobody matches the search or the selected exception. Clear the filters to see everyone.
            </EmptyState>
          )}
          {shown.length > 0 && view === 'day' && (
            <DayTable table={table} groups={groups} flags={flags} caption={caption} onOpen={(p) => update({ date, person: p })} />
          )}
          {shown.length > 0 && view === 'week' && (
            <WeekTable table={table} groups={groups} flags={flags} caption={caption} onOpen={(d, p) => update({ date: d, person: p })} />
          )}
        </>
      )}
      <DetailSheet
        table={table}
        order={groups.flatMap((g) => g.rows)}
        date={date}
        person={person}
        onPerson={(p) => update({ person: p })}
        onClose={() => update({ person: null })}
      />
    </section>
  );
}

/**
 * `/chi-tiet-cham-cong`: bảng chấm công một ngày hoặc một tuần của mọi người trong phạm vi người xem, bấm một người để
 * xem 4 mốc kèm Thiết bị bấm, chỉ xem (ADR 0007). Mặc định là Day, hôm nay. Người không có quyền thấy trang Forbidden
 * ngay, không gọi API; 403 của API vẫn ra Forbidden.
 */
export function AttendanceDetailPage() {
  const me = useMe();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<Filter>({ query: '', exception: null });
  const view: View = params.get('view') === 'week' ? 'week' : 'day';
  const date = params.get('date') ?? todayVn();
  if (!isCalendarDate(date)) return <NotFoundPage />;
  if (!me.can.seeAttendanceDetail) return <Forbidden message={ATTENDANCE_DETAIL_FORBIDDEN} />;
  // Week giữ một lượt tải cho cả tuần: bấm ô đổi `date` trong tuần không tải lại bảng.
  return (
    <AttendanceTable
      key={`${view}:${rangeOf(view, date).from}`}
      view={view}
      date={date}
      person={params.get('person')}
      filter={filter}
      onFilter={setFilter}
    />
  );
}
