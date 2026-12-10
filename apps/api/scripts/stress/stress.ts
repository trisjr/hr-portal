// Lõi stress test cho UAT #7 và DoD P2 D9. Design mục 2: "mất lượt bấm khi nhiều người bấm cùng lúc" là thất bại;
// mục 5: mọi lượt ghi một bản ghi đi qua hàng đợi theo RecordID và ETag.
//
// Gọi thẳng handler bấm thẻ (`routeAction`) trong process. Store nào là do nơi gọi dựng `BotDeps`:
// `run.ts` và test đều dùng Postgres trong bộ nhớ (PGlite). Định nghĩa "lượt" và thước đo: tests/uat/README.md.
import { loadDayContext } from '../../src/bot/day-write.js';
import type { BotDeps } from '../../src/bot/deps.js';
import { routeAction } from '../../src/bot/router.js';
import { attendanceRules } from '../../src/domain/index.js';
import { createLogworkSource } from '../../src/data/logwork-source.js';
import { InMemoryBotStateRepo, InMemoryEmployeeRepo, InMemoryLogworkDraftRepo } from '../../src/shared/fakes/in-memory-repos.js';
import { RecordingCardSender } from '../../src/shared/fakes/recording-card-sender.js';
import { loadCalendar } from '../../src/shared/calendar.js';
import type { Clock } from '../../src/shared/ports/clock.js';
import { recordIdOf, type AttendanceRecord } from '../../src/shared/model/attendance.js';
import type { Employee } from '../../src/shared/model/employee.js';
import type { Unit } from '../../src/shared/model/unit.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  HolidayRepo,
  LeaveRepo,
  LogworkCategoryRepo,
  LogworkEntryRepo,
  RequestRepo,
  SwapWorkdayRepo,
  UnitRepo,
} from '../../src/shared/ports/repos.js';
import { addDays, instantAt, parseLocalTime, type LocalDate } from '../../src/shared/time.js';

export const STRESS_SIZE = 25;
export const STRESS_UNIT = 'STRESS';
/** Head của Unit STRESS. */
export const STRESS_HEAD = 'STRESS-24';
/** Admin: chấm công hộ. */
export const STRESS_ADMIN = 'STRESS-25';
/** Chủ bản ghi của kịch bản 25 lượt vào 1 bản ghi. */
export const SAME_RECORD_PERSON = 'STRESS-01';

const pid = (i: number) => `STRESS-${String(i + 1).padStart(2, '0')}`;
export const STRESS_IDS: string[] = Array.from({ length: STRESS_SIZE }, (_, i) => pid(i));

/**
 * 25 nhân viên giả, chỉ dùng trong repo nhân viên trong bộ nhớ (không ghi `HR_Employees` thật).
 * STRESS-01..23 là Member của Unit STRESS, STRESS-24 là Head, STRESS-25 là Admin.
 */
export function stressEmployees(startDate: LocalDate, unit: Unit): Omit<Employee, 'id'>[] {
  return STRESS_IDS.map((personnelId) => ({
    personnelId,
    fullName: `Stress ${personnelId.slice(-2)}`,
    email: `${personnelId.toLowerCase()}@stress.invalid`,
    unit: personnelId === STRESS_ADMIN ? null : unit,
    role: personnelId === STRESS_HEAD ? 'Head' : personnelId === STRESS_ADMIN ? 'Admin' : 'Member',
    attendanceRequired: true,
    logworkRequired: false,
    active: true,
    startDate,
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
  }));
}

export interface StressStores {
  attendance: AttendanceRepo;
  requests: RequestRepo;
  logs: AdjustmentLogRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo;
  swapWorkdays: SwapWorkdayRepo;
  logworkEntries: LogworkEntryRepo;
  logworkCategories: LogworkCategoryRepo;
}

/**
 * `BotDeps` cho stress: bản ghi, đơn, log, nghỉ phép, ngày lễ đi qua `stores` (repo Postgres);
 * nhân viên STRESS và nhật ký thẻ nằm trong bộ nhớ (`shared`, dùng chung giữa các instance); thẻ chỉ ghi lại trong
 * bộ nhớ, không gửi đi đâu; logwork đọc dòng trong `stores` (người STRESS không phải logwork).
 */
