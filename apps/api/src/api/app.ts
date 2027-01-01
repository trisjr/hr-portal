import {
  ACTION_VERBS,
  ADMIN_ONLY,
  ATTENDANCE_DETAIL_FORBIDDEN,
  EMPLOYEES_FORBIDDEN,
  OVERVIEW_FORBIDDEN,
  REPORT_FORBIDDEN,
} from '@hr-portal/contract';
import type {
  AdminEmployeeOptionDto,
  AdminTimesheetSyncDto,
  ApiError,
  AttendanceDetailDto,
  AttendanceTableDto,
  ApprovalListDto,
  ApprovalListItemDto,
  ClickUpSyncWeekDto,
  EmployeeErrorDto,
  LogworkMonthDto,
  MeDto,
  OverviewDto,
  PersonalAccessTokenDto,
  ReportDto,
  TodayDto,
  UnitErrorDto,
} from '@hr-portal/contract';
import { Hono, type Context, type HonoRequest } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { exportMonth } from '../bot/commands/export.js';
import { REMOVED_VERB_MESSAGE, REMOVED_VERBS } from '../bot/action-data.js';
import { routeAction } from '../bot/router.js';
import { hasAdminRights } from '../shared/model/employee.js';
import type { HrRequest } from '../shared/model/request.js';
import { parseIsoWeek } from '../shared/model/clickup-archive.js';
import { localDateOf, parseLocalDate, type LocalDate } from '../shared/time.js';
import { audienceFor, loadReport } from '../site/reports.js';
import type { SiteDeps } from '../site/deps.js';
import { pendingForViewer } from '../site/pending.js';
import { readSessionAndRenew } from '../site/session.js';
import { resolveViewer, type Viewer } from '../site/viewer.js';
import { proxyOptions } from './admin.js';
import { adminClickUpSync } from './admin-clickup-sync.js';
import { approvalDetailView } from './approvals.js';
import { attendanceDetailDto, attendanceTable, attendanceScope, BAD_RANGE, parseRange } from './attendance-detail.js';
import { openEvents } from './events.js';
import { lateReminderMonth, lateReminderPreview, sendLateReminder } from './late-reminders.js';
import { canReadLogwork, logworkMonth, logworkPeople, parseMonth } from './logwork.js';
import { permissionsOf } from './permissions.js';
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  PERSONAL_ACCESS_TOKENS_FORBIDDEN,
  type TokenOwner,
} from './personal-access-tokens.js';
import { CLICKUP_OWN_ONLY, clickUpWeek, currentIsoWeek, setClickUpSync, syncOwnWeek, type ClickUpSiteDeps } from './clickup-sync.js';
import { addProject, PROJECT_NOT_FOUND, projectList, reorderProjects, updateProject, type ProjectWrite } from './logwork-projects.js';
import {
  addEmployee,
  canManageEmployees,
  employeeList,
  importEmployees,
  MAX_IMPORT_BYTES,
  updateEmployee,
} from './employees.js';
import {
  ACTION_FAILED,
  LOGWORK_FORBIDDEN,
  UNKNOWN_ACTION,
  UNKNOWN_VIEWER,
} from './messages.js';
import { toActionDto, toDto } from './serialize.js';
import { loadOverview } from '../overview/overview.js';
import { clientIp } from '../site/client-ip.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { canUsePersonalAccessTokens } from '../shared/model/personal-access-token.js';
import { todayPage } from './today.js';
import { addHolidays, BAD_YEAR, deleteHolidays, holidayList, parseYear, renameHolidays, type HolidayWrite } from './holidays.js';
import { addSwapWorkday, deleteSwapWorkday, renameSwapWorkday, swapWorkdayList } from './swap-workdays.js';
import { addUnit, removeUnit, renameUnit, setUnitActive, unitList, type UnitWrite } from './units.js';

