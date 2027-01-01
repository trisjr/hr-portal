import type { OverviewAwaitingDecisionDto, OverviewPendingCountDto } from '@hr-portal/contract';

import { formatDate, formatDayMonth, formatTime, plural } from '@/lib/format';
import { useMe } from '@/session';
import { BlockLink, Count, EmptyLine, LedgerBlock } from './Block';

type MonthClose = NonNullable<OverviewAwaitingDecisionDto['monthClose']>;

/** "Month close 12/2026 at 10:30 01/01 · 2 absent shifts, 1 missing logwork day still undecided". */
function monthCloseLine(m: MonthClose): string {
  const absent = plural(m.absentShifts, 'absent shift');
  const logwork = plural(m.missingLogwork, 'missing logwork day');
  return `Month close ${m.month} at ${formatTime(m.closesAt)} ${formatDayMonth(m.closesAt)} · ${absent}, ${logwork} still undecided`;
}

const since = (pending: OverviewPendingCountDto) => (pending.oldestWorkDate === undefined ? undefined : `since ${formatDate(pending.oldestWorkDate)}`);

/**
 * Khối "Awaiting decision": số việc còn mở theo loại (như trang Approvals) kèm ngày công cũ nhất, dòng chốt công tháng
 * khi server gửi. Chỉ Admin và CEO có link sang Approvals; owner không có hồ sơ chỉ xem số.
 */
export function AwaitingDecisionBlock({ block }: { block: OverviewAwaitingDecisionDto }) {
  const me = useMe();
  const empty = block.lateGrace.count + block.absentShifts.count + block.missingLogwork.count === 0;
  return (
    <LedgerBlock
      id="overview-awaiting-decision"
      heading="Awaiting decision"
      action={me.can.adminRights && <BlockLink to="/duyet">Open Approvals</BlockLink>}
    >
      {empty ? (
        <EmptyLine>Nothing awaiting a decision</EmptyLine>
      ) : (
        <dl className="grid grid-cols-2 gap-4 @2xl:grid-cols-3">
          <Count label="Late grace requests" value={block.lateGrace.count} detail={since(block.lateGrace)} />
          <Count label="Absent shifts" value={block.absentShifts.count} detail={since(block.absentShifts)} />
          <Count label="Missing logwork days" value={block.missingLogwork.count} detail={since(block.missingLogwork)} />
        </dl>
      )}
      {block.monthClose !== undefined && <p className="text-sm">{monthCloseLine(block.monthClose)}</p>}
    </LedgerBlock>
  );
}
