import type { OverviewDto, OverviewNotYetInDto } from '@hr-portal/contract';

import { formatTime, plural } from '@/lib/format';
import { SHIFT_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { BLOCK_TITLE, BlockLink, Count, EmptyLine, LedgerBlock, PANEL } from './Block';

type RightNow = OverviewDto['rightNow'];
type Working = Extract<RightNow, { kind: 'working' }>;

const HEADING_ID = 'overview-right-now';
const HEADING = 'Right now';

/** Nhãn phần chưa vào ca theo pha server gửi: ca vắng hôm nay chờ quyết, hoặc Chưa check-in. */
const notYetInLabel = (notYetIn: OverviewNotYetInDto) => (notYetIn.phase === 'absent' ? 'Undecided absent shifts today' : 'Not checked in');

const MORNING_ABSENCES_LABEL = 'Undecided absent shifts this morning';

const ABSENCE_ORDER = ['P', 'Ô', 'KL', 'Ro'] as const;

/** "P 2 · KL 1 · Ro 1"; Ô (nghỉ ốm) chỉ hiện khi có. Mã giữ nguyên như bảng công; mã không bao giờ rời số của nó. */
function AbsenceDetail({ absence }: { absence: Working['absence'] }) {
  return ABSENCE_ORDER.filter((code) => code !== 'Ô' || absence[code] > 0).map((code, i) => (
    <span key={code}>
      {i > 0 && ' · '}
      <span className="whitespace-nowrap">{`${code} ${absence[code]}`}</span>
    </span>
  ));
}

/**
 * Dải điểm danh: mỗi người phải chấm công hôm nay là một module như trên vòng ngày, sáng Track Cyan khi đã check-in. Chỉ
 * đếm số người, không gắn module với tên; số đã nói bằng chữ ngay trên dải nên hình ẩn với trình đọc màn hình.
 */
function RollCall({ mustPunch, checkedIn }: { mustPunch: number; checkedIn: number }) {
  return (
    <div aria-hidden="true" className="flex h-9 gap-1">
      {Array.from({ length: mustPunch }, (_, i) => (
        <span
          key={i}
          className={cn('max-w-4 min-w-px flex-1 rounded-[2px] transition-colors duration-300', i < checkedIn ? 'bg-info' : 'bg-module')}
        />
      ))}
    </div>
  );
}

/**
 * Người chưa vào ca: số và danh sách ngắn (tối đa 8 tên server gửi), kèm "See all" sang Attendance detail khi người xem
 * vào được trang đó. `label` thay nhãn theo pha (ca vắng sáng riêng từ 13:15 tới 14:00).
 */
function NotYetIn({ notYetIn, label = notYetInLabel(notYetIn) }: { notYetIn: OverviewNotYetInDto; label?: string }) {
  const me = useMe();
  if (notYetIn.phase === 'beforeWindow') return <EmptyLine>Check-in opens at {formatTime(notYetIn.opensAt)}</EmptyLine>;
  if (notYetIn.total === 0) {
    return <EmptyLine>{notYetIn.phase === 'absent' ? 'No undecided absent shifts today' : 'Everyone has checked in'}</EmptyLine>;
  }
  const names =
    notYetIn.phase === 'absent'
      ? notYetIn.people.map((p) => ({ key: `${p.personnelId}-${p.shift}`, fullName: p.fullName, shift: SHIFT_LABELS[p.shift] }))
      : notYetIn.people.map((p) => ({ key: p.personnelId, fullName: p.fullName, shift: undefined }));
  const more = notYetIn.total - names.length;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-3">
        <dl>
          <Count
            label={label}
            value={notYetIn.total}
            detail={notYetIn.phase === 'notCheckedIn' ? `Becomes an absent shift at ${formatTime(notYetIn.until)}` : undefined}
          />
        </dl>
        {/* Attendance detail cần hồ sơ nhân viên (Admin, CEO, Head): owner không có hồ sơ không có link. */}
        {me.employee !== null && <BlockLink to="/chi-tiet-cham-cong">See all</BlockLink>}
      </div>
      <ul aria-label={label} className="grid gap-x-4 gap-y-1.5 text-sm leading-normal @md:grid-cols-2">
        {names.map((n) => (
          <li key={n.key} className="min-w-0">
            {n.fullName}
            {n.shift !== undefined && <span className="text-muted-foreground"> · {n.shift}</span>}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-sm text-muted-foreground tabular-nums">+{more} more</p>}
    </div>
  );
}

/** Ngày làm việc: dải điểm danh cạnh người chưa vào ca, dưới là các số còn lại của hôm nay. */
function WorkingDay({ data }: { data: Working }) {
  const absenceTotal = data.absence.P + data.absence.Ô + data.absence.KL + data.absence.Ro;
  const { morningAbsences } = data;
  return (
    <section aria-labelledby={HEADING_ID} className={PANEL}>
      <div className="grid divide-y @3xl:grid-cols-2 @3xl:divide-x @3xl:divide-y-0">
        <div className="flex flex-col gap-3.5 px-3.5 py-3.5">
          <h2 id={HEADING_ID} className={BLOCK_TITLE}>
            {HEADING}
          </h2>
          <dl className="flex flex-col gap-1">
            <dt className="text-[13px] leading-5 text-subtle-foreground">Checked in</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-[2.5rem] leading-none font-semibold tabular-nums">{data.checkedIn}</span>{' '}
              <span className="text-sm text-subtle-foreground tabular-nums">of {data.mustPunch} who must punch</span>
            </dd>
          </dl>
          {data.mustPunch > 0 && <RollCall mustPunch={data.mustPunch} checkedIn={data.checkedIn} />}
        </div>
        <div className="@container flex flex-col gap-5 px-3.5 py-3.5">
          <NotYetIn notYetIn={data.notYetIn} />
          {morningAbsences !== undefined && morningAbsences.total > 0 && (
            <NotYetIn notYetIn={{ phase: 'absent', ...morningAbsences }} label={MORNING_ABSENCES_LABEL} />
          )}
        </div>
      </div>
      {/* Cột rộng theo nhãn để không nhãn nào xuống dòng, nên các số luôn thẳng hàng. */}
      <dl className="grid grid-cols-2 gap-4 px-3.5 py-3.5 @2xl:grid-cols-[repeat(5,auto)]">
        <Count label="Not checked out" value={data.notCheckedOut} />
        <Count label="Late shifts" value={data.late.total} detail={data.late.total > 0 ? plural(data.late.graced, 'graced shift') : undefined} />
        <Count label="Leave and absence" value={absenceTotal} detail={absenceTotal > 0 ? <AbsenceDetail absence={data.absence} /> : undefined} />
        <Count label="Missing punches" value={data.missingEntries} />
        <Count label="Open shifts" value={data.openShifts} />
      </dl>
    </section>
  );
}

function nonWorkingLine(block: Extract<RightNow, { kind: 'nonWorking' }>): string {
  if (block.reason === 'weekend') return 'Weekend: no roll call today';
  return block.holidayName === null ? 'Holiday: no roll call today' : `Holiday (${block.holidayName}): no roll call today`;
}

/**
 * Khối "Right now": dải điểm danh và người chưa vào ca (Chưa check-in trước 08:30 / 14:00, ca vắng chờ quyết sau đó), rồi
 * các số của hôm nay. Ngày không làm việc là một dòng lý do. Chỉ đọc, không có nút quyết.
 */
export function RightNowBlock({ block }: { block: RightNow }) {
  if (block.kind === 'working') return <WorkingDay data={block} />;
  return (
    <div className={PANEL}>
      <LedgerBlock id={HEADING_ID} heading={HEADING}>
        <EmptyLine>{nonWorkingLine(block)}</EmptyLine>
      </LedgerBlock>
    </div>
  );
}
