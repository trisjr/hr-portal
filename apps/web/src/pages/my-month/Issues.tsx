import type { AttendanceIssueDto, AttendanceIssueGroupDto } from '@hr-portal/contract';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import { useId } from 'react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import { formatDayMonth, formatMonth, formatShortDay, formatTime, isoWeekOf, plural } from '@/lib/format';
import { SHIFT_LABELS } from '@/lib/labels';

/** `10:30, 01/01` từ giờ chốt của tháng. */
const deadline = (closesAt: string) => `${formatTime(closesAt)}, ${formatDayMonth(closesAt)}`;

/** Chuyện gì, rồi việc người đó làm được. Ngày thiếu logwork có nút riêng nên câu chỉ nói chuyện gì. */
function textOf(issue: AttendanceIssueDto): string {
  switch (issue.kind) {
    case 'missingEntry': {
      if (issue.slots.length === 2) return 'In and Out are missing. Ask Admin to add them.';
      return `${issue.slots[0]!.startsWith('in') ? 'In' : 'Out'} is missing. Ask Admin to add it.`;
    }
    case 'absentShift': {
      const text = 'Absent shift. Tell Admin the reason.';
      return issue.checkInClosesAt === null ? text : `${text} You can still check in until ${formatTime(issue.checkInClosesAt)}.`;
    }
    case 'missingLogwork':
      return 'No logwork.';
  }
}

function IssueRow({ issue }: { issue: AttendanceIssueDto }) {
  const day = formatShortDay(issue.date);
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
      <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-4">
        <p className="font-medium tabular-nums">{issue.kind === 'missingLogwork' ? day : `${day} · ${SHIFT_LABELS[issue.shift]}`}</p>
        <p className="text-subtle-foreground">{textOf(issue)}</p>
      </div>
      {issue.kind === 'missingLogwork' && (
        <Button asChild variant="secondary" size="sm" className="h-11 md:h-8">
          <Link to={`/logwork?week=${isoWeekOf(issue.date)}#day-${issue.date}`}>
            Add logwork <span className="sr-only">for {day}</span>
          </Link>
        </Button>
      )}
    </li>
  );
}

/** Điểm của một tháng, với giờ chốt của tháng đó; `otherMonth`: không phải tháng của trang nên nhãn ghi cả tên tháng. */
function IssueGroup({ group, otherMonth }: { group: AttendanceIssueGroupDto; otherMonth: boolean }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="rounded-md border bg-card">
      <div className="flex items-start justify-between gap-3 px-3.5 py-2">
        <h2 id={headingId} className="label-caps flex min-w-0 gap-1.5 text-warning">
          <AlertTriangleIcon className="size-4 shrink-0" aria-hidden="true" />
          <span>
            {otherMonth && `${formatMonth(group.month)} · `}To fix before <span className="whitespace-nowrap">{deadline(group.closesAt)}</span>
          </span>
        </h2>
        <p className="label-caps shrink-0 text-muted-foreground tabular-nums">{plural(group.items.length, 'item')}</p>
      </div>
      <ul className="divide-y border-t">
        {group.items.map((issue) => (
          <IssueRow key={`${issue.date}-${issue.kind}-${issue.kind === 'missingLogwork' ? '' : issue.shift}`} issue={issue} />
        ))}
      </ul>
    </section>
  );
}

/**
 * Điểm cần xử lý của trang tháng `month`, mỗi tháng chưa chốt một panel. Trả lời: còn gì phải sửa trước khi chốt tháng, và
 * làm gì với nó. Không có gì thì một dòng, `closesAt` là giờ chốt của `month`.
 */
export function IssuesBlock({ month, closesAt, groups }: { month: string; closesAt: string; groups: AttendanceIssueGroupDto[] }) {
  if (groups.length === 0) {
    return (
      <p className="mb-3 flex items-center gap-2 rounded-md border bg-card px-3.5 py-2.5 text-sm text-subtle-foreground sm:mb-4">
        <CheckCircle2Icon className="size-4 shrink-0 text-success" aria-hidden="true" />
        Nothing to fix before {deadline(closesAt)}.
      </p>
    );
  }
  return (
    <div className="mb-3 flex flex-col gap-3 sm:mb-4 sm:gap-4">
      {groups.map((group) => (
        <IssueGroup key={group.month} group={group} otherMonth={group.month !== month} />
      ))}
    </div>
  );
}