export function stressDeps(
  stores: StressStores,
  shared: { employees: InMemoryEmployeeRepo; botState: InMemoryBotStateRepo },
  o: { clock: Clock; config: BotDeps['config']; logger: BotDeps['logger'] },
): BotDeps {
  return {
    clock: o.clock,
    rules: attendanceRules,
    logwork: createLogworkSource(stores.logworkEntries),
    cards: new RecordingCardSender(o.clock),
    exporter: { export: () => Promise.reject(new Error('Stress test không xuất bảng công')) },
    rescanLeaves: () => Promise.resolve(),
    logger: o.logger,
    employees: shared.employees,
    botState: shared.botState,
    config: o.config,
    attendance: stores.attendance,
    requests: stores.requests,
    logs: stores.logs,
    leaves: stores.leaves,
    holidays: stores.holidays,
    swapWorkdays: stores.swapWorkdays,
    logworkEntries: stores.logworkEntries,
    logworkCategories: stores.logworkCategories,
  };
}

/** Tạo Unit STRESS trong catalogue Postgres: bản ghi chấm công có khóa ngoại `unit_id` tới `units`. */
export async function createStressUnit(units: UnitRepo): Promise<Unit> {
  const added = await units.add(STRESS_UNIT);
  if (!added) throw new Error(`Unit ${STRESS_UNIT} đã tồn tại`);
  return { id: added.id, name: added.name };
}

/** Repo nhân viên và nhật ký thẻ trong bộ nhớ, đã có 25 người STRESS. */
export function stressIdentities(clock: Clock, startDate: LocalDate, unit: Unit) {
  const employees = new InMemoryEmployeeRepo();
  employees.seed(stressEmployees(startDate, unit));
  return { employees, botState: new InMemoryBotStateRepo(clock) };
}

/**
 * Ngày làm việc đầu tiên từ `from` mà chưa có bản ghi STRESS nào, để mỗi lần chạy tạo bản ghi mới.
 * Bỏ ngày không làm việc theo lịch (Ngày lễ, Ngày làm thay).
 */
export async function findFreshWorkDate(deps: BotDeps, from: LocalDate, maxTries = 60): Promise<LocalDate> {
  for (let i = 0; i < maxTries; i++) {
    const date = addDays(from, i);
    const calendar = await loadCalendar(deps, date, addDays(date, 31));
    if (!deps.rules.isWorkingDay(date, calendar)) continue;
    const records = await deps.attendance.listInRange(date, date);
    if (!records.some((r) => STRESS_IDS.includes(r.personnelId))) return date;
  }
  throw new Error(`Không tìm được ngày làm việc trống trong ${maxTries} ngày từ ${from}`);
}

interface Turn {
  label: string;
  personnelId: string;
  at: Date;
  verb: string;
  data: Record<string, unknown>;
}

export interface TurnOutcome {
  label: string;
  status: 'view' | 'notice' | 'rejected';
  detail: string;
}

export interface ScenarioReport {
  name: string;
  turns: number;
  /** Promise của handler reject (lỗi chưa được bắt). */
  rejected: TurnOutcome[];
  /** Handler trả message thay vì thẻ: lỗi, từ chối, hoặc báo lỗi ghi. */
  notices: TurnOutcome[];
  /** Bản ghi hoặc log không khớp kỳ vọng. */
  problems: string[];
  /** Số dòng `HR_Adjustment_Logs` của các bản ghi trong kịch bản, và số dòng kỳ vọng. */
  logLines: { actual: number; expected: number };
  ok: boolean;
}

export interface StressReport {
  workDate: LocalDate;
  crowd: ScenarioReport;
  sameRecord: ScenarioReport;
  /** Dữ liệu đã tạo, để người chạy quyết định xóa (script không tự xóa). */
  created: { recordIds: string[]; requestIds: string[]; logRecordIds: string[] };
  ok: boolean;
}

