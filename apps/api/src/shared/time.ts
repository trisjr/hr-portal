import { TZDate } from '@date-fns/tz';
import { getISOWeek, getISOWeekYear } from 'date-fns';

export const BUSINESS_TZ = 'Asia/Ho_Chi_Minh';

/** Ngày theo giờ VN, dạng `YYYY-MM-DD`. */
export type LocalDate = string & { readonly __brand: 'LocalDate' };
/** Giờ trong ngày theo giờ VN, dạng `HH:MM`. */
export type LocalTime = string & { readonly __brand: 'LocalTime' };
export interface IsoWeek {
  year: number;
  week: number;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function splitDate(date: LocalDate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d!];
}

function fromUtcParts(utc: Date): LocalDate {
  return `${pad(utc.getUTCFullYear(), 4)}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}` as LocalDate;
}

export function parseLocalDate(s: string): LocalDate {
  const m = DATE_RE.exec(s);
  if (!m) throw new Error(`Ngày không hợp lệ: "${s}"`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new Error(`Ngày không tồn tại: "${s}"`);
  }
  return s as LocalDate;
}

export function parseLocalTime(s: string): LocalTime {
  if (!TIME_RE.test(s)) throw new Error(`Giờ không hợp lệ: "${s}"`);
  return s as LocalTime;
}

export function localDateOf(instant: Date): LocalDate {
  const z = new TZDate(instant.getTime(), BUSINESS_TZ);
  return `${pad(z.getFullYear(), 4)}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}` as LocalDate;
}

/** Giờ VN `HH:MM` của một thời điểm. */
export function localTimeOf(instant: Date): LocalTime {
  const z = new TZDate(instant.getTime(), BUSINESS_TZ);
  return `${pad(z.getHours())}:${pad(z.getMinutes())}` as LocalTime;
}

export function instantAt(date: LocalDate, time: LocalTime): Date {
  const [y, m, d] = splitDate(date);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(new TZDate(y, m - 1, d, hh!, mm!, BUSINESS_TZ).getTime());
}

export function addDays(date: LocalDate, n: number): LocalDate {
  const [y, m, d] = splitDate(date);
  return fromUtcParts(new Date(Date.UTC(y, m - 1, d + n)));
}

export function dayOfWeek(date: LocalDate): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  const [y, m, d] = splitDate(date);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (js === 0 ? 7 : js) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

/** Thứ 2 của tuần ISO `w` (tuần 1 là tuần chứa ngày 4/1). */
export function mondayOfIsoWeek(w: IsoWeek): LocalDate {
  const jan4 = parseLocalDate(`${w.year}-01-04`);
  return addDays(jan4, 1 - dayOfWeek(jan4) + 7 * (w.week - 1));
}

export function isoWeekOf(date: LocalDate): IsoWeek {
  const [y, m, d] = splitDate(date);
  // Nửa trưa giờ máy để không lệch ngày ở mọi múi giờ.
  const local = new Date(y, m - 1, d, 12);
  return { year: getISOWeekYear(local), week: getISOWeek(local) };
}
