import type { Config } from '../shared/config.js';
import type { AttendanceRules } from '../shared/ports/attendance-rules.js';
import type { CardSender } from '../shared/ports/card-sender.js';
import type { Clock } from '../shared/ports/clock.js';
import type { LogworkSource } from '../shared/ports/logwork.js';
import type { MonthlyExporter } from '../shared/ports/reports.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  BotStateRepo,
  EmployeeRepo,
  HolidayRepo,
  LeaveRepo,
  LogworkCategoryRepo,
  LogworkDraftRepo,
  LogworkEntryRepo,
  RequestRepo,
  SwapWorkdayRepo,
} from '../shared/ports/repos.js';
import type { RescanLeaves } from '../shared/ports/rescan.js';
import type { ActionResult } from './view.js';

export interface BotLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface BotDeps {
  clock: Clock;
  rules: AttendanceRules;
  logwork: LogworkSource;
  cards: CardSender;
  exporter: MonthlyExporter;
  rescanLeaves: RescanLeaves;
  logger: BotLogger;
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo;
  swapWorkdays: SwapWorkdayRepo;
  attendance: AttendanceRepo;
  requests: RequestRepo;
  logs: AdjustmentLogRepo;
  botState: BotStateRepo;
  logworkEntries: LogworkEntryRepo;
  logworkCategories: LogworkCategoryRepo;
  config: Pick<Config, 'shifts' | 'goLiveDate' | 'site' | 'ownerEmail'>;
}

/**
 * `BotDeps` kèm bản nháp logwork (ADR 0011): chỉ lượt bấm từ site và `/mcp` dùng. Bản nháp không nằm trong `BotDeps`
 * để job, báo cáo, xuất công không bao giờ thấy.
 */
export type DraftDeps = BotDeps & { logworkDrafts: LogworkDraftRepo };

/** Lỗi, từ chối, yêu cầu không hợp lệ: chỉ báo người bấm, không đổi màn hình đang xem. */
export const notice = (text: string): ActionResult => ({ kind: 'message', text });
