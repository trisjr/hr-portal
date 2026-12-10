import { dailyWindow, weeklyWindow } from '../reports/index.js';
import type { ReportAudience, ReportDocument } from '../shared/ports/reports.js';
import { hasAdminRights } from '../shared/model/employee.js';
import { isoWeekOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from './deps.js';
import type { Viewer } from './viewer.js';

/** Owner, Admin hoặc CEO xem vai Admin; Head có Unit xem Unit mình; còn lại `null`. */
export function audienceFor(viewer: Viewer): ReportAudience | null {
  if (viewer.isOwner) return { role: 'Admin' };
  const e = viewer.employee;
  if (e === null) return null;
  if (hasAdminRights(e.role)) return { role: 'Admin' };
  if (e.role === 'Head' && e.unit !== null) return { role: 'Head', unit: e.unit };
  return null;
}

/** Dựng báo cáo tại thời điểm gọi. Logwork đọc từ dữ liệu của bot, không gọi ClickUp. */
export async function loadReport(
  deps: SiteDeps,
  r: { period: 'DAILY' | 'WEEKLY'; audience: ReportAudience; date: LocalDate },
): Promise<ReportDocument> {
  const ctx = { now: deps.clock.now(), goLiveDate: deps.config.goLiveDate };
  if (r.period === 'DAILY') {
    const w = dailyWindow(r.date);
    return deps.reports.daily(r.audience, await deps.loader.load(w.from, w.to), r.date, ctx);
  }
  const week = isoWeekOf(r.date);
  const w = weeklyWindow(week);
  return deps.reports.weekly(r.audience, await deps.loader.load(w.from, w.to), week, ctx);
}
