// Chỉ dùng để dev. Không import từ `src/` production và không được nối vào `src/main.ts`.
//
// Dựng một server giả dữ liệu cho FE chạy thử khi chưa có `.env` thật (Entra, SharePoint): lõi `buildCore` của production
// trên repo trong bộ nhớ, đăng nhập giả bằng `/dev-login`. Từ chối chạy khi `APP_ENV` khác `development`.
import { Hono } from 'hono';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../src/bot/testing/fixtures.js';
import { SHIFTS } from '../src/shared/testing/fixtures.js';
import { createServer, webDistDir } from '../src/server.js';
import { buildCore } from '../src/service.js';
import { FakeClickUp } from '../src/shared/fakes/fake-clickup.js';
import { FakeClock } from '../src/shared/fakes/fake-clock.js';
import { FakeTimesheetList } from '../src/shared/fakes/fake-timesheet-list.js';
import { InMemoryEmployeeWriter } from '../src/shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../src/shared/fakes/in-memory-export-store.js';
import { createInMemoryRepos } from '../src/shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from '../src/shared/fakes/recording-card-sender.js';
import { testConfig } from '../src/shared/testing/config.js';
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

/** Vai trong `/dev-login?as=<vai>`, ứng với người trong `FIXTURE_EMPLOYEES` (owner là `OWNER_EMAIL`). */
export const DEV_ROLES = ['member', 'head', 'admin', 'ceo', 'owner', 'unknown'] as const;
export type DevRole = (typeof DEV_ROLES)[number];

const isDevRole = (value: string): value is DevRole => (DEV_ROLES as readonly string[]).includes(value);

