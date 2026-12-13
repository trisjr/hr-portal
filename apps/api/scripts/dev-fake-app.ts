// Chỉ dùng để dev. Không import từ `src/` production và không được nối vào `src/main.ts`.
//
// Dựng một server giả dữ liệu cho FE chạy thử khi chưa có `.env` thật (Entra, SharePoint): repo trong bộ nhớ
// của `makeTestDeps`, đăng nhập giả bằng `/dev-login`. Từ chối chạy khi `APP_ENV` khác `development`.
import { Hono } from 'hono';
import { FIXTURE_EMPLOYEES, makeTestDeps, vn } from '../src/bot/testing/fixtures.js';
import { DEFAULT_SCHEDULER_OPTIONS } from '../src/jobs/scheduler.js';
import { syncTimesheet, type TimesheetSyncTrigger } from '../src/jobs/timesheet-sync.js';
import { createReferenceData } from '../src/jobs/reference-data.js';
import { createEventHub } from '../src/realtime/hub.js';
import { withSignals } from '../src/realtime/signalling-repos.js';
import { createReportBuilder, createReportDatasetLoader } from '../src/reports/index.js';
import { createServer, webDistDir } from '../src/server.js';
import { FakeClickUp } from '../src/shared/fakes/fake-clickup.js';
import { FakeTimesheetList } from '../src/shared/fakes/fake-timesheet-list.js';
import { InMemoryEmployeeWriter } from '../src/shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../src/shared/fakes/in-memory-export-store.js';
import { instantAt, localDateOf, parseLocalDate, parseLocalTime } from '../src/shared/time.js';
import type { SiteDeps } from '../src/site/deps.js';
import { startSession } from '../src/site/session.js';
import { stubLogin } from '../src/site/testing.js';

/** Origin của Vite dev server: API đòi `Origin` của mọi POST khớp `SITE_BASE_URL`, mà proxy của Vite giữ nguyên `Origin`. */
export const DEFAULT_SITE_BASE_URL = 'http://localhost:5173';
export const DEFAULT_PORT = 3978;
/** Thứ Hai 08:05 giờ VN, trong khung check-in sáng; đồng hồ đứng yên ở đó cho tới khi gọi `/dev-clock`. */
const DEFAULT_NOW = vn('2026-12-07', '08:05');

export const DEV_ONLY = 'dev-fake chỉ chạy khi APP_ENV=development.';

/** Fail-closed: cần `APP_ENV=development` và không được có `NODE_ENV=production` (máy chủ thật thường đặt một trong hai). */
export function assertDevelopment(env: Record<string, string | undefined>): void {
  if (env.APP_ENV !== 'development') {
    throw new Error(`${DEV_ONLY} Hiện APP_ENV=${env.APP_ENV ?? '(chưa đặt)'}. Dữ liệu giả và /dev-login không được dùng ngoài dev.`);
  }
  if (env.NODE_ENV === 'production') {
    throw new Error(`${DEV_ONLY} NODE_ENV=production: đây là môi trường chạy thật, từ chối mở /dev-login.`);
  }
}

/** Vai trong `/dev-login?as=<vai>`, ứng với người trong fixture của `makeTestDeps`. */
export const DEV_ROLES = ['member', 'head', 'admin', 'ceo', 'owner', 'unknown'] as const;
export type DevRole = (typeof DEV_ROLES)[number];

const isDevRole = (value: string): value is DevRole => (DEV_ROLES as readonly string[]).includes(value);

