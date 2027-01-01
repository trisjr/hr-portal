// Chỉ dùng để dev. Không import từ `src/` production và không được nối vào `src/main.ts`.
//
// Dựng một server giả dữ liệu cho FE chạy thử khi chưa có `.env` thật (Entra, SharePoint): lõi `buildCore` của production
// trên repo trong bộ nhớ, đăng nhập giả bằng `/dev-login`. Từ chối chạy khi `APP_ENV` khác `development`.
import { Hono } from 'hono';
import type { PunchSlot } from '../src/bot/action-data.js';
import { writeDay } from '../src/bot/day-write.js';
import { emptyRecord } from '../src/bot/punches.js';
import { FIXTURE_EMPLOYEES, newRequest, OWNER_EMAIL, vn } from '../src/bot/testing/fixtures.js';
import type { ShiftName } from '../src/shared/model/attendance.js';
import type { Employee } from '../src/shared/model/employee.js';
import type { RequestStatus } from '../src/shared/model/request.js';
import { SHIFTS } from '../src/shared/testing/fixtures.js';
import { createServer, webDistDir } from '../src/server.js';
import { buildCore } from '../src/service.js';
import { FakeClickUp } from '../src/shared/fakes/fake-clickup.js';
import { FakeClock } from '../src/shared/fakes/fake-clock.js';
import { FakeLateReminderMail } from '../src/shared/fakes/fake-late-reminder-mail.js';
import { FakeTimesheetList } from '../src/shared/fakes/fake-timesheet-list.js';
import { InMemoryEmployeeWriter } from '../src/shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../src/shared/fakes/in-memory-export-store.js';
import { createInMemoryRepos } from '../src/shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from '../src/shared/fakes/recording-card-sender.js';
import { escapeHtml } from '../src/shared/html.js';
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

type LateSample = [
  personnelId: string,
  date: string,
  punches: Partial<Record<PunchSlot, string>>,
  grace?: { shift: ShiftName; status: RequestStatus },
];

/**
 * Các lần đi muộn tuần trước ngày đồng hồ đứng, để thử trang Late reminders (#335): ân hạn đã duyệt (TNM001) và đang chờ
 * (TNM002, không thuộc Unit nên không có CC), ca thành Ro sau khi In muộn (TNM003), Head đi muộn (TNM010, không có CC).
 * TNM011 chỉ muộn 5 phút nên không có trong danh sách.
 */
