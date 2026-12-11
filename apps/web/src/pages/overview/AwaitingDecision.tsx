import type { OverviewAwaitingDecisionDto, OverviewPendingCountDto } from '@hr-portal/contract';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import { Link } from 'react-router';

import { formatDate, formatDayMonth, formatTime, plural } from '@/lib/format';
import { hasAdminRights } from '@/lib/roles';
import { useMe } from '@/session';
import { Block } from './Block';

type MonthClose = NonNullable<OverviewAwaitingDecisionDto['monthClose']>;

/** "Month close 12/2026 at 10:30 01/01 · 2 absent shifts, 1 missing logwork day still undecided". */
function monthCloseLine(m: MonthClose): string {
  const absent = plural(m.absentShifts, 'absent shift');
  const logwork = plural(m.missingLogwork, 'missing logwork day');
  return `Month close ${m.month} at ${formatTime(m.closesAt)} ${formatDayMonth(m.closesAt)} · ${absent}, ${logwork} still undecided`;
}

function CountRow({ label, value }: { label: string; value: OverviewPendingCountDto }) {
  return (
    <li className="flex items-baseline justify-between gap-3 px-3.5 py-2.5 text-sm">
      <span className="text-foreground">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="font-mono text-base font-semibold text-foreground tabular-nums">{value.count}</span>
        {value.oldestWorkDate !== undefined && (
          <span className="text-xs text-muted-foreground tabular-nums">since {formatDate(value.oldestWorkDate)}</span>
        )}
      </span>
    </li>
  );
}

/**
 * Khối "Awaiting decision": số việc còn mở theo loại (như trang Approvals) kèm ngày công cũ nhất, dòng chốt công tháng
 * khi server gửi. Chỉ Admin và CEO có nút sang Approvals; owner không có hồ sơ chỉ xem số.
 */
export function AwaitingDecisionBlock({ block }: { block: OverviewAwaitingDecisionDto }) {
  const me = useMe();
  const canDecide = hasAdminRights(me.employee?.role);
  const empty = block.lateGrace.count + block.absentShifts.count + block.missingLogwork.count === 0;
  return (
    <Block id="overview-awaiting-decision" heading="Awaiting decision">
      <div className="overflow-hidden rounded-md border bg-card">
        {empty ? (
          <p className="px-3.5 py-2.5 text-sm text-muted-foreground">Nothing awaiting a decision</p>
        ) : (
          <ul className="divide-y">
            <CountRow label="Late grace requests" value={block.lateGrace} />
            <CountRow label="Absent shifts" value={block.absentShifts} />
            <CountRow label="Missing logwork days" value={block.missingLogwork} />
          </ul>
        )}
        {block.monthClose !== undefined && (
          <p className="border-t px-3.5 py-2.5 text-sm">{monthCloseLine(block.monthClose)}</p>
        )}
        {canDecide && (
          <div className="flex justify-end border-t px-3.5 py-2.5">
            <Link to="/duyet" className="inline-flex items-center gap-1.5 text-sm font-medium">
              Open Approvals
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </Block>
  );
}
