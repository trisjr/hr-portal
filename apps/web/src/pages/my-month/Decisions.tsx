import type { MyMonthDayDto, MyMonthDecisionDto } from '@hr-portal/contract';
import ClipboardCheckIcon from '~icons/solar/clipboard-check-linear';

import { Badge } from '@/components/ui/badge';
import { formatShortDay } from '@/lib/format';
import { SHIFT_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';

/** Chữ và màu của từng kết quả; `detail` nói thêm điều badge chưa nói. */
const RESULTS: Record<
  MyMonthDecisionDto['result'],
  { text: string; variant: 'outline' | 'success' | 'info' | 'destructive'; detail?: string }
> = {
  GRACE_WAITING: { text: 'Waiting for Admin', variant: 'outline', detail: 'Grace request' },
  GRACE_APPROVED: { text: 'Grace approved', variant: 'success' },
  GRACE_REJECTED: { text: 'Grace rejected', variant: 'destructive' },
  LEAVE_P: { text: 'Leave (P)', variant: 'info' },
  LEAVE_KL: { text: 'Unpaid leave (KL)', variant: 'info' },
  ABSENT_UNEXCUSED: { text: 'Unexcused absence', variant: 'destructive' },
  TIME_RULE_BREACH: { text: 'Time-rule breach', variant: 'destructive' },
  NO_LOGWORK: { text: 'Missing logwork', variant: 'destructive', detail: 'Rejected by Admin' },
};

/** Dấu trên dòng ngày chưa mở: bên trong có điều Admin đã quyết. Trình đọc màn hình đọc luôn kết quả. */
export function DecisionMark({ decisions }: { decisions: MyMonthDecisionDto[] }) {
  if (decisions.length === 0) return null;
  return (
    <>
      <ClipboardCheckIcon aria-hidden="true" className="ml-1 inline size-3.5 align-[-0.125rem] text-muted-foreground" />{' '}
      <span className="sr-only">{decisions.map((d) => RESULTS[d.result].text).join(', ')}</span>
    </>
  );
}

/** Điều Admin đã quyết về một ngày, mỗi điều một dòng: ca, kết quả, ghi chú từ chối nếu có. */
export function DecisionList({ day, className }: { day: MyMonthDayDto; className?: string }) {
  if (day.decisions.length === 0) return null;
  return (
    <ul aria-label={`Admin decisions on ${formatShortDay(day.date)}`} className={cn('list-none text-[13px] leading-5', className)}>
      {day.decisions.map(({ result, shift, note }) => {
        const { text, variant, detail } = RESULTS[result];
        return (
          <li
            key={`${result}-${shift}`}
            className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-x-2 py-1.5 lg:grid-cols-[4.5rem_minmax(0,1fr)] lg:py-0.5"
          >
            <span className="text-subtle-foreground">{shift === null ? 'Full day' : SHIFT_LABELS[shift]}</span>{' '}
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <Badge variant={variant}>{text}</Badge>{' '}
              {detail !== undefined && <span className="text-muted-foreground">{detail}</span>}{' '}
              {note !== null && (
                <p className="min-w-0 break-words whitespace-pre-line">
                  <span className="text-muted-foreground">Note from Admin:</span> {note}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
