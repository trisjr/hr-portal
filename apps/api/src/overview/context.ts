import type { ReportInput } from '../reports/input.js';
import type { ReportAudience } from '../shared/ports/reports.js';
import type { LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import type { Viewer } from '../site/viewer.js';

/**
 * Mọi thứ một khối của Overview cần. `input` là dữ liệu của báo cáo ngày hôm nay (`dailyWindow`), tải một lần cho mọi
 * khối; `audience` là phạm vi như báo cáo (Head: Unit mình, theo Unit trên bản ghi của ngày; còn lại toàn công ty).
 */
export interface OverviewContext {
  deps: SiteDeps;
  viewer: Viewer;
  audience: ReportAudience;
  input: ReportInput;
  today: LocalDate;
  now: Date;
}
