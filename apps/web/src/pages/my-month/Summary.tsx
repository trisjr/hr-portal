import type { MyMonthDto, MyMonthSummaryDto } from '@hr-portal/contract';
import { useId } from 'react';

import { Badge } from '@/components/ui/badge';
import { formatDateTime, plural } from '@/lib/format';
import { SHIFT_STATUS_BADGES } from '@/lib/labels';
import { cn } from '@/lib/utils';

/** Mã ngoài `X`, theo thứ tự cột của bảng công. */
const OTHER_CODES = ['P', 'Ô', 'KL', 'L', 'Ro'] as const;

const CELL = 'flex flex-col gap-1 bg-card px-3.5 py-3.5';
const LABEL = 'text-[13px] leading-5 text-subtle-foreground';
const DETAIL = 'text-[13px] leading-5 text-muted-foreground tabular-nums';
/** Đứng sau cỡ chữ trong `cn`: cỡ chữ đứng sau thì `leading-none` bị bỏ. */
const NUMBER = 'font-display leading-none font-semibold tabular-nums';

/** Một số của tháng: tên, số, rồi điều cần biết thêm về nó. Số 0 lùi về Muted như số đếm của Overview. */
function Figure({ label, value, detail }: { label: string; value: number; detail: string | null }) {
  return (
    <div className={CELL}>
      <dt className={LABEL}>{label}</dt>
      <dd className={cn('text-2xl', NUMBER, value === 0 && 'text-muted-foreground')}>{value}</dd>
      {detail !== null && <dd className={DETAIL}>{detail}</dd>}
    </div>
  );
}

/** Số công đi làm là số chính; ca chờ đứng ngay cạnh, các mã khác ở dưới, chỉ mã khác 0. */
function DaysWorked({ summary }: { summary: MyMonthSummaryDto }) {
  const codes = OTHER_CODES.filter((code) => summary.workdays[code] > 0);
  return (
    <div className={cn(CELL, 'col-span-2')}>
      <dt className={LABEL}>Days worked</dt>
      <dd className="flex flex-wrap items-baseline gap-x-2.5">
        <span className={cn('text-[2.5rem]', NUMBER)}>{summary.workdays.X}</span>
        {summary.pendingShifts > 0 && <span className="text-sm text-subtle-foreground tabular-nums"> {plural(summary.pendingShifts, 'pending shift')}</span>}
      </dd>
      {codes.length > 0 && (
        <dd>
          <ul aria-label="Other codes" className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
            {codes.map((code) => (
              <li key={code} className="flex items-center gap-1.5 text-sm tabular-nums">
                <Badge variant={SHIFT_STATUS_BADGES[code].variant}>{code}</Badge> {summary.workdays[code]}
              </li>
            ))}
          </ul>
        </dd>
      )}
    </div>
  );
}

/** Ân hạn tuần này bằng chữ: còn dùng được vào việc gì, hoặc khi nào có lại. */
const GRACE: Record<NonNullable<MyMonthSummaryDto['weeklyGrace']>, { text: string; detail?: string }> = {
  AVAILABLE: { text: 'Available', detail: 'Make up one late check-in under 30 minutes' },
  WAITING: { text: 'Waiting for Admin' },
  USED: { text: 'Used', detail: 'Available again next week' },
};

/** Số của tháng, đúng như bảng công của HR. Trả lời: tới giờ được bao nhiêu công, và bị trừ bao nhiêu. */
export function SummaryBlock({ summary, closed, closesAt }: { summary: MyMonthSummaryDto } & Pick<MyMonthDto, 'closed' | 'closesAt'>) {
  const headingId = useId();
  const grace = summary.weeklyGrace === null ? null : GRACE[summary.weeklyGrace];
  return (
    <section aria-labelledby={headingId} className="@container mb-3 overflow-hidden rounded-md border bg-card sm:mb-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2.5">
        <h2 id={headingId} className="text-[0.9375rem] leading-snug">
          Month summary
        </h2>
        {!closed && (
          <>
            <Badge variant="outline">Provisional</Badge>
            <p className="text-[13px] leading-5 text-muted-foreground tabular-nums">Can change until {formatDateTime(closesAt)}</p>
          </>
        )}
      </div>
      {/* Khe 1px trên nền Hairline là đường chia giữa các ô, ở mọi bề rộng. */}
      <dl className={cn('grid grid-cols-2 gap-px border-t bg-border', grace === null ? '@3xl:grid-cols-4' : '@3xl:grid-cols-5')}>
        <DaysWorked summary={summary} />
        <Figure
          label="Minutes counted"
          value={summary.monthlyShortfall}
          detail={summary.minutesToNextDeduction === null ? null : `${summary.minutesToNextDeduction} min left until the next deduction`}
        />
        <Figure label="Days deducted" value={summary.monthlyDeduction} detail={summary.monthlyDeduction === 0 ? null : 'Not taken off days worked'} />
        {grace !== null && (
          <div className={cn(CELL, 'col-span-2 @3xl:col-span-1')}>
            <dt className={LABEL}>Grace this week</dt>
            <dd className="leading-6 font-medium">{grace.text}</dd>
            {grace.detail !== undefined && <dd className={DETAIL}>{grace.detail}</dd>}
          </div>
        )}
      </dl>
    </section>
  );
}
