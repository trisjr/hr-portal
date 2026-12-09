import type {
  AttendanceDetailDto,
  AttendanceOverviewDto,
  AttendanceOverviewPunchDto,
  AttendanceOverviewRowDto,
  AttendanceSlotDto,
  PunchSlotDto,
  PunchTriggerDto,
  ShiftName,
} from '@hr-portal/contract';
import { MessageSquareTextIcon, UserCogIcon, UserSearchIcon } from 'lucide-react';
import { useId } from 'react';
import { useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Badge } from '@/components/ui/badge';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatLongDate, formatTime, todayVn } from '@/lib/format';
import { SHIFT_LABELS, SHIFT_STATUS_BADGES, SLOT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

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

function PunchCell({ punch }: { punch: AttendanceOverviewPunchDto }) {
  return (
    <TableCell>
      {punch.time !== null && (
        <span className="inline-flex items-center gap-1 font-mono">
          {formatTime(punch.time)}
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
        </span>
      )}
    </TableCell>
  );
}

/** Bảng một ngày: mỗi người một dòng, bấm dòng để mở panel chi tiết. Cột tên dính bên trái khi cuộn ngang. */
function DayTable({ rows, onOpen }: { rows: AttendanceOverviewRowDto[]; onOpen: (personnelId: string) => void }) {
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
                  <span className="flex flex-col whitespace-normal sm:hidden">
                    <span className="font-mono text-xs text-muted-foreground">{row.personnelId}</span>
                    <span>{row.shortName ?? row.fullName}</span>
                  </span>
                  <span className="hidden sm:inline">{row.label}</span>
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
                      <TableCell key={s}>{status !== null && <Badge variant={SHIFT_STATUS_BADGES[status].variant}>{SHIFT_STATUS_BADGES[status].text}</Badge>}</TableCell>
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

/**
 * Bảng mọi người trong phạm vi người xem cho ngày `date`, panel 4 mốc bên phải cho `person`. Lựa chọn nằm trên URL
 * (`?date=&person=`) để chia sẻ link được.
 */
function DayOverview({ date, person }: { date: string; person: string | null }) {
  const [, setParams] = useSearchParams();
  const { state, retry } = useApi<AttendanceOverviewDto>(`/api/attendance-detail?from=${date}&to=${date}`);
  const dateId = useId();

  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  const rows = state.status === 'ready' ? state.data.rows : null;
  const label = rows?.find((r) => r.personnelId === person)?.label ?? person;

  return (
    <section>
      <PageHeader title="Attendance detail" description="Everyone's punches for the day. Select a person to see the source, note and device of each punch." />
      <div className="mb-6 flex items-center gap-3">
        <label htmlFor={dateId} className="shrink-0 text-sm font-medium">
          Date
        </label>
        <DatePicker id={dateId} value={date} onChange={(d) => d !== '' && setParams({ date: d })} />
      </div>
      {state.status === 'loading' && <LoadingState />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {rows !== null && rows.length === 0 && (
        <EmptyState title="No one to show on this day" icon={<UserSearchIcon className="size-5" aria-hidden="true" />}>
          Nobody in your scope had to punch or punched on {formatLongDate(date)}. Pick another date.
        </EmptyState>
      )}
      {rows !== null && rows.length > 0 && <DayTable rows={rows} onOpen={(p) => setParams({ date, person: p })} />}
      <Sheet open={person !== null} onOpenChange={(open) => !open && setParams({ date })}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{label}</SheetTitle>
            <SheetDescription>{formatLongDate(date)}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">{person !== null && <DayDetail key={person} date={date} person={person} />}</div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

/**
 * `/chi-tiet-cham-cong`: bảng chấm công một ngày của mọi người trong phạm vi người xem, bấm một người để xem 4 mốc kèm
 * Thiết bị bấm, chỉ xem (ADR 0007). Ngày mặc định là hôm nay. Người không có quyền nhận 403 từ API và thấy trang Forbidden.
 */
export function AttendanceDetailPage() {
  const [params] = useSearchParams();
  const date = params.get('date') ?? todayVn();
  if (!DATE.test(date)) return <NotFoundPage />;
  return <DayOverview key={date} date={date} person={params.get('person')} />;
}