const LATE_SAMPLES: LateSample[] = [
  ['TNM001', '2026-12-01', { inMorning: '08:05', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' }],
  ['TNM001', '2026-12-02', { inMorning: '07:58', outMorning: '12:00', inAfternoon: '13:40', outAfternoon: '17:30' }],
  [
    'TNM001',
    '2026-12-03',
    { inMorning: '08:22', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:52' },
    { shift: 'MORNING', status: 'ACCEPTED' },
  ],
  [
    'TNM002',
    '2026-12-02',
    { inMorning: '08:18', outMorning: '12:00', inAfternoon: '13:29', outAfternoon: '17:30' },
    { shift: 'MORNING', status: 'OPEN' },
  ],
  ['TNM003', '2026-12-04', { inMorning: '07:55', outMorning: '12:00', inAfternoon: '14:17' }],
  ['TNM010', '2026-12-01', { inMorning: '08:33', outMorning: '12:00', inAfternoon: '13:28', outAfternoon: '17:30' }],
  ['TNM011', '2026-12-03', { inMorning: '08:05', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' }],
];

/** Ghi `LATE_SAMPLES` qua `writeDay` như một lượt bấm thật, nên trạng thái ca và phút thiếu hụt được tính đúng. */
async function seedLateSamples(deps: SiteDeps, employees: Employee[]): Promise<void> {
  await Promise.all(
    LATE_SAMPLES.map(async ([personnelId, date, punches, grace]) => {
      const employee = employees.find((e) => e.personnelId === personnelId)!;
      const workDate = parseLocalDate(date);
      if (grace !== undefined) await deps.requests.create(newRequest({ type: 'LATE_GRACE', personnelId, workDate, reason: 'Kẹt xe', ...grace }));
      const times = Object.fromEntries(Object.entries(punches).map(([slot, time]) => [slot, vn(date, time)]));
      await writeDay(deps, {
        employee,
        workDate,
        now: deps.clock.now(),
        actor: personnelId,
        reason: null,
        apply: () => ({ record: { ...emptyRecord(employee, workDate), ...times, sourceAudit: ['SELF'] }, changes: [] }),
      });
    }),
  );
}

/** `ready`: xong khi mọi dữ liệu mẫu đã ghi, lỗi khi không ghi được. */
export function createDevFakeApp(env: Record<string, string | undefined>): {
  app: Hono;
  deps: SiteDeps;
  baseUrl: string;
  ready: Promise<void>;
} {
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
    project: 'Dev',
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
    project: 'Dev',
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
    { id: '901800000001', name: 'Sprint 24 (11/30 - 12/13)', status: 'active' },
    { id: '901800000002', name: 'Backlog' },
  ]);
  const exportStore = new InMemoryExportStore();
  // List Bảng giờ giả: không có lịch jobs, nên `/dev-timesheet` chạy một lượt sync tay qua `jobs` của lõi thay cho slot 23:00.
  const timesheet = new FakeTimesheetList();
  const lateReminderMail = new FakeLateReminderMail();
  // Lắp như production (luật tính công, module dữ liệu nền, cache và tín hiệu realtime thật), chỉ thay adapter: thẻ chỉ
  // được thu lại, List Bảng giờ giả. Không khởi động lịch jobs: đồng hồ giả đứng yên nên lịch không chạy như thật.
  const core = buildCore(
    testConfig({
      shifts: SHIFTS,
      site: { ...testConfig().site, baseUrl },
      ownerEmail: OWNER_EMAIL,
      // Có mục `timesheet` là bật sync Bảng giờ; cổng thật được thay bằng List giả bên dưới.
      timesheet: { flowUrl: 'https://flow.example.com/timesheet', flowSecret: 'dev-timesheet-secret' },
      // Tương tự cho Mail nhắc đi muộn: mail chỉ được giữ lại, xem ở `/dev-mails`.
      lateReminder: { flowUrl: 'https://flow.example.com/late', flowSecret: 'dev-late-secret' },
    }),
    {
      repos: { ...repos, exportStore },
      cards: new RecordingCardSender(clock),
      exportReader: exportStore,
      hrWriter: new InMemoryEmployeeWriter(repos.employees),
      clickUp,
      timesheet,
      lateReminderMail,
      clock,
    },
  );

  const ready = seedLateSamples(core.siteDeps, people);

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
  // Các Mail nhắc đi muộn (ADR 0019) đáng lẽ đã gửi, mới nhất trước.
  app.get('/dev-mails', (c) => {
    const mails = lateReminderMail.mails.toReversed().map(
      ({ to, cc, subject, html }) => `<h2>${escapeHtml(subject)}</h2>
<p>To: ${escapeHtml(to)}<br>CC: ${escapeHtml(cc.join(', ')) || 'không có'}</p>
<iframe sandbox="" srcdoc="${escapeHtml(html)}" style="width: 100%; height: 640px; border: 1px solid #ccc"></iframe>`,
    );
    return c.html(`<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Mail đáng lẽ đã gửi</title></head>
<body style="font-family: sans-serif; max-width: 760px; margin: 24px auto">
${mails.length === 0 ? '<p>Chưa có mail nào. Bấm Send trên trang Late reminders rồi mở lại.</p>' : mails.join('\n')}
</body>
</html>`);
  });
  app.route('/', createServer(core.siteDeps, stubLogin, { distDir: webDistDir(env) }));
  return { app, deps: core.siteDeps, baseUrl, ready };
}