const at = (date: LocalDate, time: string, plusMinutes = 0) =>
  new Date(instantAt(date, parseLocalTime(time)).getTime() + plusMinutes * 60_000);

const punchData = (
  personnelId: string,
  workDate: LocalDate,
  card: 'CHECK_IN' | 'CHECK_OUT',
  shift: 'MORNING' | 'AFTERNOON',
) => ({
  verb: 'punch',
  personnelId,
  workDate,
  card,
  shift,
  choice: 'confirm',
});

/**
 * Chạy mọi lượt cùng lúc. Lượt thứ i dùng `instances[i % n]` (n > 1 giả lập nhiều process cùng ghi một list).
 * Mỗi lượt có giờ riêng: handler đọc giờ qua `deps.clock`, còn repo dùng chung.
 */
async function burst(instances: BotDeps[], turns: Turn[]): Promise<TurnOutcome[]> {
  const employees = await instances[0]!.employees.list();
  // Stress chỉ bấm thẻ, không có bản nháp logwork: một kho rỗng cho cả đợt.
  const logworkDrafts = new InMemoryLogworkDraftRepo();
  return Promise.all(
    turns.map(async (t, i): Promise<TurnOutcome> => {
      const deps: BotDeps = { ...instances[i % instances.length]!, clock: { now: () => t.at } };
      try {
        const actor = employees.find((e) => e.personnelId === t.personnelId);
        if (actor === undefined) throw new Error(`Không có nhân viên ${t.personnelId}`);
        const r = await routeAction({ ...deps, logworkDrafts }, { actor, verb: t.verb, data: t.data });
        return { label: t.label, status: r.kind === 'view' ? 'view' : 'notice', detail: r.kind === 'message' ? r.text : '' };
      } catch (e) {
        return { label: t.label, status: 'rejected', detail: String(e) };
      }
    }),
  );
}

function report(name: string, outcomes: TurnOutcome[], problems: string[], logLines: ScenarioReport['logLines']): ScenarioReport {
  const rejected = outcomes.filter((o) => o.status === 'rejected');
  const notices = outcomes.filter((o) => o.status === 'notice');
  if (logLines.actual !== logLines.expected) {
    problems.push(`Số dòng log điều chỉnh: ${logLines.actual}, kỳ vọng ${logLines.expected}`);
  }
  return {
    name,
    turns: outcomes.length,
    rejected,
    notices,
    problems,
    logLines,
    ok: rejected.length === 0 && notices.length === 0 && problems.length === 0,
  };
}

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Kịch bản 1: 25 người cùng bấm Check-in sáng, mỗi người một bản ghi mới. */
export async function runCrowd(instances: BotDeps[], workDate: LocalDate): Promise<ScenarioReport> {
  const deps = instances[0]!;
  const problems: string[] = [];
  const before = (await deps.attendance.listInRange(workDate, workDate)).filter((r) => STRESS_IDS.includes(r.personnelId));
  if (before.length > 0) problems.push(`Đã có ${before.length} bản ghi STRESS trước khi chạy; chọn ngày khác`);

  const expected = new Map(STRESS_IDS.map((p, i) => [p, at(workDate, '08:00', i)]));
  const outcomes = await burst(
    instances,
    STRESS_IDS.map((p) => ({
      label: `Check-in sáng ${p}`,
      personnelId: p,
      at: expected.get(p)!,
      verb: 'punch',
      data: punchData(p, workDate, 'CHECK_IN', 'MORNING'),
    })),
  );

  const records = (await deps.attendance.listInRange(workDate, workDate)).filter((r) => STRESS_IDS.includes(r.personnelId));
  for (const [p, inAt] of expected) {
    const found = records.filter((r) => r.personnelId === p);
    if (found.length !== 1) {
      problems.push(`${recordIdOf(workDate, p)}: có ${found.length} bản ghi, kỳ vọng 1`);
      continue;
    }
    const r = found[0]!;
    if (r.recordId !== recordIdOf(workDate, p)) problems.push(`${p}: RecordID ${r.recordId}`);
    if (!sameTime(r.inMorning, inAt)) problems.push(`${r.recordId}: In sáng ${String(r.inMorning?.toISOString())}, kỳ vọng ${inAt.toISOString()}`);
    if (!r.sourceAudit.includes('SELF')) problems.push(`${r.recordId}: thiếu SourceAudit SELF`);
  }
  const ids = new Set(STRESS_IDS.map((p) => recordIdOf(workDate, p)));
  const logs = (await deps.logs.listInRange(workDate, workDate)).filter((l) => ids.has(l.recordId));
  // Tự bấm không ghi log điều chỉnh (design mục 6).
  return report('25 người cùng bấm Check-in sáng', outcomes, problems, { actual: logs.length, expected: 0 });
}