export function createDevFakeApp(env: Record<string, string | undefined>): { app: Hono; deps: SiteDeps; baseUrl: string } {
  assertDevelopment(env);
  const baseUrl = new URL(env.SITE_BASE_URL || DEFAULT_SITE_BASE_URL).origin;
  const startRaw = env.DEV_CLOCK_START;
  const start = startRaw ? new Date(startRaw) : DEFAULT_NOW;
  if (Number.isNaN(start.getTime())) throw new Error(`DEV_CLOCK_START không hợp lệ: ${startRaw}`);

  const t = makeTestDeps(start);
  const { deps } = t;
  // Danh mục Unit gồm các Unit người giả đang thuộc, để trang Units và form Nhân viên có dữ liệu.
  t.repos.units.seedFromEmployees(FIXTURE_EMPLOYEES);
  // Ngày lễ để thử trang Ngày lễ: một chuỗi nhiều ngày đã khóa và một ngày lẻ còn sửa được, xa ngày đồng hồ đứng (07/12).
  t.repos.holidays.seed([
    { date: parseLocalDate('2026-09-01'), name: 'Quốc khánh' },
    { date: parseLocalDate('2026-09-02'), name: 'Quốc khánh' },
    { date: parseLocalDate('2026-12-31'), name: 'Tất niên' },
  ]);
  // Ngày làm thay để thử mục Ngày làm thay của trang Ngày lễ: một Thứ 7 đã khóa, một Thứ 7 còn sửa được.
  t.repos.swapWorkdays.seed([
    { date: parseLocalDate('2026-10-10'), name: 'Làm bù Quốc khánh' },
    { date: parseLocalDate('2026-12-19'), name: 'Làm bù Tết Dương lịch' },
  ]);
  // ClickUp giả có sẵn một Folder với List sprint, để thử ô Folder ClickUp của Unit (nhập 901813005462).
  const clickUp = new FakeClickUp();
  clickUp.addFolder('901813005462', [
    { id: '901800000001', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
    { id: '901800000002', name: 'Backlog' },
  ]);
  // Như `service.ts`: repo ghi phát tín hiệu realtime để thử trang Today tự cập nhật giữa hai tab.
  const events = createEventHub();
  // List Bảng giờ giả: dev-fake không chạy lịch jobs, nên `/dev-timesheet` thay cho slot 23:00 và nút sync tay chạy thẳng job.
  const timesheet = new FakeTimesheetList();
  const runTimesheetSync = (trigger: TimesheetSyncTrigger) =>
    syncTimesheet(
      { ...siteDeps, timesheet, timesheetHashes: t.repos.timesheetHashes },
      { workDate: localDateOf(t.clock.now()), mode: 'tick', now: t.clock.now(), budgetMs: DEFAULT_SCHEDULER_OPTIONS.timesheetSlotTimeoutMs, trigger },
    );
  // Bản ghi phát tín hiệu realtime; module dữ liệu nền cũng ghi qua đây khi tính lại công.
  const signalled = withSignals(
    {
      attendance: deps.attendance,
      requests: deps.requests,
      logworkEntries: deps.logworkEntries,
      logworkDrafts: t.repos.logworkDrafts,
    },
    events,
  );
  const siteDeps: SiteDeps = {
    ...deps,
    ...signalled,
    config: { ...deps.config, site: { ...deps.config.site, baseUrl } },
    reports: createReportBuilder({ rules: deps.rules, shifts: deps.config.shifts }),
    loader: createReportDatasetLoader(t.repos),
    exportReader: new InMemoryExportStore(),
    units: t.repos.units,
    referenceData: createReferenceData({
      ...deps,
      ...signalled,
      hrWriter: new InMemoryEmployeeWriter(t.repos.employees),
      holidayWriter: t.repos.holidays,
      swapWorkdayWriter: t.repos.swapWorkdays,
      refreshCache: () => Promise.resolve(),
    }),
    employeeRepo: t.repos.employees,
    // Repo trong bộ nhớ không qua cache: ghi xong là đọc thấy ngay.
    refreshCache: () => Promise.resolve(),
    clickUp,
    clickUpArchives: t.repos.clickUpArchives,
    events,
    syncTimesheetNow: (requestedBy) => ({
      kind: 'started',
      done: runTimesheetSync({ kind: 'manual', requestedBy }).catch((e: unknown) => deps.logger.error('Sync Bảng giờ tay lỗi', { error: String(e) })),
    }),
  };

  const upns: Record<DevRole, string> = {
    member: t.employee('TNM001').email,
    head: t.employee('TNM010').email,
    admin: t.employee('TNM020').email,
    ceo: t.employee('TNM030').email,
    owner: deps.config.ownerEmail,
    unknown: 'khong.quen@example.com',
  };

  const app = new Hono();
  // Phải khớp trước `createServer`: route SPA của nó nuốt mọi GET còn lại.
  app.get('/dev-login', async (c) => {
    const role = (c.req.query('as') ?? 'member').toLowerCase();
    if (!isDevRole(role)) return c.text(`Vai không hợp lệ. Chọn một trong: ${DEV_ROLES.join(', ')}.`, 400);
    await startSession(c, siteDeps.config.site, siteDeps.clock, upns[role]);
    // `theme` chuyển tiếp cho SPA ép theme khi chụp màn hình (chỉ dev).
    const theme = c.req.query('theme');
    return c.redirect(theme === 'light' || theme === 'dark' ? `/?theme=${theme}` : '/', 302);
  });
  // Tua đồng hồ giả tới `at` (`HH:MM` giờ VN của ngày đang giả, hoặc ISO đủ ngày giờ) rồi cho chạy tiếp theo giờ thật,
  // để thử trang Today tự mở, đóng khung. Xong chuyển về trang Today.
  app.get('/dev-clock', (c) => {
    const at = c.req.query('at') ?? '';
    const invalid = () => c.text('at không hợp lệ. Dùng HH:MM (giờ VN) hoặc ISO, vd 07:59 hoặc 2026-12-07T13:29:50+07:00.', 400);
    let target: Date;
    try {
      target = /^\d{2}:\d{2}$/.test(at) ? instantAt(localDateOf(t.clock.now()), parseLocalTime(at)) : new Date(at);
    } catch {
      return invalid();
    }
    if (Number.isNaN(target.getTime())) return invalid();
    t.clock.set(target);
    t.clock.run();
    return c.redirect('/', 302);
  });
  // Chạy job sync Bảng giờ (slot 23:00, ADR 0008) cho ngày đang giả vào List giả, rồi trả mọi dòng List đang giữ.
  app.get('/dev-timesheet', async (c) => {
    const workDate = localDateOf(t.clock.now());
    await runTimesheetSync({ kind: 'scheduled' });
    const rows = [...timesheet.rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId));
    return c.json({ workDate, rows });
  });
  app.route('/', createServer(siteDeps, stubLogin, { distDir: webDistDir(env) }));
  return { app, deps: siteDeps, baseUrl };
}
