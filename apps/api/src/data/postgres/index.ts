import { mkdirSync } from 'node:fs';
import type { AgentMessageStore } from '../../shared/ports/agent-messages.js';
import type { AppRepos } from '../../shared/ports/app-repos.js';
import type { Clock } from '../../shared/ports/clock.js';
import type { ExportReader } from '../../shared/ports/export-store.js';
import type { HrDataWriter } from '../../shared/ports/hr-writer.js';
import type { LoginStore } from '../../shared/ports/login.js';
import type { NotificationOutbox } from '../../shared/ports/outbox.js';
import type { PersonalAccessTokenStore } from '../../shared/ports/personal-access-tokens.js';
import { PgAdjustmentLogRepo } from './adjustment-log-repo.js';
import { PgAgentMessageStore } from './agent-message-store.js';
import { PgAttendanceRepo } from './attendance-repo.js';
import { PgBotStateRepo } from './bot-state-repo.js';
import { PgClickUpArchiveRepo } from './clickup-archive-repo.js';
import { PgClickUpUserLinkRepo } from './clickup-user-link-repo.js';
import type { Database } from './db.js';
import { PgExportStore } from './export-store.js';
import { PgLateReminderSendRepo } from './late-reminder-send-repo.js';
import { PgLoginStore } from './login-store.js';
import { PgLogworkProjectRepo } from './logwork-project-repo.js';
import { PgLogworkDraftRepo } from './logwork-draft-repo.js';
import { PgLogworkEntryRepo } from './logwork-entry-repo.js';
import { migrate } from './migrations.js';
import { PgNotificationRepo } from './notification-repo.js';
import { PgPersonalAccessTokenStore } from './personal-access-token-store.js';
import { PgEmployeeRepo, PgHolidayRepo, PgHrDataWriter, PgLeaveRepo, PgSwapWorkdayRepo } from './reference-repos.js';
import { PgRequestRepo } from './request-repo.js';
import { PgTimesheetHashRepo } from './timesheet-hash-repo.js';
import { PgUnitRepo } from './unit-repo.js';

export interface PgRepos {
  db: Database;
  repos: AppRepos;
  outbox: NotificationOutbox;
  writer: HrDataWriter;
  exportReader: ExportReader;
  loginStore: LoginStore;
  personalAccessTokens: PersonalAccessTokenStore;
  agentMessages: AgentMessageStore;
}

/** Chạy migration (`create` chuyển cho `migrate`), tạo `exportsDir` nếu chưa có, rồi dựng mọi repo trên `db`. */
export async function createPgRepos(o: {
  db: Database;
  exportsDir: string;
  baseUrl: string;
  clock: Clock;
  create?: boolean;
}): Promise<PgRepos> {
  const { db } = o;
  await migrate(db, { create: o.create });
  mkdirSync(o.exportsDir, { recursive: true });
  const notifications = new PgNotificationRepo(db, o.clock);
  const exportStore = new PgExportStore(db, o.exportsDir, o.baseUrl, o.clock);
  return {
    db,
    repos: {
      employees: new PgEmployeeRepo(db),
      leaves: new PgLeaveRepo(db),
      holidays: new PgHolidayRepo(db),
      swapWorkdays: new PgSwapWorkdayRepo(db),
      attendance: new PgAttendanceRepo(db),
      requests: new PgRequestRepo(db, o.clock),
      logs: new PgAdjustmentLogRepo(db),
      logworkEntries: new PgLogworkEntryRepo(db),
      logworkDrafts: new PgLogworkDraftRepo(db),
      logworkProjects: new PgLogworkProjectRepo(db),
      units: new PgUnitRepo(db),
      clickUpArchives: new PgClickUpArchiveRepo(db),
      clickUpUserLinks: new PgClickUpUserLinkRepo(db),
      timesheetHashes: new PgTimesheetHashRepo(db),
      lateReminderSends: new PgLateReminderSendRepo(db, o.clock),
      botState: new PgBotStateRepo(db, o.clock),
      notifications,
      exportStore,
    },
    outbox: notifications,
    writer: new PgHrDataWriter(db),
    exportReader: exportStore,
    loginStore: new PgLoginStore(db),
    personalAccessTokens: new PgPersonalAccessTokenStore(db),
    agentMessages: new PgAgentMessageStore(db, o.clock),
  };
}