/** Số lượt chấm hộ In chiều trong kịch bản 2: tổng 25 = 1 Check-out chiều + 1 chấm hộ Out sáng + 23 chấm hộ In chiều. */
export const PROXY_TURNS = STRESS_SIZE - 2;

/**
 * Kịch bản 2: 25 lượt cùng lúc vào bản ghi của STRESS-01. Chuẩn bị (tuần tự, không tính lượt): Check-in sáng. Cả 25 lượt
 * chạy lúc 18:05. Lượt: Check-out chiều tự bấm (Out chiều = 18:05), Admin chấm hộ Out sáng 12:00, và 23 lượt Admin chấm
 * hộ "1 nhân viên" ghi đè In chiều với 23 giờ khác nhau. Mỗi mốc chỉ do một loại lượt ghi, nên kết quả cuối không phụ
 * thuộc thứ tự; 23 dòng log chấm hộ In chiều phải nối thành một chuỗi giá trị cũ → mới duy nhất (không ai ghi đè mất ai).
 */
export async function runSameRecord(instances: BotDeps[], workDate: LocalDate): Promise<ScenarioReport> {
  const deps = instances[0]!;
  const owner = SAME_RECORD_PERSON;
  const recordId = recordIdOf(workDate, owner);
  const problems: string[] = [];

  // Chuẩn bị, tuần tự.
  const setup = await burst([deps], [
    { label: 'Chuẩn bị: Check-in sáng', personnelId: owner, at: at(workDate, '08:10'), verb: 'punch', data: punchData(owner, workDate, 'CHECK_IN', 'MORNING') },
  ]);
  const prepared = await deps.attendance.get(recordId);
  if (setup.some((o) => o.status !== 'view') || prepared?.inMorning == null) {
    problems.push(`Chuẩn bị không xong: ${JSON.stringify(setup)}`);
    return report('25 lượt vào 1 bản ghi', [], problems, { actual: 0, expected: 0 });
  }
  if (prepared.outMorning !== null || prepared.inAfternoon !== null || prepared.outAfternoon !== null) {
    problems.push(`${recordId} đã có mốc khác ngoài In sáng trước khi chạy; chọn ngày khác`);
  }

  const burstAt = at(workDate, '18:05');
  const proxyTimes = Array.from({ length: PROXY_TURNS }, (_, k) => at(workDate, '13:31', k));
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = (k: number) => {
    const total = 13 * 60 + 31 + k;
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  };
  const turns: Turn[] = [
    { label: 'Check-out chiều', personnelId: owner, at: burstAt, verb: 'punch', data: punchData(owner, workDate, 'CHECK_OUT', 'AFTERNOON') },
    {
      label: 'Chấm hộ Out sáng 12:00',
      personnelId: STRESS_ADMIN,
      at: burstAt,
      verb: 'proxy',
      data: { mode: 'one', personnelId: owner, slot: 'outMorning', workDate, time: '12:00', reason: 'stress Out sáng' },
    },
    ...proxyTimes.map((_, k): Turn => ({
      label: `Chấm hộ In chiều ${hhmm(k)}`,
      personnelId: STRESS_ADMIN,
      at: burstAt,
      verb: 'proxy',
      data: { mode: 'one', personnelId: owner, slot: 'inAfternoon', workDate, time: hhmm(k), reason: `stress lượt ${k + 1}` },
    })),
  ];
  const outcomes = await burst(instances, turns);

  const final = await deps.attendance.get(recordId);
  const logs = (await deps.logs.listInRange(workDate, workDate)).filter((l) => l.recordId === recordId);
  const proxyLogs = logs.filter((l) => l.source === 'ADMIN_PROXY' && l.field === 'InAfternoon');
  const outMorningLogs = logs.filter((l) => l.source === 'ADMIN_PROXY' && l.field === 'OutMorning');
  const other = logs.filter((l) => !proxyLogs.includes(l) && !outMorningLogs.includes(l));

  if (final === null) {
    problems.push(`${recordId}: không còn bản ghi`);
  } else {
    if (!sameTime(final.inMorning, prepared.inMorning)) problems.push(`${recordId}: In sáng bị đổi`);
    if (!sameTime(final.outMorning, at(workDate, '12:00'))) problems.push(`${recordId}: Out sáng ${String(final.outMorning?.toISOString())}, kỳ vọng 12:00 do chấm hộ`);
    if (!sameTime(final.outAfternoon, burstAt)) problems.push(`${recordId}: Out chiều ${String(final.outAfternoon?.toISOString())}, kỳ vọng ${burstAt.toISOString()} do tự bấm`);
    for (const s of ['SELF', 'ADMIN_PROXY'] as const) {
      if (!final.sourceAudit.includes(s)) problems.push(`${recordId}: SourceAudit thiếu ${s}`);
    }
    problems.push(...checkProxyChain(proxyLogs, proxyTimes, final));
    problems.push(...(await checkComputed(deps, final, burstAt)));
  }
  if (outMorningLogs.length !== 1 || outMorningLogs[0]!.oldValue !== null) {
    problems.push(`Log chấm hộ Out sáng: ${JSON.stringify(outMorningLogs)}, kỳ vọng đúng 1 dòng từ trống`);
  }
  if (other.length > 0) problems.push(`Log ngoài dự kiến: ${JSON.stringify(other)}`);
  return report('25 lượt cùng lúc vào 1 bản ghi', outcomes, problems, { actual: logs.length, expected: 1 + PROXY_TURNS });
}

