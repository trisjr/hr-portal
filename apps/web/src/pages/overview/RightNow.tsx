import type { OverviewDto, OverviewNotInDto } from '@hr-portal/contract';
import { ArrowRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { Meter } from '@/components/charts';
import { formatTime } from '@/lib/format';
import { ABSENCE_CODES, SHIFT_LABELS } from '@/lib/labels';
import { useMe } from '@/session';

type RightNow = OverviewDto['rightNow'];
type Working = Extract<RightNow, { kind: 'working' }>;

const HEADING = 'Right now';

/** Nhãn mục in hoa màu Label Blue, như nhãn section của báo cáo. */
function BlockHead({ id }: { id: string }) {
  return (
    <h2 id={id} className="label-caps text-label">
      {HEADING}
    </h2>
  );
}

/** Một ô của dải snapshot: nhãn trên, số chính mono, phần phụ nhỏ bên dưới. */
function Cell({ label, value, detail, children }: { label: string; value: ReactNode; detail?: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-32 flex-1 flex-col gap-2 bg-card px-3.5 py-3">
      <dt className="label-caps text-muted-foreground @3xl:whitespace-nowrap">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="font-mono text-2xl leading-none font-semibold tracking-tight whitespace-nowrap text-foreground tabular-nums">
          {value}
        </span>
        {detail !== undefined && <span className="font-mono text-xs text-muted-foreground tabular-nums">{detail}</span>}
        {children}
      </dd>
    </div>
  );
}

/** Nhãn ô chưa vào ca theo pha server gửi: ca vắng chờ quyết, hoặc Chưa check-in (kể cả trước khi khung In mở). */
const notInLabel = (notIn: OverviewNotInDto) => (notIn.phase === 'absent' ? 'Absent shifts awaiting decision' : 'Not checked in');

const ABSENCE_ORDER = ['P', 'Ô', 'KL', 'Ro'] as const;

/** "(P 2 · KL 1 · Ro 1)"; Ô (nghỉ ốm) chỉ hiện khi có. */
function absenceDetail(a: Working['absence']): string {
  const parts = ABSENCE_ORDER.filter((code) => code !== 'Ô' || a[code] > 0).map((code) => `${ABSENCE_CODES[code]} ${a[code]}`);
  return `(${parts.join(' · ')})`;
}

/** Danh sách ngắn (tối đa 8 tên server gửi) kèm "See all" sang Attendance detail khi người xem vào được trang đó. */
function NotInList({ notIn }: { notIn: OverviewNotInDto }) {
  const me = useMe();
  if (notIn.phase === 'beforeWindow') {
    return <p className="text-sm text-muted-foreground">Check-in opens at {formatTime(notIn.opensAt)}</p>;
  }
  const label = notInLabel(notIn);
  if (notIn.total === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {notIn.phase === 'absent' ? 'No absent shifts awaiting decision' : 'Everyone has checked in'}
      </p>
    );
  }
  const names =
    notIn.phase === 'absent'
      ? notIn.people.map((p) => ({ key: `${p.personnelId}-${p.shift}`, text: `${p.fullName} · ${SHIFT_LABELS[p.shift]}` }))
      : notIn.people.map((p) => ({ key: p.personnelId, text: p.fullName }));
  const more = notIn.total - names.length;
  // Attendance detail cần hồ sơ nhân viên (Admin, CEO, Head): owner không có hồ sơ không có link.
  const canOpenDetail = me.employee !== null;
  return (
    <div className="@container overflow-hidden rounded-md border bg-card">
      <div className="flex items-baseline justify-between gap-3 border-b px-3.5 py-2">
        <p className="label-caps text-label">{label}</p>
        {notIn.phase === 'notCheckedIn' && (
          <p className="label-caps text-muted-foreground tabular-nums">Becomes an absent shift at {formatTime(notIn.until)}</p>
        )}
      </div>
      <ul aria-label={label} className="grid gap-x-6 px-3.5 py-2 @xl:grid-cols-2 @3xl:grid-cols-4">
        {names.map((n) => (
          <li key={n.key} className="min-w-0 py-1 text-sm leading-normal text-foreground">
            {n.text}
          </li>
        ))}
      </ul>
      {(more > 0 || canOpenDetail) && (
        <div className="flex items-center justify-between gap-3 border-t px-3.5 py-2.5">
          <span className="text-sm text-muted-foreground tabular-nums">{more > 0 ? `+${more} more` : ''}</span>
          {canOpenDetail && (
            <Link to="/chi-tiet-cham-cong" className="inline-flex items-center gap-1.5 text-sm font-medium">
              See all
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function WorkingDay({ data }: { data: Working }) {
  const absenceTotal = data.absence.P + data.absence.Ô + data.absence.KL + data.absence.Ro;
  return (
    <>
      <dl className="@container flex flex-wrap gap-px overflow-hidden rounded-md border bg-border">
        <Cell label="Must punch" value={data.mustPunch} />
        <Cell label="Checked in" value={`${data.checkedIn}/${data.mustPunch}`}>
          {data.mustPunch > 0 && (
            <span className="mt-1.5 block">
              <Meter value={data.checkedIn} max={data.mustPunch} />
            </span>
          )}
        </Cell>
        <Cell label={notInLabel(data.notIn)} value={data.notIn.phase === 'beforeWindow' ? '—' : data.notIn.total} />
        <Cell label="Not checked out" value={data.notCheckedOut} />
        <Cell label="Late shifts" value={data.late.total} detail={`(${data.late.graced} graced ${data.late.graced === 1 ? 'shift' : 'shifts'})`} />
        <Cell label="Leave and absence" value={absenceTotal} detail={absenceDetail(data.absence)} />
        <Cell label="Missing punches" value={data.missingEntries} />
        <Cell label="Open shifts" value={data.openShifts} />
      </dl>
      <NotInList notIn={data.notIn} />
    </>
  );
}

function nonWorkingLine(block: Extract<RightNow, { kind: 'nonWorking' }>): string {
  if (block.reason === 'weekend') return 'Weekend: no roll call today';
  return block.holidayName === null ? 'Holiday: no roll call today' : `Holiday (${block.holidayName}): no roll call today`;
}

/**
 * Khối "Right now": dải số của hôm nay rồi danh sách ngắn người chưa vào ca (Chưa check-in trước 08:30 / 14:00, ca vắng
 * chờ quyết sau đó). Ngày không làm việc là một dòng lý do. Chỉ đọc, không có nút quyết.
 */
export function RightNowBlock({ block }: { block: RightNow }) {
  return (
    <section aria-labelledby="overview-right-now" className="flex flex-col gap-2">
      <BlockHead id="overview-right-now" />
      {block.kind === 'working' ? (
        <WorkingDay data={block} />
      ) : (
        <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">{nonWorkingLine(block)}</p>
      )}
    </section>
  );
}
