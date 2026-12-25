// Sync ClickUp (ADR 0005, 0016): ghi logwork một tuần của một người thành các bản lưu ClickUp, mỗi dự án một task,
// gán cho người đó.
// Mọi lối vào (bật Sync ClickUp, sync tay, job cuối ngày, Admin) đều đi qua `syncWeek`.
import type { BotDeps } from '../bot/deps.js';
import { isFullDayLeave } from '../jobs/recipients.js';
import { loadCalendar, type CalendarRepos } from '../shared/calendar.js';
import { KeyedQueue } from '../shared/keyed-queue.js';
import { archiveTaskLinks, isoWeekLabel, type ClickUpArchive, type ClickUpSyncOutcome } from '../shared/model/clickup-archive.js';
import type { Employee } from '../shared/model/employee.js';
import { clickUpLabelOf, type LogworkEntry } from '../shared/model/logwork.js';
import { findUnit } from '../shared/model/unit.js';
import type { ClickUpFailure, ClickUpList, ClickUpPort, ClickUpResult, ClickUpTask } from '../shared/ports/clickup.js';
import type { ClickUpArchiveRepo, ClickUpUserLinkRepo, UnitRepo } from '../shared/ports/repos.js';
import { addDays, mondayOfIsoWeek, parseLocalDate, type IsoWeek, type LocalDate } from '../shared/time.js';
import { formatClickUpArchive } from './archive-format.js';

/** Ai kích hoạt lần sync: job cuối ngày, người đó hoặc Admin bấm sync, hay lúc bật Sync ClickUp. */
export type ClickUpSyncTrigger = 'auto' | 'manual' | 'enable';

export interface ClickUpSyncResult {
  /** `off`: người đó chưa bật Sync ClickUp; không ghi gì lên ClickUp, không lưu trạng thái. */
  outcome: ClickUpSyncOutcome | 'off';
  error: string | null;
  /** `auth`: ClickUp từ chối token, mọi lần gọi sau cũng sẽ lỗi. `other`: lỗi khác. */
  failure: 'auth' | 'other' | null;
  /** Bản lưu của tuần sau lần sync, theo tên dự án. */
  tasks: { project: string; url: string }[];
}

export type ClickUpSyncDeps = Pick<
  BotDeps,
  'clock' | 'rules' | 'config' | 'logger' | 'leaves' | 'requests' | 'logworkEntries' | 'logworkProjects'
> &
  CalendarRepos & {
  units: Pick<UnitRepo, 'list'>;
  clickUpArchives: ClickUpArchiveRepo;
  clickUpUserLinks: ClickUpUserLinkRepo;
  clickUp: ClickUpPort;
};

const NO_SPRINT_LIST = 'No sprint list in the ClickUp Folder for this week.';

/** Các lần sync cùng người, cùng tuần chạy lần lượt: lần sau thấy task id lần trước đã lưu, nên không tạo task trùng. */
const syncTurns = new KeyedQueue();

/**
 * Sync logwork tuần `week` của `person` lên ClickUp. Dự án được ghi là dự án có dòng trong tuần cộng dự án đã
 * có bản lưu của tuần đó (xóa hết dòng thì task còn, chỉ còn các ngày). Bản lưu đã có thì ghi đè task theo id (task bị
 * xóa trên ClickUp thì tạo lại); chưa có thì tạo trong List sprint của tuần, trong Folder của Unit hiện tại. Lưu trạng
 * thái sync của người, tuần đó, trừ khi người đó chưa bật Sync ClickUp.
 */
export function syncWeek(
  deps: ClickUpSyncDeps,
  person: Employee,
  week: IsoWeek,
  trigger: ClickUpSyncTrigger,
): Promise<ClickUpSyncResult> {
  if (!person.clickUpSyncEnabled) return Promise.resolve({ outcome: 'off', error: null, failure: null, tasks: [] });
  return syncTurns.run(`${person.personnelId}:${isoWeekLabel(week)}`, () => runSync(deps, person, week, trigger));
}

type WriteResult = Pick<ClickUpSyncResult, 'error' | 'failure'> & { outcome: ClickUpSyncOutcome };