const UNAUTHENTICATED = 'Not signed in.';
const BAD_ORIGIN = 'Invalid request.';
const NOT_FOUND = 'Not found.';
const BAD_BODY = 'Request body must be a JSON object.';
const BAD_MONTH = 'Month must be in YYYY-MM format, e.g. 2026-11.';
const BAD_SEND = 'Request body must have version and lastSendId.';
const NO_FILE = 'No file selected.';
const FILE_TOO_LARGE = 'File exceeds 2 MB.';
const EMPLOYEE_NOT_FOUND = 'Employee not found.';
const UNIT_NOT_FOUND = 'Unit not found.';
export const TIMESHEET_SYNC_BUSY = 'A timesheet sync is already running. Try again when it finishes.';

const invalid = (errors: string[]): EmployeeErrorDto => ({
  error: errors.length === 1 ? errors[0]! : `${errors.length} errors found, nothing was saved.`,
  errors,
});

export type ApiEnv = { Variables: { viewer: Viewer } };

// Chọn trường tường minh: không đưa nguyên `HrRequest` hay `Employee` ra JSON.
const listItem = ({ request, requesterName }: { request: HrRequest; requesterName: string }): ApprovalListItemDto => ({
  requestId: request.requestId,
  requesterName,
  type: request.type,
  date: request.workDate,
  shift: request.shift,
});

/** Body JSON là object thường (không mảng, không null); không phân tích được thì `null`. */
async function readJsonObject(req: HonoRequest): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Tầng JSON `/api/*`, cùng phiên `hr_session` với site. Khác site: không phiên → 401 JSON
 * (không redirect), POST/PUT/DELETE sai `Origin` → 403 JSON. Đăng nhập vẫn qua `/auth/*` của site.
 */