/**
 * 23 lượt chấm hộ ghi đè cùng mốc. Lượt nào cũng thấy kết quả của lượt trước nó thì các dòng log nối thành đúng một chuỗi:
 * giá trị mới đôi một khác nhau và đủ 23 giờ đã gửi; đúng một dòng có giá trị cũ trống; mỗi giá trị cũ khác trống là giá
 * trị mới của đúng một dòng khác; mốc cuối là giá trị mới không làm giá trị cũ của dòng nào. Hai lượt cùng đọc một bản ghi
 * rồi cùng ghi (mất lượt) sẽ để lại hai dòng cùng giá trị cũ.
 */
export function checkProxyChain(
  logs: { oldValue: string | null; newValue: string | null }[],
  sentTimes: Date[],
  final: AttendanceRecord,
): string[] {
  const problems: string[] = [];
  const news = logs.map((l) => l.newValue);
  const olds = logs.map((l) => l.oldValue);
  const sent = new Set(sentTimes.map((t) => t.toISOString()));
  if (logs.length !== sentTimes.length) problems.push(`Log chấm hộ: ${logs.length} dòng, kỳ vọng ${sentTimes.length}`);
  if (new Set(news).size !== news.length || !news.every((v) => v !== null && sent.has(v))) {
    problems.push('Log chấm hộ: giá trị mới trùng nhau hoặc lạ');
  }
  const nonNullOlds = olds.filter((v): v is string => v !== null);
  if (olds.length - nonNullOlds.length !== 1) problems.push(`Log chấm hộ: ${olds.length - nonNullOlds.length} dòng có giá trị cũ trống, kỳ vọng 1`);
  if (new Set(nonNullOlds).size !== nonNullOlds.length) problems.push('Log chấm hộ: hai lượt cùng ghi đè một giá trị (mất lượt)');
  if (!nonNullOlds.every((v) => news.includes(v))) problems.push('Log chấm hộ: giá trị cũ không phải kết quả của lượt nào');
  const tail = news.filter((v) => v !== null && !nonNullOlds.includes(v));
  if (tail.length !== 1 || tail[0] !== final.inAfternoon?.toISOString()) {
    problems.push(`In chiều cuối ${String(final.inAfternoon?.toISOString())} không phải cuối chuỗi log (${tail.join(', ')})`);
  }
  return problems;
}

