// Thẻ chấm công và `TodayDto` mẫu, dùng chung cho test và các trang dev ở `src/dev`. Chỉ `import type` từ contract,
// không import thư viện test và không đọc đồng hồ: ngày giờ mặc định cố định (Thứ 3 01/12/2026), trang dev tự truyền
// ngày hôm nay.
import type { CheckInViewDto, CheckOutViewDto, ShiftName, TodayDto, TodayPunchDto } from '@hr-portal/contract';

type DoneIn = Extract<CheckInViewDto['state'], { kind: 'done' }>;
type DoneOut = Extract<CheckOutViewDto['state'], { kind: 'done' }>;

/** Khung đang mở, bấm được. */
export const OPEN = { kind: 'open' } as const;

/** Thẻ chưa mở, mở lúc `opensAt`. */
export const notOpen = (opensAt: string) => ({ kind: 'notOpen', opensAt }) as const;

/** Đã Check-in đúng giờ lúc 08:05 giờ VN (01:05Z). */
export const doneIn = (over: Partial<Omit<DoneIn, 'kind'>> = {}): DoneIn => ({
  kind: 'done',
  inAt: '2026-12-01T01:05:00.000Z',
  late: { kind: 'none' },
  outAt: null,
  note: null,
  acceptsNote: false,
  ...over,
});

/** Đã Check-out lúc 12:00 giờ VN (05:00Z). */
export const doneOut = (over: Partial<Omit<DoneOut, 'kind'>> = {}): DoneOut => ({
  kind: 'done',
  outAt: '2026-12-01T05:00:00.000Z',
  note: null,
  ...over,
});

export const checkInView = (over: Partial<CheckInViewDto> = {}): CheckInViewDto => ({
  personnelId: 'P1',
  workDate: '2026-12-01',
  shift: 'MORNING',
  state: OPEN,
  ...over,
});

export const checkOutView = (over: Partial<CheckOutViewDto> = {}): CheckOutViewDto => ({
  personnelId: 'P1',
  workDate: '2026-12-01',
  shift: 'MORNING',
  logworkEditor: null,
  state: OPEN,
  ...over,
});

/** Thẻ Check-in của ca `shift` trên trang Hôm nay. */
export const checkIn = (shift: ShiftName, state: CheckInViewDto['state'], over: Partial<CheckInViewDto> = {}): TodayPunchDto => ({
  view: { kind: 'checkIn', view: checkInView({ shift, state, ...over }) },
});

/** Thẻ Check-out của ca `shift` trên trang Hôm nay. */
export const checkOut = (shift: ShiftName, state: CheckOutViewDto['state'], over: Partial<CheckOutViewDto> = {}): TodayPunchDto => ({
  view: { kind: 'checkOut', view: checkOutView({ shift, state, ...over }) },
});

/** Trang Hôm nay chưa có thẻ nào, lúc 12:00 giờ VN (05:00Z). */
export const todayDto = (over: Partial<TodayDto> = {}): TodayDto => ({
  punches: [],
  pending: [],
  dayOff: null,
  shiftsOnLeave: [],
  timeOff: null,
  holidays: [],
  sources: { hasProxyPunch: false },
  issues: null,
  shifts: { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } },
  now: '2026-12-01T05:00:00.000Z',
  nextChangeAt: null,
  ...over,
});
