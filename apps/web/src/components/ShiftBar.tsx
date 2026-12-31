import type { ShiftStatusDto } from '@hr-portal/contract';

import { minutesOf } from '@/lib/format';

type Span = [from: number, to: number];

/**
 * Thanh giờ một ca: rãnh là giờ ca theo cấu hình, khe mỗi giờ tròn; phần Track Cyan là từ In tới Out (ca đang mở: tới giờ
 * hiện tại), phần Signal Orange là từ đầu ca tới In khi ca Muộn. Chỉ có một mốc thì là một vạch. Mốc ngoài giờ ca nằm ở mép.
 * `pending` là mốc đang chấm hộ mà chưa ghi: kim Amber Ink ở giờ mới, phần giờ sẽ đổi so với bản ghi là Signal Amber, phần
 * không đổi vẫn Track Cyan. Đang sửa In thì bỏ phần Muộn vì server sẽ tính lại.
 */
export function ShiftBar({
  hours,
  status,
  inAt,
  outAt,
  pending,
}: {
  hours: { start: string; end: string };
  status: ShiftStatusDto | null;
  inAt: number | null;
  outAt: number | null;
  pending?: { side: 'in' | 'out'; at: number };
}) {
  const start = minutesOf(hours.start);
  const end = minutesOf(hours.end);
  const at = (minutes: number) => (Math.min(Math.max(minutes, start), end) - start) / (end - start);
  const place = ([from, to]: Span) => ({
    left: `min(${at(from) * 100}%, 100% - 2px)`,
    width: `${Math.max(at(to) - at(from), 0) * 100}%`,
  });
  const marks = [];
  for (let m = Math.floor(start / 60) * 60 + 60; m < end; m += 60) marks.push(m);

  let recorded: Span | null = null;
  let change: Span | null = null;
  if (pending === undefined) {
    const from = inAt ?? outAt;
    const to = outAt ?? inAt;
    if (from !== null && to !== null) recorded = [from, to];
  } else {
    const isIn = pending.side === 'in';
    const old = isIn ? inAt : outAt;
    const kept = isIn ? outAt : inAt;
    if (kept !== null) {
      recorded = isIn
        ? [Math.min(kept, Math.max(old ?? kept, pending.at)), kept]
        : [kept, Math.max(kept, Math.min(old ?? kept, pending.at))];
    }
    const other = old ?? kept;
    if (other !== null) change = [Math.min(other, pending.at), Math.max(other, pending.at)];
  }

  return (
    <div className="flex items-center gap-2.5 font-mono text-xs text-muted-foreground tabular-nums">
      {hours.start}
      <div aria-hidden="true" className="relative flex-1">
        <div className="relative h-2 overflow-hidden rounded-sm bg-chart-track">
          {status === 'LATE' && inAt !== null && pending?.side !== 'in' && (
            <span className="absolute inset-y-0 left-0 bg-warning" style={{ width: `${at(inAt) * 100}%` }} />
          )}
          {change !== null && <span className="absolute inset-y-0 bg-primary" style={place(change)} />}
          {recorded !== null && <span className="absolute inset-y-0 min-w-0.5 bg-info" style={place(recorded)} />}
          {marks.map((m) => (
            <span key={m} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-card" style={{ left: `${at(m) * 100}%` }} />
          ))}
        </div>
        {pending !== undefined && (
          <span
            className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-primary-ink motion-safe:transition-[left] motion-safe:duration-150 motion-safe:ease-out"
            style={{ left: `${at(pending.at) * 100}%` }}
          />
        )}
      </div>
      {hours.end}
    </div>
  );
}
