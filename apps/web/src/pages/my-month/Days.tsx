import type { MyMonthDayDto, MyMonthPunchDto, MyMonthShiftDto, ShiftName } from '@hr-portal/contract';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import MessageSquareTextIcon from '~icons/solar/chat-square-line-linear';
import { Fragment, useId, useState, type ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/states';
import { useWide } from '@/hooks/use-wide';
import { addDays, formatMonth, formatShortDate, formatShortDay, formatTime, isoWeekOf, mondayOf } from '@/lib/format';
import { SHIFT_LABELS, SHIFT_STATUS_BADGES } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { DecisionList, DecisionMark } from './Decisions';

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

interface Week {
  /** `W50 · 07/12 – 13/12`: cả tuần ISO, kể cả phần thuộc tháng khác. */
  label: string;
  days: MyMonthDayDto[];
}

/** Gom `days` (mới nhất trước) theo tuần ISO, giữ thứ tự. */
function weeksOf(days: MyMonthDayDto[]): Week[] {
  const weeks: Week[] = [];
  for (const day of days) {
    const monday = mondayOf(day.date);
    const label = `${isoWeekOf(day.date).slice(5)} · ${formatShortDate(monday)} – ${formatShortDate(addDays(monday, 6))}`;
    const last = weeks.at(-1);
    if (last?.label === label) last.days.push(day);
    else weeks.push({ label, days: [day] });
  }
  return weeks;
}

/** Phút muộn và về sớm của cả ngày, trước khi trừ Ân hạn, Làm bù và ca Ro. */
const measuredMinutes = ({ shifts }: MyMonthDayDto) => SHIFTS.reduce((sum, s) => sum + shifts[s].lateMinutes + shifts[s].earlyMinutes, 0);

/** Mã của ca như bảng công; ca chưa có mã ghi bằng chữ "Pending". */
function CodeMark({ code }: { code: MyMonthShiftDto['code'] }) {
  if (code === 'X') return <Badge variant="quiet">X</Badge>;
  if (code === 'PENDING') return <Badge variant="outline">Pending</Badge>;
  return <Badge variant={SHIFT_STATUS_BADGES[code].variant}>{code}</Badge>;
}

/** Số phút muộn hoặc về sớm; 0 thì không có gì. */
function Minutes({ value, kind }: { value: number; kind: 'late' | 'early' }) {
  if (value === 0) return null;
  return <span className="block text-[13px] leading-5 text-warning tabular-nums">{`${value} min ${kind}`}</span>;
}

/** Giờ của mốc; chưa có thì "—". */
function PunchTime({ punch }: { punch: MyMonthPunchDto }) {
  if (punch.time === null) return <span className="text-muted-foreground">—</span>;
  return (
    <time dateTime={punch.time} className="font-mono text-sm tabular-nums">
      {formatTime(punch.time)}
    </time>
  );
}

/** Điều cần biết thêm về mốc: Admin ghi hộ, ghi chú mốc của chính người đó. */
function PunchExtras({ punch }: { punch: MyMonthPunchDto }) {
  return (
    <>
      {punch.proxyPunch && <p className="text-[13px] leading-5 text-muted-foreground">Recorded by Admin</p>}
      {punch.note !== null && (
        <p className="flex gap-1.5 text-[13px] leading-5">
          <MessageSquareTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 break-words whitespace-pre-line">
            <span className="sr-only">Note: </span>
            {punch.note}
          </span>
        </p>
      )}
    </>
  );
}

/** `clip` chứ không `hidden`: vẫn bo góc nhưng không thành vùng cuộn, nên đầu bảng bên trong dính được theo trang. */
const PANEL = 'overflow-clip rounded-md border bg-card';
const WEEK_LABEL = 'label-caps bg-muted px-3.5 py-2 text-left text-label';
const HEAD = 'label-caps px-3 py-2 text-left whitespace-nowrap text-muted-foreground';
const CELL = 'border-t px-3 py-2.5 align-top';

/**
 * Từ `lg`: mỗi ngày một dòng bảng có sẵn 4 mốc, phút muộn nằm dưới mốc In, phút về sớm dưới mốc Out. Cuộn trang thì đầu
 * bảng dính ngay dưới thanh trên cùng (cao `3.5rem`). Viền tách theo ô để đường kẻ của đầu bảng đi theo nó.
 */
function DaysTable({ weeks }: { weeks: Week[] }) {
  return (
    <div className={PANEL}>
      <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Attendance by day, newest first</caption>
        <colgroup>
          <col className="w-28" />
          {SHIFTS.map((shift) => (
            <Fragment key={shift}>
              <col />
              <col />
              <col className="w-24" />
            </Fragment>
          ))}
          <col className="w-22" />
        </colgroup>
        <thead className="sticky top-14 z-10 bg-card">
          <tr>
            <th rowSpan={2} scope="col" className={cn(HEAD, 'border-b pl-3.5 align-bottom')}>
              Day
            </th>
            {SHIFTS.map((shift) => (
              <th key={shift} colSpan={3} scope="colgroup" className={cn(HEAD, 'border-l pb-0 text-label')}>
                {SHIFT_LABELS[shift]}
              </th>
            ))}
            <th rowSpan={2} scope="col" className={cn(HEAD, 'border-b border-l pr-3.5 text-right align-bottom')}>
              Counted
            </th>
          </tr>
          <tr>
            {SHIFTS.map((shift) =>
              ['In', 'Out', 'Code'].map((label, i) => (
                <th key={`${shift}-${label}`} scope="col" className={cn(HEAD, 'border-b', i === 0 && 'border-l')}>
                  {label}
                </th>
              )),
            )}
          </tr>
        </thead>
        {weeks.map((week, i) => (
          <tbody key={week.label}>
            <tr>
              <th colSpan={8} scope="rowgroup" className={cn(WEEK_LABEL, i > 0 && 'border-t')}>
                {week.label}
              </th>
            </tr>
            {week.days.map((day) => {
              // Điều Admin đã quyết nằm ở một dòng thứ hai của cùng ngày, chỉ khi có.
              const rows = day.decisions.length > 0 ? 2 : 1;
              return (
                <Fragment key={day.date}>
                  <tr>
                    <th scope="row" rowSpan={rows} className={cn(CELL, 'pl-3.5 text-left font-medium whitespace-nowrap tabular-nums')}>
                      {formatShortDay(day.date)}
                    </th>
                    {SHIFTS.map((name) => {
                      const shift = day.shifts[name];
                      return (
                        <Fragment key={name}>
                          <td className={cn(CELL, 'border-l pr-1')}>
                            <PunchTime punch={shift.in} />
                            <Minutes value={shift.lateMinutes} kind="late" />
                            <PunchExtras punch={shift.in} />
                          </td>
                          <td className={cn(CELL, 'pr-1')}>
                            <PunchTime punch={shift.out} />
                            <Minutes value={shift.earlyMinutes} kind="early" />
                            <PunchExtras punch={shift.out} />
                          </td>
                          <td className={CELL}>
                            <CodeMark code={shift.code} />
                          </td>
                        </Fragment>
                      );
                    })}
                    <td rowSpan={rows} className={cn(CELL, 'border-l pr-3.5 text-right tabular-nums')}>
                      {measuredMinutes(day) > 0 && `${day.shortfallMinutes} min`}
                    </td>
                  </tr>
                  {rows === 2 && (
                    <tr>
                      <td colSpan={6} className="border-l px-3 pb-2.5">
                        <DecisionList day={day} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function SlotLine({ label, punch }: { label: string; punch: MyMonthPunchDto }) {
  return (
    <li className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-2 py-1.5">
      <span className="text-[13px] leading-5 text-subtle-foreground">{label}</span>
      <div className="min-w-0 leading-5">
        <PunchTime punch={punch} />
        <PunchExtras punch={punch} />
      </div>
    </li>
  );
}

/** Lưới của một dòng ngày trên điện thoại, dùng chung với đầu cột để mã thẳng cột ca. */
const ROW_GRID = 'grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)_1rem] gap-x-2 px-3.5';

/**
 * Một ngày trên điện thoại: một dòng có ngày, mã từng ca và phút của ca đó; bấm để mở 4 mốc và điều Admin đã quyết. Số phút
 * tính nằm dưới ngày, chỉ khi khác tổng phút muộn và về sớm.
 */
function DayRow({ day }: { day: MyMonthDayDto }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const date = formatShortDay(day.date);
  return (
    <li className="border-t">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          ROW_GRID,
          'min-h-11 w-full cursor-pointer grid-rows-[auto_1fr] py-2.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        )}
      >
        {/* Các `{' '}` để tên đọc của nút không dính chữ; lưới bỏ qua khoảng trắng giữa các ô. */}
        <span className="leading-6 font-medium tabular-nums">
          {date}
          <DecisionMark decisions={day.decisions} />
        </span>{' '}
        {SHIFTS.map((name) => {
          const shift = day.shifts[name];
          return (
            <Fragment key={name}>
              <span className="row-span-2 leading-6">
                <span className="sr-only">{SHIFT_LABELS[name]}</span> <CodeMark code={shift.code} /> <Minutes value={shift.lateMinutes} kind="late" />{' '}
                <Minutes value={shift.earlyMinutes} kind="early" />
              </span>{' '}
            </Fragment>
          );
        })}
        <ChevronDownIcon aria-hidden="true" className={cn('row-span-2 mt-1 size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
        {day.shortfallMinutes !== measuredMinutes(day) && (
          <span className="col-start-1 row-start-2 text-[13px] leading-5 text-muted-foreground tabular-nums">{day.shortfallMinutes} min counted</span>
        )}
      </button>
      {open && (
        <div id={detailsId} className="divide-y divide-dashed border-t border-dashed bg-muted/50 px-3.5">
          <ul aria-label={`Punches on ${date}`} className="py-1.5">
            {SHIFTS.map((name) => (
              <Fragment key={name}>
                <SlotLine label={`${SHIFT_LABELS[name]} In`} punch={day.shifts[name].in} />
                <SlotLine label={`${SHIFT_LABELS[name]} Out`} punch={day.shifts[name].out} />
              </Fragment>
            ))}
          </ul>
          <DecisionList day={day} className="py-1.5" />
        </div>
      )}
    </li>
  );
}

function WeekSection({ label, children }: { label: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className={cn(WEEK_LABEL, 'border-t')}>
        {label}
      </h2>
      <ul className="list-none">{children}</ul>
    </section>
  );
}

/** Dưới `lg`: mỗi ngày một dòng mở ra được. */
function DaysList({ weeks }: { weeks: Week[] }) {
  return (
    <div className={PANEL}>
      {/* Mỗi dòng đã có tên ca cho trình đọc màn hình. */}
      <div aria-hidden="true" className={cn(ROW_GRID, 'label-caps py-2 text-muted-foreground')}>
        <span>Day</span>
        {SHIFTS.map((name) => (
          <span key={name}>{SHIFT_LABELS[name]}</span>
        ))}
      </div>
      {weeks.map((week) => (
        <WeekSection key={week.label} label={week.label}>
          {week.days.map((day) => (
            <DayRow key={day.date} day={day} />
          ))}
        </WeekSection>
      ))}
    </div>
  );
}

/** Các ngày của tháng, mới nhất trước, nhóm theo tuần. Trả lời: ngày đó bảng công ghi gì, và vì sao. */
export function DaysBlock({ month, days }: { month: string; days: MyMonthDayDto[] }) {
  const wide = useWide();
  if (days.length === 0) return <EmptyState title={`No attendance in ${formatMonth(month)}`}>HR's timesheet has no days for you in this month.</EmptyState>;
  const weeks = weeksOf(days);
  return wide ? <DaysTable weeks={weeks} /> : <DaysList weeks={weeks} />;
}