export function createApi(deps: SiteDeps): Hono<ApiEnv> {
  const { site } = deps.config;
  const origin = new URL(site.baseUrl).origin;
  const app = new Hono<ApiEnv>();

  app.use('/api/*', async (c, next) => {
    if (['POST', 'PUT', 'DELETE'].includes(c.req.method) && c.req.header('Origin') !== origin) {
      return c.json({ error: BAD_ORIGIN } satisfies ApiError, 403);
    }
    const upn = await readSessionAndRenew(c, site, deps.clock);
    if (upn === null) return c.json({ error: UNAUTHENTICATED } satisfies ApiError, 401);
    c.set('viewer', await resolveViewer(deps, upn));
    await next();
  });

  app.get('/api/me', (c) => {
    const viewer = c.get('viewer');
    const { upn, employee, isOwner } = viewer;
    const me: MeDto = {
      upn,
      isOwner,
      clickUpArchiveEnabled: deps.clickUp !== null,
      logworkMcpEnabled: (deps.personalAccessTokens ?? null) !== null,
      timesheetSyncEnabled: (deps.syncTimesheetNow ?? null) !== null,
      can: permissionsOf(viewer),
      employee: employee && {
        personnelId: employee.personnelId,
        fullName: employee.fullName,
        role: employee.role,
        unit: employee.unit?.name ?? null,
      },
    };
    return c.json(me);
  });

  // Realtime (ADR 0006): stream SSE chỉ gửi tín hiệu.
  app.get('/api/events', (c) => openEvents(c, deps));

  // Người không nhận ra (kể cả owner) không có việc cá nhân: trang trống thay vì lỗi.
  app.get('/api/today', async (c) => {
    const { employee } = c.get('viewer');
    const now = deps.clock.now();
    const { morning, afternoon } = deps.config.shifts;
    const day = {
      shifts: { morning: { start: morning.start, end: morning.end }, afternoon: { start: afternoon.start, end: afternoon.end } },
      now: now.toISOString(),
    };
    if (employee === null) {
      const sources = { hasProxyPunch: false };
      return c.json({
        punches: [],
        pending: [],
        dayOff: null,
        shiftsOnLeave: [],
        timeOff: null,
        holidays: [],
        sources,
        ...day,
        nextChangeAt: null,
      } satisfies TodayDto);
    }
    const page = await todayPage(deps, employee, now);
    const today: TodayDto = {
      punches: page.punches.map((v) => ({ view: toDto(v) })),
      pending: page.pending.map(listItem),
      dayOff: page.dayOff,
      shiftsOnLeave: page.shiftsOnLeave,
      timeOff: page.timeOff && {
        ...page.timeOff,
        next: {
          ...page.timeOff.next,
          startsAt: page.timeOff.next.startsAt.toISOString(),
          checkInOpensAt: page.timeOff.next.checkInOpensAt.toISOString(),
        },
      },
      holidays: page.holidays.map(({ date, name }) => ({ date, name })),
      sources: page.sources,
      ...day,
      nextChangeAt: page.nextChangeAt?.toISOString() ?? null,
    };
    return c.json(today);
  });

  app.get('/api/approvals', async (c) => {
    const { employee } = c.get('viewer');
    const pending = employee === null ? [] : await pendingForViewer(deps, employee, localDateOf(deps.clock.now()));
    const list: ApprovalListDto = { items: pending.map(listItem) };
    return c.json(list);
  });

  app.get('/api/approvals/:id', async (c) => {
    const view = await approvalDetailView(deps, c.get('viewer').employee, c.req.param('id'));
    if (view === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    return c.json(toDto(view));
  });

  app.get('/api/reports/:period/:date', async (c) => {
    const { period, date } = c.req.param();
    let day: LocalDate;
    try {
      day = parseLocalDate(date);
    } catch {
      return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    }
    if (period !== 'ngay' && period !== 'tuan') return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const audience = audienceFor(c.get('viewer'));
    if (audience === null) return c.json({ error: REPORT_FORBIDDEN } satisfies ApiError, 403);
    const doc = await loadReport(deps, { period: period === 'ngay' ? 'DAILY' : 'WEEKLY', audience, date: day });
    const report: ReportDto = doc;
    return c.json(report);
  });

  // Trang Overview (#203): hôm nay trong phạm vi người xem, cùng quyền với báo cáo.
  app.get('/api/overview', async (c) => {
    const overview: OverviewDto | null = await loadOverview(deps, c.get('viewer'));
    if (overview === null) return c.json({ error: OVERVIEW_FORBIDDEN } satisfies ApiError, 403);
    return c.json(overview);
  });

  // Bộ chọn người của trang Logwork (#60).
  app.get('/api/logwork-people', async (c) => {
    const { employee } = c.get('viewer');
    if (employee === null) return c.json({ error: UNKNOWN_VIEWER } satisfies ApiError, 403);
    return c.json(await logworkPeople(deps, employee));
  });

  // Trang Logwork (#59): của người xem, hoặc `?person=` là người người xem được đọc (#60).
  app.get('/api/logwork/:month', async (c) => {
    const { employee } = c.get('viewer');
    if (employee === null) return c.json({ error: UNKNOWN_VIEWER } satisfies ApiError, 403);
    const month = parseMonth(c.req.param('month'));
    if (month === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const personnelId = c.req.query('person') ?? employee.personnelId;
    const target =
      personnelId === employee.personnelId
        ? employee
        : (await deps.employees.list()).find((e) => e.personnelId === personnelId);
    if (target === undefined) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    if (!canReadLogwork(employee, target)) return c.json({ error: LOGWORK_FORBIDDEN } satisfies ApiError, 403);
    const owner = target.personnelId === employee.personnelId;
    const page: LogworkMonthDto = await logworkMonth(deps, target, month, deps.clock.now(), { owner });
    return c.json(page);
  });

  // Trang Attendance detail (#133, #186): bảng mọi người trong phạm vi, và mốc của một người một ngày kèm Thiết bị bấm, chỉ xem (ADR 0007).
  const attendanceDay = (c: Context<ApiEnv>): LocalDate | null => {
    try {
      return parseLocalDate(c.req.param('date') ?? '');
    } catch {
      return null;
    }
  };

  app.get('/api/attendance-detail', async (c) => {
    const inScope = attendanceScope(c.get('viewer').employee);
    if (inScope === null) return c.json({ error: ATTENDANCE_DETAIL_FORBIDDEN } satisfies ApiError, 403);
    const range = parseRange(c.req.query('from'), c.req.query('to'));
    if (range === null) return c.json({ error: BAD_RANGE } satisfies ApiError, 400);
    const table: AttendanceTableDto = await attendanceTable(deps, range, inScope);
    return c.json(table);
  });

  app.get('/api/attendance-detail/:date/:personnelId', async (c) => {
    const inScope = attendanceScope(c.get('viewer').employee);
    if (inScope === null) return c.json({ error: ATTENDANCE_DETAIL_FORBIDDEN } satisfies ApiError, 403);
    const date = attendanceDay(c);
    const record = date === null ? null : await deps.attendance.get(recordIdOf(date, c.req.param('personnelId')));
    if (record === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    if (!inScope(record.unit)) return c.json({ error: ATTENDANCE_DETAIL_FORBIDDEN } satisfies ApiError, 403);
    const detail: AttendanceDetailDto = attendanceDetailDto(record);
    return c.json(detail);
  });

  app.post('/api/actions', async (c) => {
    const { employee } = c.get('viewer');
    if (employee === null) return c.json({ error: UNKNOWN_VIEWER } satisfies ApiError, 403);
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    if (typeof body.verb === 'string' && REMOVED_VERBS.has(body.verb)) {
      return c.json({ error: REMOVED_VERB_MESSAGE } satisfies ApiError, 400);
    }
    if (typeof body.verb !== 'string' || !(ACTION_VERBS as readonly string[]).includes(body.verb)) {
      return c.json({ error: UNKNOWN_ACTION } satisfies ApiError, 400);
    }
    // Như site: chỉ nhận giá trị chuỗi, bỏ qua số/object/mảng/null.
    const data: Record<string, string> = {};
    for (const [key, value] of Object.entries(body)) if (typeof value === 'string') data[key] = value;
    try {
      // Thiết bị bấm (ADR 0007): IP lấy như giới hạn đăng nhập, chỉ tin X-Forwarded-For từ proxy tin cậy.
      const device = { ip: clientIp(c, site.trustPrivateProxy), userAgent: c.req.header('User-Agent') ?? null };
      return c.json(toActionDto(await routeAction(deps, { actor: employee, verb: body.verb, data, device })));
    } catch (e) {
      deps.logger.error('Lỗi xử lý thao tác', {
        actor: employee.personnelId,
        verb: body.verb,
        message: e instanceof Error ? e.message : String(e),
      });
      return c.json({ error: ACTION_FAILED } satisfies ApiError, 500);
    }
  });

  // Sync ClickUp của chính người xem (ADR 0005). Không có `CLICKUP_ARCHIVE_TOKEN` thì như không có route.
  // `/api/clickup-sync/*` của Hono khớp cả `/api/clickup-sync`.
  app.use('/api/clickup-sync/*', async (c, next) => {
    if (deps.clickUp === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const employee = c.get('viewer').employee;
    if (employee === null) return c.json({ error: UNKNOWN_VIEWER } satisfies ApiError, 403);
    // Chỉ xem, sync tuần của chính mình; Admin sync hộ người khác qua route riêng.
    const person = c.req.query('person');
    if (person !== undefined && person !== employee.personnelId) {
      return c.json({ error: CLICKUP_OWN_ONLY } satisfies ApiError, 403);
    }
    await next();
  });
  const clickUpDeps = deps as ClickUpSiteDeps;

  app.get('/api/clickup-sync', async (c) => {
    const page: ClickUpSyncWeekDto = await clickUpWeek(clickUpDeps, c.get('viewer').employee!, currentIsoWeek(deps));
    return c.json(page);
  });

  app.get('/api/clickup-sync/:week', async (c) => {
    const week = parseIsoWeek(c.req.param('week'));
    if (week === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const page: ClickUpSyncWeekDto = await clickUpWeek(clickUpDeps, c.get('viewer').employee!, week);
    return c.json(page);
  });

  app.put('/api/clickup-sync', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const result = await setClickUpSync(clickUpDeps, c.get('viewer').employee!, body);
    return result.kind === 'ok' ? c.json(result.value) : c.json({ error: result.error } satisfies ApiError, 400);
  });

  app.post('/api/clickup-sync/:week', async (c) => {
    const week = parseIsoWeek(c.req.param('week'));
    if (week === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const result = await syncOwnWeek(clickUpDeps, c.get('viewer').employee!, week);
    return result.kind === 'ok' ? c.json(result.value) : c.json({ error: result.error } satisfies ApiError, 400);
  });

  // Token cá nhân của chính người xem (ADR 0010). `MCP_ENABLED` tắt thì như không có route.
  // `/api/personal-tokens/*` của Hono khớp cả `/api/personal-tokens`.
  app.use('/api/personal-tokens/*', async (c, next) => {
    if (!deps.personalAccessTokens) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    if (!canUsePersonalAccessTokens(c.get('viewer').employee)) {
      return c.json({ error: PERSONAL_ACCESS_TOKENS_FORBIDDEN } satisfies ApiError, 403);
    }
    await next();
  });

  app.get('/api/personal-tokens', async (c) => {
    const store = deps.personalAccessTokens!;
    const list: PersonalAccessTokenDto[] = await listPersonalAccessTokens({ store, clock: deps.clock }, c.get('viewer') as TokenOwner);
    return c.json(list);
  });

  app.post('/api/personal-tokens', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const store = deps.personalAccessTokens!;
    const result = await createPersonalAccessToken({ store, clock: deps.clock }, c.get('viewer') as TokenOwner, body);
    if (result.kind === 'ok') return c.json(result.value);
    return c.json({ error: result.error } satisfies ApiError, result.kind === 'forbidden' ? 403 : 400);
  });

  // Chỉ thu hồi token của chính mình: id của người khác trả 404 như id không có thật.
  app.delete('/api/personal-tokens/:id', async (c) => {
    const id = c.req.param('id');
    const revoked = await deps.personalAccessTokens!.revoke(c.get('viewer').employee!.personnelId, id, deps.clock.now());
    return revoked ? c.json({ id }) : c.json({ error: NOT_FOUND } satisfies ApiError, 404);
  });

  // Trang Nhân viên: owner (kể cả khi không có hồ sơ), Admin và CEO.
  app.use('/api/employees/*', async (c, next) => {
    if (!canManageEmployees(c.get('viewer'))) return c.json({ error: EMPLOYEES_FORBIDDEN } satisfies ApiError, 403);
    await next();
  });

  app.get('/api/employees', async (c) => c.json(await employeeList(deps)));

  app.post('/api/employees', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const result = await addEmployee(deps, body);
    return result.kind === 'ok' ? c.json(result.value) : c.json(invalid(result.errors), 400);
  });

  app.put('/api/employees/:personnelId', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const result = await updateEmployee(deps, c.req.param('personnelId'), body);
    switch (result.kind) {
      case 'ok':
        return c.json(result.value);
      case 'invalid':
        return c.json(invalid(result.errors), 400);
      case 'not-found':
        return c.json({ error: EMPLOYEE_NOT_FOUND } satisfies ApiError, 404);
    }
  });

  app.post(
    '/api/employees/import',
    bodyLimit({ maxSize: MAX_IMPORT_BYTES, onError: (c) => c.json(invalid([FILE_TOO_LARGE]), 413) }),
    async (c) => {
      const form = await c.req.parseBody().catch(() => null);
      const file = form?.file;
      if (!(file instanceof File)) return c.json(invalid([NO_FILE]), 400);
      const result = await importEmployees(deps, file);
      return result.kind === 'ok' ? c.json(result.value) : c.json(invalid(result.errors), 400);
    },
  );

  // Danh mục Unit (ADR 0004): cùng quyền trang Nhân viên, nên owner không có hồ sơ cũng dùng được.
  // `/api/units/*` của Hono khớp cả `/api/units` lẫn `/api/units/:id`.
  app.use('/api/units/*', async (c, next) => {
    if (!canManageEmployees(c.get('viewer'))) return c.json({ error: EMPLOYEES_FORBIDDEN } satisfies ApiError, 403);
    await next();
  });

  const unitReply = (c: Context<ApiEnv>, result: UnitWrite) => {
    switch (result.kind) {
      case 'ok':
        return c.json(result.value);
      case 'invalid':
        return c.json(
          (result.field === undefined ? { error: result.error } : { error: result.error, field: result.field }) satisfies UnitErrorDto,
          400,
        );
      case 'not-found':
        return c.json({ error: UNIT_NOT_FOUND } satisfies ApiError, 404);
    }
  };

  app.get('/api/units', async (c) => c.json(await unitList(deps)));

  app.post('/api/units', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return unitReply(c, await addUnit(deps, body));
  });

  app.put('/api/units/:id', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    // Body có `active`: ngừng dùng hoặc dùng lại; không có: đổi tên.
    const id = c.req.param('id');
    return unitReply(c, 'active' in body ? await setUnitActive(deps, id, body) : await renameUnit(deps, id, body));
  });

  app.delete('/api/units/:id', async (c) => {
    const id = c.req.param('id');
    const result = await removeUnit(deps, id);
    return result.kind === 'removed' ? c.json({ id }) : unitReply(c, result);
  });

  // Ngày lễ (#112): cùng quyền trang Nhân viên và Unit. `/api/holidays/*` của Hono khớp cả `/api/holidays`.
  app.use('/api/holidays/*', async (c, next) => {
    if (!canManageEmployees(c.get('viewer'))) return c.json({ error: EMPLOYEES_FORBIDDEN } satisfies ApiError, 403);
    await next();
  });

  app.get('/api/holidays', async (c) => {
    const year = parseYear(c.req.query('year'));
    if (year === null) return c.json({ error: BAD_YEAR } satisfies ApiError, 400);
    return c.json(await holidayList(deps, year));
  });

  app.post('/api/holidays', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const result = await addHolidays(deps, body);
    return result.kind === 'ok' ? c.json(result.value) : c.json(result.error, 400);
  });

  const holidayReply = <T,>(c: Context<ApiEnv>, result: HolidayWrite<T>) =>
    result.kind === 'ok' ? c.json(result.value) : c.json(result.error, result.kind === 'not-found' ? 404 : 400);

  app.put('/api/holidays', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return holidayReply(c, await renameHolidays(deps, body));
  });

  app.delete('/api/holidays', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return holidayReply(c, await deleteHolidays(deps, body));
  });

  // Ngày làm thay (ADR 0015): cùng quyền, cùng khung sửa được như Ngày lễ.
  app.use('/api/swap-workdays/*', async (c, next) => {
    if (!canManageEmployees(c.get('viewer'))) return c.json({ error: EMPLOYEES_FORBIDDEN } satisfies ApiError, 403);
    await next();
  });

  app.get('/api/swap-workdays', async (c) => {
    const year = parseYear(c.req.query('year'));
    if (year === null) return c.json({ error: BAD_YEAR } satisfies ApiError, 400);
    return c.json(await swapWorkdayList(deps, year));
  });

  const swapWorkdayRoute = (
    method: 'post' | 'put' | 'delete',
    run: (body: Record<string, unknown>) => Promise<HolidayWrite<unknown>>,
  ) =>
    app[method]('/api/swap-workdays', async (c) => {
      const body = await readJsonObject(c.req);
      if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
      return holidayReply(c, await run(body));
    });
  swapWorkdayRoute('post', (body) => addSwapWorkday(deps, body));
  swapWorkdayRoute('put', (body) => renameSwapWorkday(deps, body));
  swapWorkdayRoute('delete', (body) => deleteSwapWorkday(deps, body));

  app.use('/api/admin/*', async (c, next) => {
    const { employee } = c.get('viewer');
    if (employee === null || !hasAdminRights(employee.role)) return c.json({ error: ADMIN_ONLY } satisfies ApiError, 403);
    await next();
  });

  app.get('/api/admin/employees', async (c) => {
    const options: AdminEmployeeOptionDto[] = await proxyOptions(deps);
    return c.json(options);
  });

  app.post('/api/admin/export', async (c) => {
    const body = await readJsonObject(c.req);
    const match = typeof body?.month === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(body.month) : null;
    if (match === null) return c.json({ error: BAD_MONTH } satisfies ApiError, 400);
    // Admin hoặc CEO đã được middleware `/api/admin/*` bảo đảm; `exportMonth` nhận `MM/YYYY`.
    const result = await exportMonth(deps, c.get('viewer').employee!, `${match[2]}/${match[1]}`);
    return c.json(toActionDto(result));
  });

  // Admin hoặc CEO sync ClickUp một tuần cho một Unit hoặc một người (ADR 0005). Không có `CLICKUP_ARCHIVE_TOKEN` thì như không có route.
  app.post('/api/admin/clickup-sync', async (c) => {
    if (deps.clickUp === null) return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    const result = await adminClickUpSync(clickUpDeps, body);
    return result.kind === 'ok' ? c.json(result.value) : c.json({ error: result.error } satisfies ApiError, 400);
  });

  // Admin chạy sync Bảng giờ ngay (ADR 0008): chạy nền, kết quả báo vào Nhóm Admin. Không đặt `TIMESHEET_FLOW_URL` thì như không có route.
  app.post('/api/admin/timesheet-sync', (c) => {
    const start = deps.syncTimesheetNow ?? null;
    const result = start === null ? { kind: 'off' as const } : start(c.get('viewer').employee!.fullName);
    switch (result.kind) {
      case 'off':
        return c.json({ error: NOT_FOUND } satisfies ApiError, 404);
      case 'busy':
        return c.json({ error: TIMESHEET_SYNC_BUSY } satisfies ApiError, 409);
      case 'started':
        return c.json({ status: 'started' } satisfies AdminTimesheetSyncDto, 202);
    }
  });

  // Trang Late reminders (#335): ai đi muộn trong tháng, Admin và CEO qua middleware `/api/admin/*`.
  app.get('/api/admin/late-reminders/:month', async (c) => {
    const month = parseMonth(c.req.param('month'));
    if (month === null) return c.json({ error: BAD_MONTH } satisfies ApiError, 400);
    return c.json(await lateReminderMonth(deps, month));
  });

  app.get('/api/admin/late-reminders/:month/:personnelId/preview', async (c) => {
    const month = parseMonth(c.req.param('month'));
    if (month === null) return c.json({ error: BAD_MONTH } satisfies ApiError, 400);
    const preview = await lateReminderPreview(deps, month, c.req.param('personnelId'));
    return preview.kind === 'ok' ? c.json(preview.value) : c.json({ error: preview.reason } satisfies ApiError, 404);
  });

  // Gửi Mail nhắc đi muộn cho một người (ADR 0019): trả 200 kèm kết quả của lượt gửi, kể cả khi gửi lỗi.
  app.post('/api/admin/late-reminders/:month/:personnelId/send', async (c) => {
    const month = parseMonth(c.req.param('month'));
    if (month === null) return c.json({ error: BAD_MONTH } satisfies ApiError, 400);
    const { version, lastSendId } = (await readJsonObject(c.req)) ?? {};
    if (typeof version !== 'string' || (typeof lastSendId !== 'string' && lastSendId !== null)) {
      return c.json({ error: BAD_SEND } satisfies ApiError, 400);
    }
    const sentBy = c.get('viewer').employee!.personnelId;
    const result = await sendLateReminder(deps, month, c.req.param('personnelId'), { version, lastSendId }, sentBy);
    if (result.kind === 'ok') return c.json(result.value);
    return c.json({ error: result.reason } satisfies ApiError, result.kind === 'none' ? 404 : 409);
  });

  // Dự án logwork (#67): chỉ Admin, qua middleware `/api/admin/*`.
  const projectReply = <T,>(c: Context<ApiEnv>, result: ProjectWrite<T>) => {
    switch (result.kind) {
      case 'ok':
        return c.json(result.value as object);
      case 'invalid':
        return c.json({ error: result.error } satisfies ApiError, 400);
      case 'not-found':
        return c.json({ error: PROJECT_NOT_FOUND } satisfies ApiError, 404);
    }
  };

  app.get('/api/admin/logwork-projects', async (c) => c.json(await projectList(deps)));

  app.post('/api/admin/logwork-projects', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return projectReply(c, await addProject(deps, body));
  });

  app.post('/api/admin/logwork-projects/reorder', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return projectReply(c, await reorderProjects(deps, body));
  });

  app.put('/api/admin/logwork-projects/:id', async (c) => {
    const body = await readJsonObject(c.req);
    if (body === null) return c.json({ error: BAD_BODY } satisfies ApiError, 400);
    return projectReply(c, await updateProject(deps, c.req.param('id'), body));
  });

  // Đường dẫn /api lạ (sau lớp phiên): 404 JSON, không để rơi sang fallback của SPA.
  app.all('/api/*', (c) => c.json({ error: NOT_FOUND } satisfies ApiError, 404));

  return app;
}
