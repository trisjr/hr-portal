import type { OverviewRepeatViolatorDto } from '@hr-portal/contract';

const HEADING = 'Repeat violators this week';

/**
 * Khối Người vi phạm lặp lại: người có từ 2 vi phạm từ Thứ 2 tới hôm nay, kèm số vi phạm, theo thứ tự server gửi (như
 * báo cáo tuần). Không có ai là một dòng chữ.
 */
export function RepeatViolatorsBlock({ people }: { people: OverviewRepeatViolatorDto[] }) {
  return (
    <section aria-labelledby="overview-repeat-violators" className="flex flex-col gap-2">
      <h2 id="overview-repeat-violators" className="label-caps text-label">
        {HEADING}
      </h2>
      {people.length === 0 ? (
        <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">No repeat violators this week</p>
      ) : (
        <ul aria-label={HEADING} className="divide-y overflow-hidden rounded-md border bg-card">
          {people.map((p) => (
            <li key={p.personnelId} className="flex items-baseline justify-between gap-3 px-3.5 py-2 text-sm">
              <span className="min-w-0 text-foreground">{p.fullName}</span>
              <span className="font-mono text-muted-foreground tabular-nums whitespace-nowrap">{p.count} violations</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
