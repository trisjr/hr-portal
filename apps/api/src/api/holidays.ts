import type { HolidayDto, HolidayErrorDto } from '@hr-portal/contract';
import { holidayWindow } from '../jobs/schedule.js';
import { formatDate } from '../shared/format.js';
import { addDays, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

export const BAD_YEAR = 'Year must be in YYYY format, e.g. 2026.';

const MAX_NAME = 100;
const MAX_DAYS = 31;
const NAME_REQUIRED = 'Enter a holiday name.';
const NAME_TOO_LONG = `Holiday name must be at most ${MAX_NAME} characters.`;
const DATES_REQUIRED = 'Pick a start date and an end date.';
const END_BEFORE_START = 'The end date must be on or after the start date.';
const TOO_MANY_DAYS = `A holiday can span at most ${MAX_DAYS} days.`;
const locked = (from: LocalDate) => `Days before ${formatDate(from)} can no longer be changed.`;
const clashing = (dates: LocalDate[]) => `Already a holiday: ${dates.map(formatDate).join(', ')}.`;

/** Năm của `?year=`; sai dạng thì `null`. Năm dưới 1000 bị loại vì `Date.UTC` đọc năm 0–99 thành 19xx. */
export function parseYear(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return year < 1000 ? null : year;
}

const toDto = (from: LocalDate) => (h: { date: LocalDate; name: string }): HolidayDto => ({
  date: h.date,
  name: h.name,
  editable: h.date >= from,
});

/**
 * Ngày lễ của năm `year`, theo ngày. `editable` từ ngày 1 tháng trước (giờ VN, theo `clock`) trở đi: cùng mốc dưới
 * mà lượt quét lại nghỉ phép và Ngày lễ dùng, nên ngày sửa được nào cũng được tính lại.
 */
export async function holidayList(deps: Pick<SiteDeps, 'holidays' | 'clock'>, year: number): Promise<HolidayDto[]> {
  const from = holidayWindow(deps.clock.now()).from;
  const holidays = await deps.holidays.listInRange(parseLocalDate(`${year}-01-01`), parseLocalDate(`${year}-12-31`));
  return holidays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map(toDto(from));
}

/** Ngày `YYYY-MM-DD` có thật; sai dạng hoặc không phải chuỗi thì `null`. */
function dateOf(value: unknown): LocalDate | null {
  if (typeof value !== 'string') return null;
  try {
    return parseLocalDate(value);
  } catch {
    return null;
  }
}

export type HolidayAdd = { kind: 'ok'; value: HolidayDto[] } | { kind: 'invalid'; error: HolidayErrorDto };

/**
 * Thêm Ngày lễ `name` cho mọi ngày trong [`from`, `to`], kể cả thứ Bảy, Chủ nhật (#116). Tên cắt khoảng trắng, không
 * trống, tối đa 100 ký tự; khoảng tối đa 31 ngày, không có ngày trước ngày 1 tháng trước (giờ VN) và không trùng Ngày
 * lễ đã có. Lỗi thì không ghi gì. Ghi xong quét lại ngay để công của các ngày đã qua thành L, không chờ vòng 5 phút;
 * không gửi thông báo.
 */
export async function addHolidays(
  deps: Pick<SiteDeps, 'holidayWriter' | 'clock' | 'rescanLeaves' | 'logger'>,
  body: Record<string, unknown>,
): Promise<HolidayAdd> {
  const invalid = (field: HolidayErrorDto['field'], error: string): HolidayAdd => ({ kind: 'invalid', error: { error, field } });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name === '') return invalid('name', NAME_REQUIRED);
  if (name.length > MAX_NAME) return invalid('name', NAME_TOO_LONG);
  const from = dateOf(body.from);
  const to = dateOf(body.to);
  if (from === null || to === null) return invalid('dates', DATES_REQUIRED);
  if (to < from) return invalid('dates', END_BEFORE_START);
  const dates: LocalDate[] = [];
  for (let d = from; d <= to && dates.length <= MAX_DAYS; d = addDays(d, 1)) dates.push(d);
  if (dates.length > MAX_DAYS) return invalid('dates', TOO_MANY_DAYS);
  const windowFrom = holidayWindow(deps.clock.now()).from;
  if (from < windowFrom) return invalid('dates', locked(windowFrom));

  const result = await deps.holidayWriter.addDates(dates, name);
  if ('clash' in result) return invalid('dates', clashing(result.clash));
  try {
    // Làm mới cache rồi tính lại các ngày bị ảnh hưởng (lượt quét tự làm mới cache trước).
    await deps.rescanLeaves();
  } catch (e) {
    // Ngày lễ đã lưu: báo lỗi thì Admin thêm lại sẽ bị trùng. Vòng quét 5 phút sẽ tính lại sau.
    deps.logger.error('Tính lại công sau khi thêm Ngày lễ lỗi', { from, to, error: String(e) });
  }
  return { kind: 'ok', value: result.added.map(toDto(windowFrom)) };
}