async function runSync(
  deps: ClickUpSyncDeps,
  person: Employee,
  week: IsoWeek,
  trigger: ClickUpSyncTrigger,
): Promise<ClickUpSyncResult> {
  const { personnelId } = person;
  const unit = person.unit === null ? undefined : await findUnit(deps.units, person.unit.id);
  const folderId = unit?.clickUpFolderId ?? null;
  const result: WriteResult =
    folderId === null
      ? { outcome: 'noFolder', error: null, failure: null }
      : await writeArchives(deps, person, week, folderId);
  await deps.clickUpArchives.saveStatus({ personnelId, week, at: deps.clock.now(), ...result });
  const meta = { personnelId, week: isoWeekLabel(week), trigger, outcome: result.outcome, error: result.error };
  if (result.outcome === 'failed') deps.logger.error('Sync ClickUp lỗi', meta);
  else deps.logger.info('Đã sync ClickUp', meta);
  const archives = await deps.clickUpArchives.listWeek(personnelId, week);
  return { ...result, tasks: archiveTaskLinks(archives) };
}

async function writeArchives(deps: ClickUpSyncDeps, person: Employee, week: IsoWeek, folderId: string): Promise<WriteResult> {
  const { personnelId } = person;
  const monday = mondayOfIsoWeek(week);
  const sunday = addDays(monday, 6);
  const [entries, archives, calendar, leaves, requests, allProjects] = await Promise.all([
    deps.logworkEntries.listRange(personnelId, monday, sunday),
    deps.clickUpArchives.listWeek(personnelId, week),
    loadCalendar(deps, monday, sunday),
    deps.leaves.listInRange(monday, sunday),
    deps.requests.listInRange(monday, sunday),
    deps.logworkProjects.list(),
  ]);
  const projects = [...new Set([...entries.map((e) => e.project), ...archives.map((a) => a.project)])].sort();
  const days: LocalDate[] = [];
  for (let date = monday; date <= sunday; date = addDays(date, 1)) {
    const scheduled =
      date >= deps.config.goLiveDate && date >= person.startDate && (person.endDate === null || date <= person.endDate);
    if (scheduled && deps.rules.isWorkingDay(date, calendar) && !isFullDayLeave(leaves, requests, personnelId, date)) {
      days.push(date);
    }
  }

  // Chỉ đọc List của Folder khi cần tạo task, và đọc một lần cho cả lượt sync.
  let lists: Promise<ClickUpResult<ClickUpList[]>> | undefined;
  // Chỉ tra người được gán khi sắp ghi task, và tra một lần cho cả lượt sync.
  let assignee: Promise<string | null> | undefined;
  const assigneeOf = () => (assignee ??= resolveAssignee(deps, person));
  /**
   * Ghi task, gán người nếu có. ClickUp không nhận ID (người đã rời Workspace) khi từ chối request ghi mà ghi lại không
   * gán ai thì được, hoặc khi task trả về có trường assignees mà không có ID đó: xóa ID đã lưu, phần còn lại của lượt sync
   * ghi không gán ai. Lỗi khác (`auth`, `notFound`, lỗi mạng, hết giờ, 5xx) và lỗi khi không gán ai trả nguyên như trước.
   */
  const writeTask = async (write: (assignee: string | null) => Promise<ClickUpResult<ClickUpTask>>) => {
    const id = await assigneeOf();
    const written = await write(id);
    if (id === null) return written;
    const requestRejected = !written.ok && isRequestRejected(written);
    const assigneeDropped = written.ok && written.value.assignees !== null && !written.value.assignees.includes(id);
    if (!requestRejected && !assigneeDropped) return written;
    const retried = requestRejected ? await write(null) : written;
    if (!retried.ok) return retried;
    assignee = Promise.resolve(null);
    await deps.clickUpUserLinks.delete(personnelId);
    deps.logger.info('Cảnh báo: ClickUp không nhận người được gán, xóa ID đã lưu và ghi bản lưu không gán người', {
      personnelId,
      clickUpUserId: id,
    });
    return retried;
  };
  const create = async (project: string, content: ReturnType<typeof formatClickUpArchive>) => {
    lists ??= deps.clickUp.listLists(folderId);
    const found = await lists;
    if (!found.ok) return found;
    const list = sprintListOf(found.value, monday);
    if (list === null) return { ok: false, kind: 'failed', error: NO_SPRINT_LIST } as const;
    const created = await writeTask((a) => deps.clickUp.createTask(list.id, content, a));
    if (created.ok) {
      const archive: ClickUpArchive = { personnelId, week, project, taskId: created.value.id, listId: list.id, url: created.value.url, closedAt: null };
      await deps.clickUpArchives.save(archive);
    }
    return created;
  };

  const errors: string[] = [];
  let failure: WriteResult['failure'] = null;
  for (const project of projects) {
    const content = formatClickUpArchive({
      displayName: person.shortName ?? person.fullName,
      // Tên task và tiêu đề dùng mã ClickUp nếu có; bản lưu vẫn gom theo tên.
      project: clickUpLabelOf(allProjects, project),
      week,
      days,
      entries: entries.filter((e: LogworkEntry) => e.project === project),
    });
    const archive = archives.find((a) => a.project === project);
    let written =
      archive === undefined
        ? await create(project, content)
        : await writeTask((a) => deps.clickUp.updateTask(archive.taskId, content, a));
    // Task đã bị xóa trên ClickUp: tạo task mới thay cho id cũ.
    if (!written.ok && written.kind === 'notFound' && archive !== undefined) written = await create(project, content);
    if (written.ok) continue;
    errors.push(`${project}: ${written.error}`);
    if (written.kind === 'auth') {
      failure = 'auth';
      break;
    }
    failure = 'other';
  }
  return errors.length === 0
    ? { outcome: 'synced', error: null, failure: null }
    : { outcome: 'failed', error: errors.join('; '), failure };
}

