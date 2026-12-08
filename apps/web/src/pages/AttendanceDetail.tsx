import type { AttendanceDetailDto, AttendanceDetailPersonDto, AttendanceSlotDto, PunchTriggerDto } from '@hr-portal/contract';
import { FingerprintIcon, UserSearchIcon } from 'lucide-react';
import { useId } from 'react';
import { useSearchParams } from 'react-router';

import { ApiHttpError } from '@/api';
import { Badge } from '@/components/ui/badge';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatLongDate, formatTime, todayVn } from '@/lib/format';
import { SLOT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { Forbidden } from './Forbidden';
import { NotFoundPage } from './NotFound';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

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

/** Bộ chọn ngày rồi người; lựa chọn nằm trên URL (`?date=&person=`) để chia sẻ link được. */
function DayPeople({ date, person }: { date: string; person: string | null }) {
  const [, setParams] = useSearchParams();
  const { state, retry } = useApi<AttendanceDetailPersonDto[]>(`/api/attendance-detail/${date}`);
  const dateId = useId();
  const personId = useId();

  if (state.status === 'error' && state.error instanceof ApiHttpError) {
    if (state.error.status === 403) return <Forbidden message={state.error.message} />;
    if (state.error.status === 404) return <NotFoundPage />;
  }
  const people = state.status === 'ready' ? state.data : null;

  return (
    <section>
      <PageHeader title="Attendance detail" description="Each punch of a day: its time, its source and the device that sent it." />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex items-center gap-3">
          <label htmlFor={dateId} className="shrink-0 text-sm font-medium">
            Date
          </label>
          <DatePicker id={dateId} value={date} onChange={(d) => d !== '' && setParams({ date: d })} />
        </div>
        {people !== null && people.length > 0 && (
          <div className="flex items-center gap-3">
            <label htmlFor={personId} className="shrink-0 text-sm font-medium">
              Person
            </label>
            <Select value={person ?? ''} onValueChange={(p) => setParams({ date, person: p })}>
              <SelectTrigger id={personId} className="w-full sm:w-80">
                <SelectValue placeholder="Select a person" />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.personnelId} value={p.personnelId}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {state.status === 'loading' && <LoadingState />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {people !== null && people.length === 0 && (
        <EmptyState title="No attendance records on this day" icon={<UserSearchIcon className="size-5" aria-hidden="true" />}>
          Nobody has an attendance record on {formatLongDate(date)}. Pick another date.
        </EmptyState>
      )}
      {people !== null && people.length > 0 && person === null && (
        <EmptyState title="Select a person" icon={<FingerprintIcon className="size-5" aria-hidden="true" />}>
          Pick a person to see their punches on {formatLongDate(date)}.
        </EmptyState>
      )}
      {people !== null && people.length > 0 && person !== null && <DayDetail key={person} date={date} person={person} />}
    </section>
  );
}

/**
 * `/chi-tiet-cham-cong`: 4 mốc của một người một ngày kèm Thiết bị bấm, chỉ xem (ADR 0007). Ngày mặc định là hôm nay.
 * Người không có quyền nhận 403 từ API và thấy trang Forbidden.
 */
export function AttendanceDetailPage() {
  const [params] = useSearchParams();
  const date = params.get('date') ?? todayVn();
  if (!DATE.test(date)) return <NotFoundPage />;
  return <DayPeople key={date} date={date} person={params.get('person')} />;
}
