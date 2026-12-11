import type { OverviewDto, OverviewNotYetInDto } from '@hr-portal/contract';
import ArrowRightIcon from '~icons/solar/arrow-right-linear';
import { Link } from 'react-router';

import { MetricStrip } from '@/components/metric-strip';
import { formatTime, plural } from '@/lib/format';
import { SHIFT_LABELS } from '@/lib/labels';
import { useMe } from '@/session';
import { Block, EmptyLine } from './Block';

type RightNow = OverviewDto['rightNow'];
type Working = Extract<RightNow, { kind: 'working' }>;

/** Nhãn ô chưa vào ca theo pha server gửi: ca vắng chờ quyết, hoặc Chưa check-in (kể cả trước khi khung In mở). */
const notYetInLabel = (notYetIn: OverviewNotYetInDto) => (notYetIn.phase === 'absent' ? 'Absent shifts awaiting decision' : 'Not checked in');

const ABSENCE_ORDER = ['P', 'Ô', 'KL', 'Ro'] as const;

/** "(P 2 · KL 1 · Ro 1)"; Ô (nghỉ ốm) chỉ hiện khi có. Mã giữ nguyên như bảng công. */
function absenceDetail(a: Working['absence']): string {
  const parts = ABSENCE_ORDER.filter((code) => code !== 'Ô' || a[code] > 0).map((code) => `${code} ${a[code]}`);
  return `(${parts.join(' · ')})`;
}

const MORNING_ABSENCES_LABEL = 'Morning absent shifts awaiting decision';

/**
 * Danh sách ngắn (tối đa 8 tên server gửi) kèm "See all" sang Attendance detail khi người xem vào được trang đó. `label`
 * thay nhãn theo pha (ô ca vắng sáng riêng từ 13:15 tới 14:00).
 */
function NotYetInList({ notYetIn, label: labelOverride }: { notYetIn: OverviewNotYetInDto; label?: string }) {
  const me = useMe();
  if (notYetIn.phase === 'beforeWindow') {
    return <p className="text-sm text-muted-foreground">Check-in opens at {formatTime(notYetIn.opensAt)}</p>;
  }
  const label = labelOverride ?? notYetInLabel(notYetIn);
  if (notYetIn.total === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {notYetIn.phase === 'absent' ? 'No absent shifts awaiting decision' : 'Everyone has checked in'}
      </p>
    );
  }
  const names =
    notYetIn.phase === 'absent'
      ? notYetIn.people.map((p) => ({ key: `${p.personnelId}-${p.shift}`, text: `${p.fullName} · ${SHIFT_LABELS[p.shift]}` }))
      : notYetIn.people.map((p) => ({ key: p.personnelId, text: p.fullName }));
  const more = notYetIn.total - names.length;
  // Attendance detail cần hồ sơ nhân viên (Admin, CEO, Head): owner không có hồ sơ không có link.
  const canOpenDetail = me.employee !== null;
  return (
    <div className="@container overflow-hidden rounded-md border bg-card">
      <div className="flex items-baseline justify-between gap-3 border-b px-3.5 py-2">
        <p className="label-caps text-label">{label}</p>
        {notYetIn.phase === 'notCheckedIn' && (
          <p className="label-caps text-muted-foreground tabular-nums">Becomes an absent shift at {formatTime(notYetIn.until)}</p>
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
      <MetricStrip
        items={[
          { label: 'Must punch', value: String(data.mustPunch) },
          {
            label: 'Checked in',
            value: `${data.checkedIn}/${data.mustPunch}`,
            ...(data.mustPunch > 0 ? { figure: { value: data.checkedIn, max: data.mustPunch } } : {}),
          },
          { label: notYetInLabel(data.notYetIn), value: data.notYetIn.phase === 'beforeWindow' ? '—' : String(data.notYetIn.total) },
          ...(data.morningAbsences ? [{ label: MORNING_ABSENCES_LABEL, value: String(data.morningAbsences.total) }] : []),
          { label: 'Not checked out', value: String(data.notCheckedOut) },
          { label: 'Late shifts', value: `${data.late.total} (${plural(data.late.graced, 'graced shift')})` },
          { label: 'Leave and absence', value: `${absenceTotal} ${absenceDetail(data.absence)}` },
          { label: 'Missing punches', value: String(data.missingEntries) },
          { label: 'Open shifts', value: String(data.openShifts) },
        ]}
      />
      <NotYetInList notYetIn={data.notYetIn} />
      {data.morningAbsences && data.morningAbsences.total > 0 && (
        <NotYetInList notYetIn={{ phase: 'absent', ...data.morningAbsences }} label={MORNING_ABSENCES_LABEL} />
      )}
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
    <Block id="overview-right-now" heading="Right now">
      {block.kind === 'working' ? <WorkingDay data={block} /> : <EmptyLine>{nonWorkingLine(block)}</EmptyLine>}
    </Block>
  );
}