/**
 * Đóng các bản lưu tuần `week` của `person` mà HR Portal chưa đóng (ADR 0017), trừ khi người đó chưa bật Sync ClickUp.
 * Mỗi bản lưu chỉ đóng một lần: ai mở lại task trên ClickUp thì giữ nguyên. Task không còn trên ClickUp thì coi như đã
 * đóng. Lỗi thì bản lưu đó còn chờ, lần gọi sau đóng tiếp. Xếp chung hàng với `syncWeek` cùng người, cùng tuần.
 */
export function closeWeek(
  deps: Pick<ClickUpSyncDeps, 'clock' | 'logger' | 'clickUpArchives' | 'clickUp'>,
  person: Employee,
  week: IsoWeek,
): Promise<Pick<ClickUpSyncResult, 'error' | 'failure'>> {
  if (!person.clickUpSyncEnabled) return Promise.resolve({ error: null, failure: null });
  const { personnelId } = person;
  return syncTurns.run(`${personnelId}:${isoWeekLabel(week)}`, async () => {
    const errors: string[] = [];
    for (const archive of await deps.clickUpArchives.listWeek(personnelId, week)) {
      if (archive.closedAt !== null) continue;
      const closed = await deps.clickUp.closeTask(archive.taskId, archive.listId);
      if (closed.ok || closed.kind === 'notFound') {
        await deps.clickUpArchives.save({ ...archive, closedAt: deps.clock.now() });
        continue;
      }
      deps.logger.error('Không đóng được bản lưu ClickUp', {
        personnelId,
        week: isoWeekLabel(week),
        project: archive.project,
        error: closed.error,
      });
      errors.push(`${archive.project}: ${closed.error}`);
      if (closed.kind === 'auth') return { error: errors.join('; '), failure: 'auth' };
    }
    return errors.length === 0 ? { error: null, failure: null } : { error: errors.join('; '), failure: 'other' };
  });
}

/**
 * ClickUp đã trả lời và từ chối chính request (HTTP 4xx trừ 401, 404, 429), ví dụ vì người được gán không còn trong
 * Workspace. Lỗi mạng, hết giờ hay 5xx thì không: request có thể đã được ghi, ghi lại sẽ tạo task trùng.
 */
