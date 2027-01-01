import type { HolidayDto } from '@hr-portal/contract';

/** Các Ngày lễ liền nhau cùng tên. Chỉ để hiển thị, server lưu từng ngày. */
export interface HolidayRun<T = HolidayDto> {
  name: string;
  days: T[];
}

/** Ngày kế tiếp của `YYYY-MM-DD`. */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Gộp các ngày liền nhau cùng tên (danh sách đã theo ngày); cùng tên mà cách ngày thì thành dòng riêng. */
export function runsOf<T extends Pick<HolidayDto, 'date' | 'name'>>(list: T[]): HolidayRun<T>[] {
  const runs: HolidayRun<T>[] = [];
  for (const day of list) {
    const last = runs.at(-1);
    const prev = last?.days.at(-1);
    if (last !== undefined && prev !== undefined && last.name === day.name && nextDay(prev.date) === day.date) last.days.push(day);
    else runs.push({ name: day.name, days: [day] });
  }
  return runs;
}