export function createDevFakeApp(env: Record<string, string | undefined>): { app: Hono; deps: SiteDeps; baseUrl: string } {
  assertDevelopment(env);
  const baseUrl = new URL(env.SITE_BASE_URL || DEFAULT_SITE_BASE_URL).origin;
  const startRaw = env.DEV_CLOCK_START;
  const start = startRaw ? new Date(startRaw) : DEFAULT_NOW;
  if (Number.isNaN(start.getTime())) throw new Error(`DEV_CLOCK_START không hợp lệ: ${startRaw}`);

  const clock = new FakeClock(start);
  const repos = createInMemoryRepos(clock);
  const people = repos.employees.seed(FIXTURE_EMPLOYEES);
  // Danh mục Unit gồm các Unit người giả đang thuộc, để trang Units và form Nhân viên có dữ liệu.
  repos.units.seedFromEmployees(people);
  // Ngày lễ để thử trang Ngày lễ: một chuỗi nhiều ngày đã khóa và một ngày lẻ còn sửa được, xa ngày đồng hồ đứng (07/12).
  repos.holidays.seed([
    { date: parseLocalDate('2026-09-01'), name: 'Quốc khánh' },
    { date: parseLocalDate('2026-09-02'), name: 'Quốc khánh' },
    { date: parseLocalDate('2026-12-31'), name: 'Tất niên' },
  ]);
  // Ngày làm thay để thử mục Ngày làm thay của trang Ngày lễ: một Thứ 7 đã khóa, một Thứ 7 còn sửa được.
  repos.swapWorkdays.seed([
    { date: parseLocalDate('2026-10-10'), name: 'Làm bù Quốc khánh' },
    { date: parseLocalDate('2026-12-19'), name: 'Làm bù Tết Dương lịch' },
  ]);
  // Một dòng logwork có Chi tiết nhiều dòng để thử trạng thái thu gọn, mở ra của Chi tiết trên trang Logwork (#291).
  // Repo trong bộ nhớ ghi ngay khi gọi nên không cần chờ.
  void repos.logworkEntries.add({
    personnelId: 'TNM001',
    workDate: parseLocalDate('2026-12-04'),
    addedAt: vn('2026-12-04', '17:10'),
    category: 'Dev',
    content: 'Rebuild the Today page',
    links: ['https://github.com/tenomad/hr-portal/pull/1118'],
    detail: [
      'Cách làm: tách DayRing thành component riêng, dữ liệu lấy từ /api/today.',
      'Vướng: khung giờ chiều lệch 1 phút khi đổi múi giờ.',
      '',
      'Kết quả: xong phần hiển thị, còn test trên mobile.',
      'Bước tiếp: review với HR.',
    ].join('\n'),
  });
  // Một bản nháp agent ghi ngoài ca có Chi tiết nhiều dòng, để thử Chi tiết ở khu chờ xác nhận và form sửa bản nháp (#292).
  void repos.logworkDrafts.add({
    personnelId: 'TNM001',
    createdAt: vn('2026-12-06', '21:30'),
    category: 'Dev',
    content: 'Fix MCP draft retry',
    links: ['https://github.com/tenomad/hr-portal/pull/1130'],
    detail: [
      'Cách làm: so sánh cả Chi tiết khi agent gọi lại cùng requestId.',
      'Vướng: agent cũ không gửi detail.',
      '',
      'Kết quả: gọi lại khác Chi tiết thì báo lỗi, không ghi gì.',
    ].join('\n'),
    tokenId: 'dev-token',
    requestId: 'dev-draft-1',
  });
  // ClickUp giả có sẵn một Folder với List sprint, để thử ô Folder ClickUp của Unit (nhập 901813005462).
  const clickUp = new FakeClickUp();
  clickUp.addFolder('901813005462', [
    { id: '901800000001', name: 'Sprint 24 (30/11 - 13/12)', status: 'active' },
    { id: '901800000002', name: 'Backlog' },
  ]);
  const exportStore = new InMemoryExportStore();
  // List Bảng giờ giả: không có lịch jobs, nên `/dev-timesheet` chạy một lượt sync tay qua `jobs` của lõi thay cho slot 23:00.
  const timesheet = new FakeTimesheetList();
  // Lắp như production (luật tính công, module dữ liệu nền, cache và tín hiệu realtime thật), chỉ thay adapter: thẻ chỉ
  // được thu lại, List Bảng giờ giả. Không khởi động lịch jobs: đồng hồ giả đứng yên nên lịch không chạy như thật.
  const core = buildCore(
    testConfig({
      shifts: SHIFTS,
      site: { ...testConfig().site, baseUrl },
      ownerEmail: OWNER_EMAIL,
      // Có mục `timesheet` là bật sync Bảng giờ; cổng thật được thay bằng List giả bên dưới.
      timesheet: { flowUrl: 'https://flow.example.com/timesheet', flowSecret: 'dev-timesheet-secret' },
    }),
    {
      repos: { ...repos, exportStore },
      cards: new RecordingCardSender(clock),
      exportReader: exportStore,
      hrWriter: new InMemoryEmployeeWriter(repos.employees),
      clickUp,
      timesheet,
      clock,
    },
  );

  const emailOf = (personnelId: string) => people.find((p) => p.personnelId === personnelId)!.email;
  const upns: Record<DevRole, string> = {
    member: emailOf('TNM001'),
    head: emailOf('TNM010'),
    admin: emailOf('TNM020'),
    ceo: emailOf('TNM030'),
    owner: OWNER_EMAIL,
    unknown: 'khong.quen@example.com',
  };

  const app = new Hono();
  // Phải khớp trước `createServer`: route SPA của nó nuốt mọi GET còn lại.
  app.get('/dev-login', async (c) => {
    const role = (c.req.query('as') ?? 'member').toLowerCase();
    if (!isDevRole(role)) return c.text(`Vai không hợp lệ. Chọn một trong: ${DEV_ROLES.join(', ')}.`, 400);
    await startSession(c, core.siteDeps.config.site, core.siteDeps.clock, upns[role]);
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
      target = /^\d{2}:\d{2}$/.test(at) ? instantAt(localDateOf(clock.now()), parseLocalTime(at)) : new Date(at);
    } catch {
      return invalid();
    }
    if (Number.isNaN(target.getTime())) return invalid();
    clock.set(target);
    clock.run();
    return c.redirect('/', 302);
  });
  // Chạy sync Bảng giờ (ADR 0008) qua `jobs` của lõi như nút sync tay, cho ngày đang giả vào List giả, rồi trả mọi
  // dòng List đang giữ.
  app.get('/dev-timesheet', async (c) => {
    const workDate = localDateOf(clock.now());
    const run = core.jobs.syncTimesheetNow('dev-timesheet');
    if (run.kind !== 'started') return c.text(`Không chạy được sync Bảng giờ (${run.kind}).`, 409);
    await run.done;
    const rows = [...timesheet.rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId));
    return c.json({ workDate, rows });
  });
  app.route('/', createServer(core.siteDeps, stubLogin, { distDir: webDistDir(env) }));
  return { app, deps: core.siteDeps, baseUrl };
}
