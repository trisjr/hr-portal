import type { HolidayErrorDto, SwapWorkdayDeleteDto, SwapWorkdayDto } from '@hr-portal/contract';
import { calendarWindow } from '../jobs/schedule.js';
import { formatDate } from '../shared/format.js';
import { dayOfWeek, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { clashing, dateOf, locked, MAX_NAME, nameOf, recomputeClosedDays, swapClashing, type HolidayWrite } from './holidays.js';

const NAMES = {
  required: 'Enter a swap workday name.',
  tooLong: `Swap workday name must be at most ${MAX_NAME} characters.`,
};
const DATE_REQUIRED = 'Pick a date.';
const NOT_WEEKEND = 'A swap workday must be a Saturday or Sunday.';
const notSwapWorkday = (date: LocalDate) => `Not a swap workday: ${formatDate(date)}.`;

const toDto = (from: LocalDate) => (s: { date: LocalDate; name: string }): SwapWorkdayDto => ({
  date: s.date,
  name: s.name,
  editable: s.date >= from,
});

/** Ngày làm thay của năm `year`, theo ngày; `editable` cùng mốc với Ngày lễ (`calendarWindow`). */
export async function swapWorkdayList(deps: Pick<SiteDeps, 'swapWorkdays' | 'clock'>, year: number): Promise<SwapWorkdayDto[]> {
  const from = calendarWindow(deps.clock.now()).from;
  const list = await deps.swapWorkdays.listInRange(parseLocalDate(`${year}-01-01`), parseLocalDate(`${year}-12-31`));
  return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map(toDto(from));
}

const invalid = (field: HolidayErrorDto['field'], error: string) => ({ kind: 'invalid' as const, error: { error, field } });

/** `date` của body: ngày có thật, không trước ngày 1 tháng trước (giờ VN) như Ngày lễ. */
function editableDate(deps: Pick<SiteDeps, 'clock'>, raw: unknown): { date: LocalDate; windowFrom: LocalDate } | { error: HolidayErrorDto } {
  const date = dateOf(raw);
  if (date === null) return { error: { error: DATE_REQUIRED, field: 'dates' } };
  const windowFrom = calendarWindow(deps.clock.now()).from;
  if (date < windowFrom) return { error: { error: locked(windowFrom), field: 'dates' } };
  return { date, windowFrom };
}

/** Làm mới cache rồi tính lại công quanh `date` như khi thêm, xóa Ngày lễ; lỗi chỉ ghi log, vòng quét 5 phút sẽ tính lại. */
async function recompute(deps: SiteDeps, date: LocalDate, what: string): Promise<void> {
  try {
    await deps.rescanLeaves();
    await recomputeClosedDays(deps, [date]);
  } catch (e) {
    deps.logger.error(`Tính lại công sau khi ${what} Ngày làm thay lỗi`, { date, error: String(e) });
  }
}

/**
 * Thêm Ngày làm thay `name` vào `date` (ADR 0015): chỉ Thứ 7 hoặc CN, không trùng Ngày lễ hay Ngày làm thay đã có,
 * cùng khung sửa được và luật tên như Ngày lễ. Lỗi thì không ghi gì. Ghi xong tính lại công ngay; không gửi thông báo.
 */
export async function addSwapWorkday(deps: SiteDeps, body: Record<string, unknown>): Promise<HolidayWrite<SwapWorkdayDto>> {
  const name = nameOf(body.name, NAMES);
  if ('error' in name) return invalid('name', name.error);
  const parsed = editableDate(deps, body.date);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  if (dayOfWeek(parsed.date) < 6) return invalid('dates', NOT_WEEKEND);
  const result = await deps.swapWorkdayWriter.addDate(parsed.date, name.name);
  if ('clash' in result) {
    return invalid('dates', result.clash === 'holiday' ? clashing([parsed.date]) : swapClashing([parsed.date]));
  }
  await recompute(deps, parsed.date, 'thêm');
  return { kind: 'ok', value: toDto(parsed.windowFrom)(result.added) };
}

/** Đổi tên Ngày làm thay `date` (cùng luật tên khi thêm). Không phải Ngày làm thay thì 404. Chỉ làm mới cache. */
export async function renameSwapWorkday(
  deps: Pick<SiteDeps, 'swapWorkdayWriter' | 'clock' | 'refreshCache' | 'logger'>,
  body: Record<string, unknown>,
): Promise<HolidayWrite<SwapWorkdayDto>> {
  const name = nameOf(body.name, NAMES);
  if ('error' in name) return invalid('name', name.error);
  const parsed = editableDate(deps, body.date);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const renamed = await deps.swapWorkdayWriter.renameDate(parsed.date, name.name);
  if (renamed === null) return { kind: 'not-found', error: { error: notSwapWorkday(parsed.date), field: 'dates' } };
  try {
    await deps.refreshCache();
  } catch (e) {
    // Tên đã lưu: vòng làm mới cache 5 phút sẽ đọc lại sau.
    deps.logger.error('Làm mới cache sau khi đổi tên Ngày làm thay lỗi', { date: parsed.date, error: String(e) });
  }
  return { kind: 'ok', value: toDto(parsed.windowFrom)(renamed) };
}

/** Xóa Ngày làm thay `date`; không phải Ngày làm thay thì 404. Xóa xong tính lại công ngay; không gửi thông báo. */
export async function deleteSwapWorkday(deps: SiteDeps, body: Record<string, unknown>): Promise<HolidayWrite<SwapWorkdayDeleteDto>> {
  const parsed = editableDate(deps, body.date);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  if (!(await deps.swapWorkdayWriter.deleteDate(parsed.date))) {
    return { kind: 'not-found', error: { error: notSwapWorkday(parsed.date), field: 'dates' } };
  }
  await recompute(deps, parsed.date, 'xóa');
  return { kind: 'ok', value: { date: parsed.date } };
}