/** Cột tính toán của bản ghi cuối khớp `computeDay` trên chính các mốc đó (lượt ghi cuối đã tính lại đúng). */
async function checkComputed(deps: BotDeps, r: AttendanceRecord, now: Date): Promise<string[]> {
  const employee = (await deps.employees.list()).find((e) => e.personnelId === r.personnelId);
  if (!employee) return [`Không có nhân viên ${r.personnelId}`];
  const ctx = await loadDayContext(deps, r.personnelId, r.workDate);
  const expected = deps.rules.computeDay({
    now,
    workDate: r.workDate,
    goLiveDate: deps.config.goLiveDate,
    employee,
    record: r,
    leaves: ctx.leaves,
    calendar: ctx.calendar,
    requests: ctx.requests,
    shifts: deps.config.shifts,
  });
  const diff = (Object.keys(expected) as (keyof typeof expected)[]).filter((k) => expected[k] !== r[k]);
  return diff.length === 0 ? [] : [`${r.recordId}: cột tính toán lệch computeDay ở ${diff.join(', ')}`];
}

/** Chạy kịch bản 1 rồi kịch bản 2 trên cùng `workDate`. `instances[0]` dùng để chuẩn bị và kiểm. */
export async function runStress(instances: BotDeps[], workDate: LocalDate): Promise<StressReport> {
  const crowd = await runCrowd(instances, workDate);
  const sameRecord = await runSameRecord(instances, workDate);
  const deps = instances[0]!;
  const records = (await deps.attendance.listInRange(workDate, workDate)).filter((r) => STRESS_IDS.includes(r.personnelId));
  const requests = (await deps.requests.listInRange(workDate, workDate)).filter((r) => STRESS_IDS.includes(r.personnelId));
  const recordIds = records.map((r) => r.recordId).sort();
  const logs = (await deps.logs.listInRange(workDate, workDate)).filter((l) => recordIds.includes(l.recordId));
  return {
    workDate,
    crowd,
    sameRecord,
    created: {
      recordIds,
      requestIds: requests.map((r) => r.requestId).sort(),
      logRecordIds: [...new Set(logs.map((l) => l.recordId))].sort(),
    },
    ok: crowd.ok && sameRecord.ok,
  };
}

export function formatReport(r: StressReport): string {
  const scenario = (s: ScenarioReport) =>
    [
      `- ${s.name}: ${s.ok ? 'ĐẠT' : 'KHÔNG ĐẠT'}`,
      `  lượt: ${s.turns}, bị reject: ${s.rejected.length}, notice: ${s.notices.length}, log: ${s.logLines.actual}/${s.logLines.expected}`,
      ...s.rejected.map((o) => `  reject: ${o.label}: ${o.detail}`),
      ...s.notices.map((o) => `  notice: ${o.label}: ${o.detail}`),
      ...s.problems.map((p) => `  lỗi: ${p}`),
    ].join('\n');
  return [
    `Stress test ngày ${r.workDate}: ${r.ok ? 'ĐẠT' : 'KHÔNG ĐẠT'}`,
    scenario(r.crowd),
    scenario(r.sameRecord),
    'Dữ liệu đã tạo (script không tự xóa):',
    `  HR_Attendance_Records (Title): ${r.created.recordIds.join(', ')}`,
    `  HR_Requests (Title): ${r.created.requestIds.join(', ')}`,
    `  HR_Adjustment_Logs (cột RecordID): ${r.created.logRecordIds.join(', ')}`,
  ].join('\n');
}
