// Chỉ test dùng: dữ liệu mẫu cho các test của trang My month, mỗi khối một file test.
import type { MyMonthDayDto, MyMonthDecisionDto, MyMonthDto, MyMonthPunchDto, MyMonthShiftDto, MyMonthSummaryDto } from '@hr-portal/contract';

/** Mốc lúc `hhmm` giờ VN ngày `date`. */
export const punch = (date: string, hhmm: string, over: Partial<MyMonthPunchDto> = {}): MyMonthPunchDto => ({
  time: `${date}T${hhmm}:00.000+07:00`,
  proxyPunch: false,
  note: null,
  ...over,
});

/** Mốc chưa bấm. */
export const NO_PUNCH: MyMonthPunchDto = { time: null, proxyPunch: false, note: null };

/** Một điều Admin đã quyết; `shift` là `null` khi của cả ngày. */
export const decision = (result: MyMonthDecisionDto['result'], shift: MyMonthDecisionDto['shift'] = null, note: string | null = null): MyMonthDecisionDto => ({
  result,
  shift,
  note,
});

const shift = (over: Partial<MyMonthShiftDto>): MyMonthShiftDto => ({ code: 'X', lateMinutes: 0, earlyMinutes: 0, in: NO_PUNCH, out: NO_PUNCH, ...over });

/** Một ngày đủ 4 mốc đúng giờ; `over` đè từng ca, phút thiếu hụt và điều Admin đã quyết của ngày. */
export function dayDto(
  date: string,
  over: {
    morning?: Partial<MyMonthShiftDto>;
    afternoon?: Partial<MyMonthShiftDto>;
    shortfallMinutes?: number;
    decisions?: MyMonthDecisionDto[];
  } = {},
): MyMonthDayDto {
  return {
    date,
    shifts: {
      MORNING: shift({ in: punch(date, '08:00'), out: punch(date, '12:00'), ...over.morning }),
      AFTERNOON: shift({ in: punch(date, '13:30'), out: punch(date, '17:30'), ...over.afternoon }),
    },
    shortfallMinutes: over.shortfallMinutes ?? 0,
    decisions: over.decisions ?? [],
  };
}

/** Tóm tắt của tháng có một ngày công đủ, không thiếu phút nào, Ân hạn tuần này còn. */
export function summaryDto(over: Partial<MyMonthSummaryDto> = {}): MyMonthSummaryDto {
  return {
    workdays: { X: 1, P: 0, 'Ô': 0, KL: 0, L: 0, Ro: 0 },
    pendingShifts: 0,
    monthlyShortfall: 0,
    monthlyDeduction: 0,
    minutesToNextDeduction: 60,
    weeklyGrace: 'AVAILABLE',
    ...over,
  };
}

/** Tháng 12/2026, chưa chốt, xem lại được tới tháng 10/2026, có một ngày công, không có gì để sửa. */
export function myMonthDto(over: Partial<MyMonthDto> = {}): MyMonthDto {
  return {
    month: '2026-12',
    firstMonth: '2026-10',
    closesAt: '2027-01-01T03:30:00.000Z',
    closed: false,
    summary: summaryDto(),
    issues: [],
    days: [dayDto('2026-12-09')],
    ...over,
  };
}
