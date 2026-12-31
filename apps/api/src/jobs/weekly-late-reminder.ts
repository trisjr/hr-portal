// Tin nhắc đi muộn hằng tuần (#341, ADR 0019): mỗi người một tin trong chat riêng, cùng quy tắc với Mail nhắc đi muộn.
import { latePeople } from '../late-reminder/late-people.js';
import { targetLabel } from '../shared/ports/card-sender.js';
import { addDays, isoWeekOf, mondayOfIsoWeek, type LocalDate } from '../shared/time.js';
import { loadCardLog, type SendItem } from './send.js';
import type { JobContext } from './types.js';

/**
 * Tin cho mỗi người có ca đi muộn quá khung đúng giờ trong tuần (Thứ 2 đến CN) chứa `date`, ngày làm việc cuối tuần.
 * Bỏ người đã có tin ở một ngày trước đó của tuần: thêm Ngày làm thay sau khi đã gửi thì ngày cuối tuần đổi, mà khóa thẻ
 * chỉ chống trùng trong một ngày.
 */
export async function weeklyLateReminderItems(ctx: JobContext, date: LocalDate): Promise<SendItem[]> {
  const monday = mondayOfIsoWeek(isoWeekOf(date));
  const earlier: LocalDate[] = [];
  for (let d = monday; d < date; d = addDays(d, 1)) earlier.push(d);
  const [people, log] = await Promise.all([latePeople(ctx, monday, addDays(monday, 6)), loadCardLog(ctx, earlier)]);
  const reminded = new Set([...log.values()].filter((e) => e.cardKind === 'WEEKLY_LATE_REMINDER').map((e) => targetLabel(e.target)));
  return people
    .filter(({ employee }) => !reminded.has(employee.personnelId))
    .map(({ employee, lines }): SendItem => ({
      target: { kind: 'person', personnelId: employee.personnelId },
      intent: { kind: 'WEEKLY_LATE_REMINDER', workDate: date, lines },
    }));
}
