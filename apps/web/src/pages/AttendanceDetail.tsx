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
import { Fragment, useId, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OverflowCue, PINNED_COLUMN, PINNED_COLUMN_CAP, useOverflowCue } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDate, formatLongDate, formatTime, todayVn, vnMinutes } from '@/lib/format';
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
  Sáng: { in: 'inMorning', out: 'outMorning', hours: 'morning' },
  Chiều: { in: 'inAfternoon', out: 'outAfternoon', hours: 'afternoon' },
};

/** Trạng thái một ca; Ngày lễ chưa có mã ca là L, trừ ngày người đó chưa vào làm hoặc đã nghỉ việc. */
function statusOf(day: InScopeDay, shift: ShiftName, holiday: boolean): ShiftStatusDto | null {
  return day.shiftStatus[shift] ?? (holiday && day.employed ? 'Nghỉ lễ (L)' : null);
}

/** Hôm nay, phút hiện tại theo giờ VN và phút bắt đầu từng ca theo cấu hình. */
interface Now {
  date: string;
  minutes: number;
  starts: Record<ShiftName, number>;
}

function nowFor(shifts: AttendanceTableDto['shifts']): Now {
  const minutesOf = (hhmm: string) => {
    const [h = 0, m = 0] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  return {
    date: todayVn(),
    minutes: vnMinutes(new Date().toISOString()) ?? 0,
    starts: { Sáng: minutesOf(shifts.morning.start), Chiều: minutesOf(shifts.afternoon.start) },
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

/** Nhóm dòng theo Unit: theo tên Unit, nhóm không thuộc Unit nào xếp cuối; trong nhóm giữ thứ tự mã nhân viên API trả về. */
function groupByUnit(rows: AttendanceTableRowDto[]): { unit: string | null; rows: AttendanceTableRowDto[] }[] {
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

/** Ô tiêu đề cột: Label Muted Gray, chữ nằm đáy ô để hai tầng tiêu đề thẳng hàng. */
const HEAD = 'label-caps px-3 pb-2 text-left align-bottom whitespace-nowrap text-muted-foreground';
/** Ô thân bảng, dòng ngăn Hairline. */
const CELL = 'border-b px-3 py-2 align-middle whitespace-nowrap';
/** Cột tên (tiêu đề dòng) dính trái, nền đặc để che phần cuộn ngang, đổi nền theo dòng khi hover. */
const NAME_CELL = cn(PINNED_COLUMN, 'z-[1] bg-card text-left font-normal group-hover:bg-accent');

/**
 * Panel cuộn của bảng (DESIGN.md "Bảng dày kiểu bảng event"). Vùng cuộn cả hai chiều để tiêu đề cột dính trên và cột tên
 * dính trái; từ `md` panel cao tối đa phần còn lại của màn hình. `cueClassName` cho ô chevron cao bằng phần đầu bảng.
 */
function TablePanel({ caption, cueClassName, children }: { caption: string; cueClassName: string; children: ReactNode }) {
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
        <table className="w-full min-w-max border-separate border-spacing-0 text-sm tabular-nums [&_tbody:last-child>tr:last-child>*]:border-b-0">
          <caption className="sr-only">{caption}</caption>
          {children}
        </table>
      </div>
      <OverflowCue className={cueClassName} />
    </div>
  );
}

/**
 * Dòng tiêu đề nhóm Unit trải hết bề ngang bảng. Khi cuộn dọc nó dính ngay dưới tiêu đề cột (`stickyTop` bằng chiều cao
 * phần đầu bảng) tới khi nhóm sau đẩy lên, nên luôn biết dòng đang xem thuộc Unit nào; tên Unit dính trái khi cuộn ngang.
 */
function UnitHeader({ unit, span, stickyTop }: { unit: string | null; span: number; stickyTop: string }) {
  return (
    <tr>
      <th scope="rowgroup" colSpan={span} className={cn('label-caps sticky z-[2] border-b bg-muted px-3 py-1.5 text-left text-label', stickyTop)}>
        <span className="sticky left-3 inline-block">{unit ?? NO_UNIT}</span>
      </th>
    </tr>
  );
}

/**
 * Mã nhân viên mờ rồi tên (Unit đã là tiêu đề nhóm). Bảng hẹp dưới 36rem xếp mã trên Tên ngắn (không có thì họ tên), rộng
 * tối đa 8rem và tên dài xuống dòng, để còn chỗ cho các cột giờ.
 */
function PersonName({ row }: { row: AttendanceTableRowDto }) {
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

/** Ô một mốc ở Day: giờ kèm dấu chấm hộ, ghi chú mốc; chưa bấm thì "—". */
function PunchCell({ punch, className }: { punch: AttendanceTablePunchDto; className?: string }) {
  return (
    <td className={cn(CELL, className)}>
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

/**
 * Bảng một ngày, nhóm theo Unit: mỗi người một dòng, cột gom theo ca (In, Out, Status) dưới tiêu đề ca kèm giờ ca. Bấm
 * dòng để mở panel chi tiết.
 */
function DayTable({ table, caption, onOpen }: { table: AttendanceTableDto; caption: string; onOpen: (personnelId: string) => void }) {
  const now = nowFor(table.shifts);
  const holiday = table.days[0]?.holiday === true;
  return (
    <TablePanel caption={caption} cueClassName="h-16">
      <thead className="sticky top-0 z-10 bg-card">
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
      {groupByUnit(table.rows).map((group) => (
        <tbody key={group.unit ?? ''}>
          <UnitHeader unit={group.unit} span={1 + SHIFTS.length * DAY_COLUMNS.length} stickyTop="top-16" />
          {group.rows.map((row) => {
            const day = row.days[0];
            return (
              <tr key={row.personnelId} className="group cursor-pointer hover:bg-accent" onClick={() => onOpen(row.personnelId)}>
                <th scope="row" className={cn(CELL, NAME_CELL)}>
                  <button type="button" aria-label={personLabel(row)} className="text-left outline-none focus-visible:underline">
                    <PersonName row={row} />
                  </button>
                </th>
                {day === undefined || day.outOfScope ? (
                  <td colSpan={SHIFTS.length * DAY_COLUMNS.length} className={cn(CELL, 'text-muted-foreground')}>
                    Other Unit
                  </td>
                ) : (
                  SHIFTS.map((shift, i) => {
                    const parts = SHIFT_PARTS[shift];
                    const status = statusOf(day, shift, holiday);
                    return (
                      <Fragment key={shift}>
                        <PunchCell punch={day.punches[parts.in]} className={cn(i > 0 && 'border-l')} />
                        <PunchCell punch={day.punches[parts.out]} />
                        <td className={CELL}>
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
 * `in – Open`, chưa có In mà đã tới giờ ca thì `No In yet`.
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
  const late = status === 'Muộn';
  const code = status !== 'Đúng giờ' && !late ? status : null;
  return (
    <span className="flex min-h-5 items-center gap-1.5">
      {(punchIn.time !== null || punchOut.time !== null) && (
        <span className={cn('flex w-fit items-center gap-1 rounded-sm font-mono', late && 'bg-warning-soft px-1 text-warning-soft-foreground')}>
          <WeekPunch punch={punchIn} /> – {fact === 'Open' ? <OpenFactText fact={fact} /> : <WeekPunch punch={punchOut} />}
          {late && <span className="sr-only">Late</span>}
        </span>
      )}
      {fact === 'No In yet' && <OpenFactText fact={fact} />}
      {code !== null && <ShiftStatusBadge status={code} />}
    </span>
  );
}

/**
 * Ô một ngày của một người ở Week: nút mở panel, tên là người và ngày, mô tả là hai ca (kể cả chữ "Late") để trình đọc màn
 * hình đọc được.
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
          {SHIFTS.map((shift) => {
            const parts = SHIFT_PARTS[shift];
            const status = statusOf(day, shift, holiday);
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
 * Head hiện "Other Unit" và không bấm được; bấm ô khác để mở panel ngày đó của người đó.
 */
function WeekTable({
  table,
  caption,
  onOpen,
}: {
  table: AttendanceTableDto;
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
      {groupByUnit(table.rows).map((group) => (
        <tbody key={group.unit ?? ''}>
          <UnitHeader unit={group.unit} span={1 + table.days.length} stickyTop="top-12" />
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
  const selected = table?.rows.find((r) => r.personnelId === person);
  const caption = view === 'day' ? `Attendance on ${formatLongDate(date)}` : `Attendance for the week ${formatDate(from).slice(0, 5)} – ${formatDate(to)}`;

  return (
    // Từ md trang cao vừa màn hình (trừ thanh trên và lề của main) để bảng cuộn trong panel, giữ tiêu đề cột luôn thấy.
    <section className="flex flex-col md:h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-7rem)]">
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
        <DayTable table={table} caption={caption} onOpen={(p) => update({ date, person: p })} />
      )}
      {table !== null && table.rows.length > 0 && view === 'week' && (
        <WeekTable table={table} caption={caption} onOpen={(d, p) => update({ date: d, person: p })} />
      )}
      <Sheet open={person !== null} onOpenChange={(open) => !open && update({ person: null })}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{selected?.fullName ?? person}</SheetTitle>
            <SheetDescription>
              {selected === undefined
                ? formatLongDate(date)
                : `${selected.personnelId} · ${selected.unit ?? NO_UNIT} · ${formatLongDate(date)}`}
            </SheetDescription>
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
