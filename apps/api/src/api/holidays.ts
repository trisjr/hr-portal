import type { HolidayDeleteDto, HolidayDto, HolidayErrorDto } from '@hr-portal/contract';
import { refreshRecords } from '../jobs/refresh.js';
import { calendarWindow, openRange } from '../jobs/schedule.js';
import { formatDate } from '../shared/format.js';
import { addDays, parseLocalDate, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

export const BAD_YEAR = 'Year must be in YYYY format, e.g. 2026.';

export const MAX_NAME = 100;
const MAX_DAYS = 31;
const NAME_REQUIRED = 'Enter a holiday name.';
const NAME_TOO_LONG = `Holiday name must be at most ${MAX_NAME} characters.`;
const DATES_REQUIRED = 'Pick a start date and an end date.';
const END_BEFORE_START = 'The end date must be on or after the start date.';
const TOO_MANY_DAYS = `A holiday can span at most ${MAX_DAYS} days.`;
const PICK_HOLIDAYS = 'Pick at least one holiday.';
export const locked = (from: LocalDate) => `Days before ${formatDate(from)} can no longer be changed.`;
export const clashing = (dates: LocalDate[]) => `Already a holiday: ${dates.map(formatDate).join(', ')}.`;
export const swapClashing = (dates: LocalDate[]) => `Already a swap workday: ${dates.map(formatDate).join(', ')}.`;
const notHolidays = (dates: LocalDate[]) => `Not a holiday: ${dates.map(formatDate).join(', ')}.`;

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
  const from = calendarWindow(deps.clock.now()).from;
  const holidays = await deps.holidays.listInRange(parseLocalDate(`${year}-01-01`), parseLocalDate(`${year}-12-31`));
  return holidays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map(toDto(from));
}

/** Tên đã cắt khoảng trắng: không trống, tối đa 100 ký tự; sai thì câu lỗi (mặc định câu của Ngày lễ). */
export function nameOf(
  value: unknown,
  messages: { required: string; tooLong: string } = { required: NAME_REQUIRED, tooLong: NAME_TOO_LONG },
): { name: string } | { error: string } {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name === '') return { error: messages.required };
  if (name.length > MAX_NAME) return { error: messages.tooLong };
  return { name };
}

/**
 * Lượt quét chỉ tính lại từ đầu khoảng còn mở; tháng trước đã chốt thì ngày của tháng đó (vẫn sửa được) nằm ngoài. Tính
 * lại riêng các ngày đó, chỉ chính ngày bị đổi: quy tắc ngày chỉ xét Ngày lễ của chính ngày (R31).
 */
export async function recomputeClosedDays(deps: SiteDeps, dates: LocalDate[]): Promise<void> {
  const now = deps.clock.now();
  const openFrom = openRange(now, deps.config.goLiveDate).from;
  const closed = dates.filter((d) => d < openFrom).sort();
  if (closed.length === 0) return;
  const set = new Set(closed);
  await refreshRecords(deps, { from: closed[0]!, to: closed.at(-1)!, only: (_, d) => set.has(d) }, now);
}

/** Ngày `YYYY-MM-DD` có thật; sai dạng hoặc không phải chuỗi thì `null`. */
export function dateOf(value: unknown): LocalDate | null {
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
  deps: SiteDeps,
  body: Record<string, unknown>,
): Promise<HolidayAdd> {
  const invalid = (field: HolidayErrorDto['field'], error: string): HolidayAdd => ({ kind: 'invalid', error: { error, field } });
  const name = nameOf(body.name);
  if ('error' in name) return invalid('name', name.error);
  const from = dateOf(body.from);
  const to = dateOf(body.to);
  if (from === null || to === null) return invalid('dates', DATES_REQUIRED);
  if (to < from) return invalid('dates', END_BEFORE_START);
  const dates: LocalDate[] = [];
  for (let d = from; d <= to && dates.length <= MAX_DAYS; d = addDays(d, 1)) dates.push(d);
  if (dates.length > MAX_DAYS) return invalid('dates', TOO_MANY_DAYS);
  const windowFrom = calendarWindow(deps.clock.now()).from;
  if (from < windowFrom) return invalid('dates', locked(windowFrom));

  const result = await deps.holidayWriter.addDates(dates, name.name);
  if ('clash' in result) return invalid('dates', clashing(result.clash));
  if ('swapWorkdayClash' in result) return invalid('dates', swapClashing(result.swapWorkdayClash));
  try {
    // Làm mới cache rồi tính lại các ngày bị ảnh hưởng (lượt quét tự làm mới cache trước).
    await deps.rescanLeaves();
    await recomputeClosedDays(deps, dates);
  } catch (e) {
    // Ngày lễ đã lưu: báo lỗi thì Admin thêm lại sẽ bị trùng. Vòng quét 5 phút sẽ tính lại sau.
    deps.logger.error('Tính lại công sau khi thêm Ngày lễ lỗi', { from, to, error: String(e) });
  }
  return { kind: 'ok', value: result.added.map(toDto(windowFrom)) };
}