function isRequestRejected(failure: ClickUpFailure): boolean {
  const { kind, status } = failure;
  return kind === 'failed' && status !== undefined && status >= 400 && status < 500 && status !== 429;
}

/**
 * User ID ClickUp của member Workspace có email trùng email của `person` (không phân biệt hoa thường). ID đã lưu mà
 * email lúc khớp vẫn trùng email hiện tại thì dùng luôn, không tra member; không thì tra rồi lưu kết quả khớp (thay
 * dòng cũ). Không khớp thì xóa dòng cũ, không lưu gì; tra member lỗi thì giữ nguyên dòng cũ. Hai trường hợp đó trả
 * `null` (ghi task không gán ai) và ghi log; lỗi gán người không làm lượt sync lỗi.
 */
async function resolveAssignee(deps: ClickUpSyncDeps, person: Employee): Promise<string | null> {
  const { personnelId } = person;
  const meta = { personnelId, email: person.email };
  const email = person.email.toLowerCase();
  const link = await deps.clickUpUserLinks.get(personnelId);
  if (link !== null && link.email.toLowerCase() === email) return link.clickUpUserId;
  const members = await deps.clickUp.listMembers();
  if (!members.ok) {
    deps.logger.error('Không tra được member ClickUp, ghi bản lưu không gán người', { ...meta, error: members.error });
    return null;
  }
  const member = members.value.find((m) => m.email.toLowerCase() === email);
  if (member === undefined) {
    if (link !== null) await deps.clickUpUserLinks.delete(personnelId);
    deps.logger.info('Cảnh báo: không có member ClickUp trùng email, ghi bản lưu không gán người', meta);
    return null;
  }
  await deps.clickUpUserLinks.save({ personnelId, email: person.email, clickUpUserId: member.id, matchedAt: deps.clock.now() });
  return member.id;
}

/** Khoảng `(m/d - m/d)` (tháng trước ngày) trong tên List, ví dụ `Sprint 38 (12/14 - 12/21)`. */
const RANGE = /\((\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})\)/;

const pad = (n: number) => String(n).padStart(2, '0');

/** `null` khi ngày không tồn tại, ví dụ tháng 30. */
function dateOf(year: number, month: number, day: number): LocalDate | null {
  try {
    return parseLocalDate(`${year}-${pad(month)}-${pad(day)}`);
  } catch {
    return null;
  }
}

/** Ngày bắt đầu của khoảng ngày trong tên List nếu khoảng đó phủ `date`; năm lấy theo `date`, khoảng có thể vắt qua năm mới. */
function coveringStart(name: string, date: LocalDate): LocalDate | null {
  const m = RANGE.exec(name);
  if (m === null) return null;
  const [sm, sd, em, ed] = m.slice(1).map(Number) as [number, number, number, number];
  const year = Number(date.slice(0, 4));
  for (const y of [year, year - 1]) {
    const start = dateOf(y, sm, sd);
    const end = dateOf(em < sm ? y + 1 : y, em, ed);
    if (start !== null && end !== null && start <= date && date <= end) return start;
  }
  return null;
}

/**
 * List sprint để tạo task của tuần có Thứ 2 `monday`: List có khoảng ngày phủ `monday`, bắt đầu muộn nhất (hai sprint
 * liền nhau chung ngày biên; cùng ngày bắt đầu thì List đứng sau); không có thì List `active` có chữ "sprint"; rồi List "sprint" đầu tiên chưa `closed`,
 * `done`. Không có List nào thì `null`.
 */
function sprintListOf(lists: ClickUpList[], monday: LocalDate): ClickUpList | null {
  let latest: { list: ClickUpList; start: LocalDate } | null = null;
  for (const list of lists) {
    const start = coveringStart(list.name, monday);
    if (start !== null && (latest === null || start >= latest.start)) latest = { list, start };
  }
  if (latest !== null) return latest.list;
  const sprints = lists.filter((l) => /sprint/i.test(l.name));
  const status = (l: ClickUpList) => l.status?.toLowerCase() ?? '';
  return (
    sprints.find((l) => status(l) === 'active') ??
    sprints.find((l) => status(l) !== 'closed' && status(l) !== 'done') ??
    null
  );
}
