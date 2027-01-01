import type { OverviewRepeatViolatorDto } from '@hr-portal/contract';

import { EmptyLine, LedgerBlock } from './Block';

const HEADING = 'Repeat violators this week';

/**
 * Khối Người vi phạm lặp lại: người có từ 2 vi phạm từ Thứ 2 tới hôm nay, kèm số vi phạm, theo thứ tự server gửi (như
 * báo cáo tuần). Không có ai là một dòng chữ.
 */
export function RepeatViolatorsBlock({ people }: { people: OverviewRepeatViolatorDto[] }) {
  return (
    <LedgerBlock id="overview-repeat-violators" heading={HEADING}>
      {people.length === 0 ? (
        <EmptyLine>No repeat violators this week</EmptyLine>
      ) : (
        <ul aria-label={HEADING} className="grid gap-x-4 gap-y-1.5 text-sm leading-normal @lg:grid-cols-2 @3xl:grid-cols-3">
          {people.map((p) => (
            <li key={p.personnelId} className="flex items-baseline gap-2">
              <span className="min-w-0">{p.fullName}</span>
              <span className="whitespace-nowrap text-muted-foreground tabular-nums">{p.count} violations</span>
            </li>
          ))}
        </ul>
      )}
    </LedgerBlock>
  );
}