export type HolidayWrite<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'invalid'; error: HolidayErrorDto }
  | { kind: 'not-found'; error: HolidayErrorDto };

/**
 * `dates` của body đổi tên hoặc xóa: mảng không rỗng các ngày có thật, không ngày nào trước ngày 1 tháng trước (giờ VN).
 * Trả các ngày cùng mốc khung sửa được, hoặc lỗi.
 */
function editableDates(
  deps: Pick<SiteDeps, 'clock'>,
  raw: unknown,
): { dates: LocalDate[]; windowFrom: LocalDate } | { error: HolidayErrorDto } {
  const dates = Array.isArray(raw) ? raw.map(dateOf) : [];
  if (dates.length === 0 || dates.includes(null)) return { error: { error: PICK_HOLIDAYS, field: 'dates' } };
  const windowFrom = calendarWindow(deps.clock.now()).from;
  if ((dates as LocalDate[]).some((d) => d < windowFrom)) return { error: { error: locked(windowFrom), field: 'dates' } };
  return { dates: dates as LocalDate[], windowFrom };
}

/**
 * Đổi tên mọi Ngày lễ trong `dates` thành `name` (cùng luật tên như khi thêm), tất cả hoặc không: có ngày ngoài khung sửa
 * được thì 400, có ngày không phải Ngày lễ thì 404. Chỉ làm mới cache, không tính lại công.
 */
export async function renameHolidays(
  deps: Pick<SiteDeps, 'holidayWriter' | 'clock' | 'refreshCache' | 'logger'>,
  body: Record<string, unknown>,
): Promise<HolidayWrite<HolidayDto[]>> {
  const name = nameOf(body.name);
  if ('error' in name) return { kind: 'invalid', error: { error: name.error, field: 'name' } };
  const parsed = editableDates(deps, body.dates);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const result = await deps.holidayWriter.renameDates(parsed.dates, name.name);
  if ('missing' in result) return { kind: 'not-found', error: { error: notHolidays(result.missing), field: 'dates' } };
  try {
    await deps.refreshCache();
  } catch (e) {
    // Tên đã lưu: vòng làm mới cache 5 phút sẽ đọc lại sau.
    deps.logger.error('Làm mới cache sau khi đổi tên Ngày lễ lỗi', { dates: parsed.dates, error: String(e) });
  }
  return { kind: 'ok', value: result.renamed.map(toDto(parsed.windowFrom)) };
}

/**
 * Xóa mọi Ngày lễ trong `dates`, tất cả hoặc không như khi đổi tên. Xóa xong quét lại ngay để các ngày đã qua trở về
 * cách tính thường, không chờ vòng 5 phút; không gửi thông báo.
 */
export async function deleteHolidays(
  deps: SiteDeps,
  body: Record<string, unknown>,
): Promise<HolidayWrite<HolidayDeleteDto>> {
  const parsed = editableDates(deps, body.dates);
  if ('error' in parsed) return { kind: 'invalid', error: parsed.error };
  const result = await deps.holidayWriter.deleteDates(parsed.dates);
  if ('missing' in result) return { kind: 'not-found', error: { error: notHolidays(result.missing), field: 'dates' } };
  try {
    // Làm mới cache rồi tính lại các ngày bị ảnh hưởng (lượt quét tự làm mới cache trước).
    await deps.rescanLeaves();
    await recomputeClosedDays(deps, result.deleted);
  } catch (e) {
    // Ngày lễ đã xóa: báo lỗi thì Admin xóa lại sẽ nhận 404. Vòng quét 5 phút sẽ tính lại sau.
    deps.logger.error('Tính lại công sau khi xóa Ngày lễ lỗi', { dates: result.deleted, error: String(e) });
  }
  return { kind: 'ok', value: { dates: result.deleted } };
}
