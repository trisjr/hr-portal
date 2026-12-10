import type { HeadDailyData } from '../reports/daily/head.js';
import type { ReportInput } from '../reports/input.js';
import type { LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import type { Viewer } from '../site/viewer.js';

/**
 * Mọi thứ một khối của Overview cần. `input` là dữ liệu của báo cáo ngày hôm nay (`dailyWindow`), tải một lần cho mọi
 * khối; `input.audience` là phạm vi như báo cáo (Head: Unit mình, theo Unit trên bản ghi của ngày; còn lại toàn công ty),
 * `input.ctx.now` là lúc dựng trang.
 */
export interface OverviewContext {
  deps: SiteDeps;
  viewer: Viewer;
  input: ReportInput;
  today: LocalDate;
  /** Lịch ngày làm việc (cuối tuần, Ngày lễ của dataset), như job và báo cáo. */
  isWorkingDay: (date: LocalDate) => boolean;
  /** Hôm nay là ngày làm việc. */
  workingDay: boolean;
  /** Dữ liệu báo cáo ngày Head của hôm nay, dựng lần đầu khối nào cần rồi dùng lại; chỉ gọi khi người xem là Head. */
  headDaily: () => HeadDailyData;
}
