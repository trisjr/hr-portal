import type { ActionRequestDto, RequestType, ShiftName } from '@hr-portal/contract';

import { formatDate, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Gửi một thao tác tới `/api/actions`. `busy` là khóa nút đang gửi; mọi nút khác khóa chung cho tới khi xong. */
export interface Act {
  busy: string | null;
  run: (key: string, payload: ActionRequestDto) => void;
}

/** Thuộc tính khóa/xoay của nút có khóa `key`. */
export function busyProps(act: Act, key: string) {
  return { loading: act.busy === key, disabled: act.busy !== null };
}

/** Trạng thái hiển thị của một mốc chấm công, dùng chung cho dòng mốc trong panel ca và điểm track trên vòng ngày. */
export type PunchTone = 'recorded' | 'open' | 'upcoming' | 'expired';

export const shiftLabel = (shift: ShiftName) => (shift === 'MORNING' ? 'morning' : 'afternoon');

/** Line "Date dd/mm/yyyy" below punch card title. */
export const dateLine = (workDate: string) => `Date ${formatDate(workDate)}`;

/** Nhãn ngắn cho badge loại đơn (tránh lặp nguyên văn tiêu đề dài bên dưới). */
export const REQUEST_SHORT_LABEL: Record<RequestType, string> = {
  LATE_GRACE: 'Late grace',
  MISSING_PUNCH: 'Missing punch',
  NO_LOGWORK: 'Missing logwork',
  ABSENT_SHIFT: 'Absent shift',
};

/** Màu của loại đơn theo họ màu trạng thái: đi muộn là cam, thiếu mốc và ca vắng là đỏ, logwork là cyan. Không dùng amber. */
const REQUEST_TYPE_MARK: Record<RequestType, string> = {
  LATE_GRACE: 'bg-warning',
  MISSING_PUNCH: 'bg-destructive',
  NO_LOGWORK: 'bg-info',
  ABSENT_SHIFT: 'bg-destructive',
};

/** Ô vuông 8px đánh dấu loại đơn, luôn đặt trước tên loại đơn (bảng Approvals, nhãn panel của chi tiết đơn). */
export function RequestTypeMark({ type }: { type: RequestType }) {
  return <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-sm', REQUEST_TYPE_MARK[type])} />;
}

/** Hiển thị nhãn kèm giờ của một mốc (đã ghi, giờ mở, giờ hết ca), luôn dùng `tabular-nums` và không bao giờ hiện "Invalid Date". */
export function Mark({
  label,
  iso,
  size = 'large',
  className,
}: {
  label: string;
  iso: string | null;
  size?: 'large' | 'small';
  className?: string;
}) {
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-2 text-sm', className)}>
      <span className="font-medium text-muted-foreground">{label}</span>{' '}
      <time
        dateTime={iso ?? undefined}
        className={cn(
          'font-bold tabular-nums',
          size === 'large' ? 'text-2xl tracking-tight text-foreground sm:text-3xl' : 'text-base text-foreground',
        )}
      >
        {formatTime(iso)}
      </time>
    </p>
  );
}
