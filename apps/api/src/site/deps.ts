import type { BotDeps } from '../bot/deps.js';
import type { TimesheetSyncStart } from '../jobs/types.js';
import type { ClickUpPort } from '../shared/ports/clickup.js';
import type { EventHub } from '../shared/ports/events.js';
import type { ExportReader } from '../shared/ports/export-store.js';
import type { HrDataWriter } from '../shared/ports/hr-writer.js';
import type { PersonalAccessTokenStore } from '../shared/ports/personal-access-tokens.js';
import type {
  ClickUpArchiveRepo,
  EmployeeRepo,
  HolidayWriter,
  LogworkDraftRepo,
  SwapWorkdayWriter,
  UnitRepo,
} from '../shared/ports/repos.js';
import type { ReportBuilder, ReportDatasetLoader } from '../shared/ports/reports.js';

/**
 * Mọi thứ trang site cần: handler của `src/bot/`, bộ dựng báo cáo, bộ đọc file xuất công, và chỗ ghi nhân viên
 * của trang Nhân viên (`refreshCache` để bot thấy ngay người vừa thêm), danh mục Unit. `clickUp` là `null` khi chưa
 * có `CLICKUP_ARCHIVE_TOKEN`: tính năng bản lưu ClickUp tắt hẳn (ADR 0005). `events` là hub realtime cho `/api/events` (ADR 0006).
 */
export type SiteDeps = BotDeps & {
  reports: ReportBuilder;
  loader: ReportDatasetLoader;
  exportReader: ExportReader;
  hrWriter: Pick<HrDataWriter, 'upsertEmployee'>;
  units: UnitRepo;
  /** Trang Ngày lễ ghi thẳng repo gốc; đọc vẫn qua cache (`holidays`). */
  holidayWriter: HolidayWriter;
  /** Ngày làm thay cũng ghi thẳng repo gốc, đọc qua cache (`swapWorkdays`). */
  swapWorkdayWriter: SwapWorkdayWriter;
  /** Repo nhân viên gốc, không qua cache: `/mcp` đọc chủ token ở đây mỗi request, để người vừa bị `import:hr` cho nghỉ bị chặn ngay. */
  employeeRepo: EmployeeRepo;
  refreshCache: () => Promise<void>;
  clickUp: ClickUpPort | null;
  clickUpArchives: ClickUpArchiveRepo;
  /** Bản nháp logwork (ADR 0011): chỉ site và `/mcp` dùng; job, báo cáo, xuất công không bao giờ đọc. */
  logworkDrafts: LogworkDraftRepo;
  events: EventHub;
  /** Kho token cá nhân; `null` hoặc thiếu khi `MCP_ENABLED` tắt: `/mcp` và API token trả 404 (ADR 0010). */
  personalAccessTokens?: PersonalAccessTokenStore | null;
  /** Admin chạy sync Bảng giờ ngay (`Jobs.syncTimesheetNow`); `null` hoặc thiếu khi chưa đặt `TIMESHEET_FLOW_URL`: route trả 404. */
  syncTimesheetNow?: ((requestedBy: string) => TimesheetSyncStart) | null;
};
