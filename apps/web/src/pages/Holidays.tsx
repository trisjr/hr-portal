import type { HolidayDto } from '@hr-portal/contract';
import { CalendarDaysIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, LockIcon } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, formatLongDate, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { EMPLOYEES_FORBIDDEN } from './Employees';
import { Forbidden } from './Forbidden';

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
function RunDates({ run, open, onToggle }: { run: HolidayRun; open: boolean; onToggle: () => void }) {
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
              {!d.editable && <LockIcon aria-label="Read-only" className="size-3.5" />}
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

/** Ngày lễ của một năm. Đổi năm thì dựng lại (`key`) để không hiện dòng của năm cũ trong lúc tải. */
function HolidayYear({ year }: { year: number }) {
  const { state, retry } = useApi<HolidayDto[]>(`/api/holidays?year=${year}`);
  const [open, setOpen] = useState<Set<string>>(new Set());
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
    <DataTable
      caption="Holiday list"
      columns={['Name', 'Dates', 'Days', 'Status']}
      rowHeader
      stack
      rows={runsOf(state.data).map((run) => {
        const key = run.days[0]!.date;
        return [
          <span className="font-sans text-sm font-medium tracking-normal whitespace-normal normal-case">{run.name}</span>,
          <RunDates run={run} open={open.has(key)} onToggle={() => toggle(key)} />,
          daysLabel(run.days.length),
          <RunStatus run={run} />,
        ];
      })}
    />
  );
}

function HolidaysContent() {
  const [year, setYear] = useState(() => Number(todayVn().slice(0, 4)));
  return (
    <section>
      <PageHeader
        title="Holidays"
        description="Company-wide days off. Every shift on a holiday is marked L, including weekends inside the range."
        actions={
          <div className="flex items-center gap-1">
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
      <HolidayYear key={year} year={year} />
    </section>
  );
}

export function HolidaysPage() {
  const me = useMe();
  if (!me.isOwner && me.employee?.role !== 'Admin') return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <HolidaysContent />;
}
