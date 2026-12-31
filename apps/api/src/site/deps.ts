import type { BotDeps } from '../bot/deps.js';
import type { TimesheetSyncStart } from '../jobs/types.js';
import type { AgentMessageStore } from '../shared/ports/agent-messages.js';
import type { ClickUpPort } from '../shared/ports/clickup.js';
import type { EventHub } from '../shared/ports/events.js';
import type { ExportReader } from '../shared/ports/export-store.js';
import type { LateReminderMailPort } from '../shared/ports/late-reminder-mail.js';
import type { PersonalAccessTokenStore } from '../shared/ports/personal-access-tokens.js';
import type { ReferenceDataWriter } from '../shared/ports/reference-data.js';
import type {
  ClickUpArchiveRepo,
  ClickUpUserLinkRepo,
  EmployeeRepo,
  LateReminderSendRepo,
  LogworkDraftRepo,
  UnitRepo,
} from '../shared/ports/repos.js';
import type { ReportBuilder, ReportDatasetLoader } from '../shared/ports/reports.js';

/**
 * Mọi thứ trang site cần: handler của `src/bot/`, bộ dựng báo cáo, bộ đọc file xuất công, chỗ ghi dữ liệu nền
 * (`referenceData`), danh mục Unit. `clickUp` là `null` khi chưa
 * có `CLICKUP_ARCHIVE_TOKEN`: tính năng bản lưu ClickUp tắt hẳn (ADR 0005). `events` là hub realtime cho `/api/events` (ADR 0006).
 */
export type SiteDeps = BotDeps & {
  reports: ReportBuilder;
  loader: ReportDatasetLoader;
  exportReader: ExportReader;
  /** Danh mục Unit, không có `rename`: đổi tên Unit đi qua `referenceData.renameUnit` để cache Nhân viên mang tên mới. */
  units: Omit<UnitRepo, 'rename'>;
  /** Ghi Nhân viên, Ngày lễ, Ngày làm thay, tên Unit: tự làm mới cache và tính lại công; đọc vẫn qua cache (`employees`, `holidays`, `swapWorkdays`). */
  referenceData: ReferenceDataWriter;
  /** Repo nhân viên gốc, không qua cache: `/mcp` đọc chủ token ở đây mỗi request, để người vừa bị `import:hr` cho nghỉ bị chặn ngay. */
  employeeRepo: EmployeeRepo;
  clickUp: ClickUpPort | null;
  clickUpArchives: ClickUpArchiveRepo;
  /** Tài khoản ClickUp đã khớp theo email, để gán bản lưu ClickUp (ADR 0016). */
  clickUpUserLinks: ClickUpUserLinkRepo;
  /** Bản nháp logwork (ADR 0011): chỉ site và `/mcp` dùng; job, báo cáo, xuất công không bao giờ đọc. */
  logworkDrafts: LogworkDraftRepo;
  events: EventHub;
  /** ID group chat Nhóm Admin (`NOTIFY_ADMIN_CHAT_ID`), `null` khi chưa cấu hình: không bao giờ được là Nhóm dự án (ADR 0018). */
  adminChatId: string | null;
  /** Kho token cá nhân; `null` hoặc thiếu khi `MCP_ENABLED` tắt: `/mcp` và API token trả 404 (ADR 0010). */
  personalAccessTokens?: PersonalAccessTokenStore | null;
  /** Kho Tin agent và cách báo dispatcher gửi ngay (ADR 0018); `null` hoặc thiếu thì `/mcp` không có tool gửi tin. */
  agentMessages?: { store: AgentMessageStore; kick: () => void } | null;
  /** Admin chạy sync Bảng giờ ngay (`Jobs.syncTimesheetNow`); `null` hoặc thiếu khi chưa đặt `TIMESHEET_FLOW_URL`: route trả 404. */
  syncTimesheetNow?: ((requestedBy: string) => TimesheetSyncStart) | null;
  /** Flow gửi Mail nhắc đi muộn (ADR 0019); `null` khi chưa đặt `LATE_REMINDER_FLOW_URL`: chỉ xem được, không gửi được. */
  lateReminderMail: LateReminderMailPort | null;
  lateReminderSends: LateReminderSendRepo;
};
