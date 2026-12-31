import { ADMIN_ONLY } from '@hr-portal/contract';
import type { ActionResultDto, AdminTimesheetSyncDto, HolidayDto, SwapWorkdayDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import DownloadIcon from '~icons/solar/download-minimalistic-linear';
import RefreshCwIcon from '~icons/solar/refresh-linear';
import { Fragment, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api } from '@/api';
import { FormField } from '@/components/FormField';
import { ViewCard } from '@/components/ViewCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { formatDateTime, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

const BAD_MONTH = 'Month must be in MM/YYYY format, e.g. 11/2026.';

type Outcome = { round: number; result: ActionResultDto } | { round: number; error: string };

const noop = () => undefined;

/** Tháng hiện tại theo giờ VN, dạng `MM/YYYY`. */
function currentMonthLabel(): string {
  const [year, month] = todayVn().split('-');
  return `${month}/${year}`;
}

/** Tháng liền trước theo giờ VN, dạng `MM/YYYY`. */
function previousMonthLabel(): string {
  const [yStr, mStr] = todayVn().split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (month === 1) return `12/${year - 1}`;
  return `${String(month - 1).padStart(2, '0')}/${year}`;
}

/** `MM/YYYY` hoặc `M/YYYY` thành `YYYY-MM` (API không nhận chuỗi rỗng); sai dạng thì `null`. */
function toApiMonth(text: string): string | null {
  const match = /^(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (match === null) return null;
  const month = Number(match[1]);
  return month >= 1 && month <= 12 ? `${match[2]}-${String(month).padStart(2, '0')}` : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

const monthName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/**
 * Trạng thái của tháng `YYYY-MM` so với giờ chốt (GLOSSARY: Chốt tháng) và điều HR cần biết trước khi xuất. Giờ chốt là
 * 10:30 ngày 1 tháng sau, như `monthClosesAt` của API.
 */
function monthState(month: string, today: string): { label: string; tone: string; text: string } {
  const [year = 0, m = 0] = month.split('-').map(Number);
  const closesAt = `${m === 12 ? `${year + 1}-01` : `${year}-${pad(m + 1)}`}-01T10:30:00+07:00`;
  const at = formatDateTime(closesAt);
  if (month > today.slice(0, 7)) {
    return { label: 'Not started', tone: 'text-muted-foreground', text: 'This month has not started, so every shift in the file is blank.' };
  }
  if (Date.now() < Date.parse(closesAt)) {
    return {
      label: 'In progress',
      tone: 'text-foreground',
      text: `Covers every day up to today; shifts without a code yet show as Pending. The month closes on ${at}, and that file is sent to every Admin.`,
    };
  }
  return {
    label: 'Closed',
    tone: 'text-info',
    text: `Closed on ${at}. Export again if requests, leave, holidays or swap workdays changed after that. Edits made by hand in an earlier file are not included.`,
  };
}

/** Một ngày trong file: đã có mã, Ngày lễ (mã `L`), chưa tới nên để trống, hoặc cuối tuần. */
type DayKind = 'filled' | 'holiday' | 'ahead' | 'weekend';

/** Các ngày của tháng `YYYY-MM`, xét cùng thứ tự với `excelCell` của API (`export/month-rows.ts`). */
function daysOf(month: string, today: string, holidays: HolidayDto[], swapWorkdays: SwapWorkdayDto[]): DayKind[] {
  return Array.from({ length: dayCount(month) }, (_, i) => {
    const date = `${month}-${pad(i + 1)}`;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if ((weekday === 0 || weekday === 6) && !swapWorkdays.some((s) => s.date === date)) return 'weekend';
    if (date > today) return 'ahead';
    return holidays.some((h) => h.date === date) ? 'holiday' : 'filled';
  });
}

function dayCount(month: string): number {
  const [year = 0, m = 0] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

const MODULE: Record<DayKind, string> = {
  filled: 'h-5 bg-info',
  holiday: 'h-5 border border-info-border bg-info-soft',
  ahead: 'h-5 bg-chart-track',
  // Cuối tuần chỉ là một vạch, nên các tuần tách nhau như module của detector.
  weekend: 'h-0.5 self-center bg-chart-track',
};

const LEGEND: [kind: DayKind, label: string][] = [
  ['filled', 'Working days in the file'],
  ['holiday', 'Holidays, coded L'],
  ['ahead', 'Not reached yet'],
  ['weekend', 'Weekend'],
];

/**
 * Dải tháng: mỗi cột một ngày, hai hàng AM và PM, đúng các cột của sheet `Monthly_Detail`. Gạch dưới cột là hôm nay.
 * `days = null`: chưa có tháng hoặc lịch nghỉ đang tải, vẽ rãnh trống cùng cỡ để trang không nhảy.
 */
function MonthStrip({ days, length, today }: { days: DayKind[] | null; length: number; today: number | null }) {
  const cells = days ?? Array.from({ length }, (): DayKind => 'ahead');
  return (
    <div className="px-3.5 py-4" aria-busy={days === null || undefined}>
      <div
        aria-hidden="true"
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `1.75rem repeat(${cells.length}, minmax(0, 1fr))` }}
      >
        {['AM', 'PM'].map((shift) => (
          <Fragment key={shift}>
            <span className="self-center font-mono text-[11px] text-muted-foreground">{shift}</span>
            {cells.map((kind, i) => (
              <span key={i} className={cn('rounded-sm motion-safe:transition-colors motion-safe:duration-150', MODULE[kind])} />
            ))}
          </Fragment>
        ))}
        <span />
        {cells.map((_, i) => (
          <span
            key={i}
            className={cn(
              'flex justify-center border-t-2 border-transparent pt-0.5 font-mono text-[11px] leading-4 text-muted-foreground tabular-nums',
              i + 1 === today && 'border-foreground text-foreground',
            )}
          >
            {/* Panel hẹp chỉ đủ chỗ cho số đầu mỗi tuần. */}
            <span className={cn(i % 7 !== 0 && 'invisible @xl:visible')}>{i + 1}</span>
          </span>
        ))}
      </div>
      <ul className={cn('mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-subtle-foreground', days === null && 'invisible')}>
        {LEGEND.map(([kind, label]) => {
          const count = cells.filter((k) => k === kind).length;
          if (count === 0) return null;
          return (
            <li key={kind} className="flex items-baseline gap-2">
              <span aria-hidden="true" className="flex size-2.5 items-center self-center">
                <span className={cn('w-full rounded-sm', MODULE[kind], kind !== 'weekend' && 'h-full')} />
              </span>
              {label}
              <span className="font-mono text-foreground tabular-nums">{count}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Dải tháng theo lịch nghỉ của năm; đặt `key` theo năm. Không tải được lịch thì không vẽ, vì vẽ theo T2–T6 có thể sai. */
function MonthCoverage({ month, today }: { month: string; today: string }) {
  const year = month.slice(0, 4);
  const holidays = useApi<HolidayDto[]>(`/api/holidays?year=${year}`);
  const swapWorkdays = useApi<SwapWorkdayDto[]>(`/api/swap-workdays?year=${year}`);
  if (holidays.state.status === 'error' || swapWorkdays.state.status === 'error') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-4 text-sm text-muted-foreground">
        Unable to load the holiday calendar. You can still export.
        <Button
          variant="outline"
          className="h-11 md:h-9"
          onClick={() => {
            holidays.retry();
            swapWorkdays.retry();
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  return (
    <MonthStrip
      days={
        holidays.state.status === 'ready' && swapWorkdays.state.status === 'ready'
          ? daysOf(month, today, holidays.state.data, swapWorkdays.state.data)
          : null
      }
      length={dayCount(month)}
      today={today.startsWith(month) ? Number(today.slice(8)) : null}
    />
  );
}

/** Ba sheet của file, đúng tên trong `SHEET_NAMES` (`apps/api/src/export/columns.ts`). */
const SHEETS = [
  {
    name: 'Attendance_Summary',
    holds: 'One row per person: work total, days per code, late count, shortfall minutes and deducted work. Pending shifts are listed below.',
  },
  { name: 'Monthly_Detail', holds: 'One row per person, with the code of every AM and PM shift.' },
  { name: 'Adjustment_Log', holds: 'Every change made to a recorded shift, then every request of the month.' },
];

/** File của tháng đang chọn gồm gì: trạng thái chốt, dải tháng và ba sheet. `month = null`: ô tháng chưa đúng dạng. */
function FileContents({ month }: { month: string | null }) {
  const headingId = useId();
  const today = todayVn();
  const state = month === null ? null : monthState(month, today);
  return (
    <section aria-labelledby={headingId} className="@container divide-y rounded-md border bg-card">
      <div className="px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={headingId} className="text-lg leading-snug">
            {month === null ? 'No month selected' : monthName.format(new Date(`${month}-01T00:00:00Z`))}
          </h2>
          {state !== null && <p className={cn('label-caps shrink-0', state.tone)}>{state.label}</p>}
        </div>
        <p className="mt-1 min-h-10 max-w-[70ch] text-sm text-muted-foreground">
          {state === null ? 'Enter a month as MM/YYYY to see what the file covers.' : state.text}
        </p>
      </div>
      {month === null ? (
        <MonthStrip days={null} length={31} today={null} />
      ) : (
        <MonthCoverage key={month.slice(0, 4)} month={month} today={today} />
      )}
      <div className="px-3.5 py-3">
        <h3 className="label-caps text-label">Sheets in the file</h3>
        <dl className="mt-2 flex flex-col gap-3 text-sm @xl:gap-2">
          {SHEETS.map((sheet) => (
            <div key={sheet.name} className="grid gap-x-4 gap-y-0.5 @xl:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="font-mono text-[13px] leading-5">{sheet.name}</dt>
              <dd className="text-subtle-foreground">{sheet.holds}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Nút chọn nhanh một tháng: đang chọn thì viền Amber Edge, nền amber mềm như `FilterChip`. */
function MonthButton({
  label,
  month,
  pressed,
  disabled,
  onPick,
}: {
  label: string;
  month: string;
  pressed: boolean;
  disabled: boolean;
  onPick: (month: string) => void;
}) {
  return (
    <Button
      variant="outline"
      aria-pressed={pressed}
      disabled={disabled}
      className={cn(
        'h-11 flex-1 px-1.5 text-[13px] md:h-9',
        pressed &&
          'border-primary-edge bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft hover:text-primary-soft-foreground',
      )}
      onClick={() => onPick(month)}
    >
      <span>
        {label} <span className="font-mono text-xs tabular-nums">({month})</span>
      </span>
    </Button>
  );
}

function ExportForm() {
  const [month, setMonth] = useState(currentMonthLabel);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const currentLabel = currentMonthLabel();
  const prevLabel = previousMonthLabel();
  const apiMonth = toApiMonth(month);

  // Kết quả là của tháng đã xuất: đổi tháng thì bỏ, để không đọc nhầm là tháng mới đã xuất.
  const pick = (value: string) => {
    setMonth(value);
    setError(null);
    setOutcome(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (apiMonth === null) {
      setError(BAD_MONTH);
      inputRef.current?.focus();
      return;
    }
    setError(null);
    const next = round + 1;
    setRound(next);
    setOutcome(null);
    setBusy(true);
    api
      .post<ActionResultDto>('/api/admin/export', { month: apiMonth })
      .then(
        (result) => setOutcome({ round: next, result }),
        (err: unknown) => setOutcome({ round: next, error: err instanceof Error ? err.message : String(err) }),
      )
      .finally(() => setBusy(false));
  };

  const failure =
    outcome === null
      ? null
      : 'error' in outcome
        ? outcome.error
        : outcome.result.kind === 'message'
          ? outcome.result.text
          : null;
  const view = outcome !== null && 'result' in outcome && outcome.result.kind === 'view' ? outcome.result.view : null;

  return (
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 sm:gap-4 @4xl:grid-cols-[22rem_minmax(0,1fr)] @4xl:gap-8">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-md border border-primary-edge bg-card p-3.5">
          <div role="group" aria-label="Quick select" className="flex flex-wrap gap-2">
            <MonthButton label="This month" month={currentLabel} pressed={month.trim() === currentLabel} disabled={busy} onPick={pick} />
            <MonthButton label="Last month" month={prevLabel} pressed={month.trim() === prevLabel} disabled={busy} onPick={pick} />
          </div>

          <FormField label="Month (MM/YYYY)" required error={error}>
            <Input
              ref={inputRef}
              type="text"
              name="month"
              autoComplete="off"
              inputMode="numeric"
              required
              readOnly={busy}
              placeholder="MM/YYYY"
              value={month}
              onChange={(e) => pick(e.target.value)}
              className="font-mono tabular-nums"
            />
          </FormField>

          {/* Xuất xong thì bước tiếp theo là mở file: nút amber chuyển sang link đó. */}
          <Button type="submit" size="lg" variant={view === null ? 'default' : 'outline'} loading={busy} className="w-full">
            <DownloadIcon aria-hidden="true" />
            Export timesheet
          </Button>

          <div role="status" className="empty:hidden">
            {busy && <p className="text-sm text-muted-foreground">Generating…</p>}
            {outcome !== null && view !== null && (
              <ViewCard key={outcome.round} view={view} returnTo="/admin/xuat-cong" onResult={noop} />
            )}
          </div>
          {failure !== null && (
            <Alert variant="destructive">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertDescription className="min-w-0 wrap-anywhere">
                <p>{failure}</p>
              </AlertDescription>
            </Alert>
          )}
        </form>

        <FileContents month={apiMonth} />
      </div>
    </div>
  );
}

/**
 * Sync Bảng giờ sang SharePoint ngay, không chờ lượt 23:00 (ADR 0008). Server chạy nền và trả về ngay; kết quả báo vào
 * Nhóm Admin trên Teams, nên trang chỉ báo đã bắt đầu hoặc lỗi (đang có lượt sync chạy).
 */
function TimesheetSyncCard() {
  const headingId = useId();
  const [busy, setBusy] = useState(false);

  const sync = () => {
    if (busy) return;
    setBusy(true);
    api
      .post<AdminTimesheetSyncDto>('/api/admin/timesheet-sync', {})
      .then(
        () => toast.success('Timesheet sync started. The result will be posted to the Admin group on Teams.'),
        (err: unknown) => toast.error(err instanceof Error ? err.message : String(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <section aria-labelledby={headingId} className="@container mt-6 rounded-md border bg-card">
      <div className="flex flex-col items-start gap-3 p-3.5 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-8">
        <div>
          <h2 id={headingId} className="text-[0.9375rem] leading-snug">
            Sync timesheet to SharePoint
          </h2>
          <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">
            Copies punch times and worked hours, not the Excel file. Runs every day at 23:00; sync now to push changed rows from the start of last
            month to today.
          </p>
        </div>
        <Button variant="outline" loading={busy} onClick={sync} className="h-11 shrink-0 md:h-9">
          <RefreshCwIcon aria-hidden="true" />
          Sync now
        </Button>
      </div>
    </section>
  );
}

/** `/admin/xuat-cong`: chỉ Admin. FE gửi tháng tường minh `{month: 'YYYY-MM'}`; kết quả là link file hoặc câu báo lỗi. */
export function ExportPage() {
  const me = useMe();
  if (!me.can.adminRights) return <Forbidden message={ADMIN_ONLY} />;
  return (
    <section>
      <PageHeader title="Export timesheet" description="Excel file with everyone's shift codes and work totals for one month" />
      <ExportForm />
      {me.timesheetSyncEnabled === true && <TimesheetSyncCard />}
    </section>
  );
}
