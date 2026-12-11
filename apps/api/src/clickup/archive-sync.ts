// Sync ClickUp (ADR 0005): ghi logwork một tuần của một người thành các bản lưu ClickUp, mỗi hạng mục một task.
// Mọi lối vào (bật Sync ClickUp, sync tay, job cuối ngày, Admin) đều đi qua `syncWeek`.
import type { BotDeps } from '../bot/deps.js';
import { isFullDayLeave } from '../jobs/recipients.js';
import { loadCalendar, type CalendarRepos } from '../shared/calendar.js';
import { KeyedQueue } from '../shared/keyed-queue.js';
import { archiveTaskLinks, isoWeekLabel, type ClickUpArchive, type ClickUpSyncOutcome } from '../shared/model/clickup-archive.js';
import type { Employee } from '../shared/model/employee.js';
import type { LogworkEntry } from '../shared/model/logwork.js';
import { findUnit } from '../shared/model/unit.js';
import type { ClickUpList, ClickUpPort, ClickUpResult } from '../shared/ports/clickup.js';
import type { ClickUpArchiveRepo, UnitRepo } from '../shared/ports/repos.js';
import { addDays, mondayOfIsoWeek, type IsoWeek, type LocalDate } from '../shared/time.js';
import { formatClickUpArchive } from './archive-format.js';

/** Ai kích hoạt lần sync: job cuối ngày, người đó hoặc Admin bấm sync, hay lúc bật Sync ClickUp. */
export type ClickUpSyncTrigger = 'auto' | 'manual' | 'enable';

export interface ClickUpSyncResult {
  /** `off`: người đó chưa bật Sync ClickUp; không ghi gì lên ClickUp, không lưu trạng thái. */
  outcome: ClickUpSyncOutcome | 'off';
  error: string | null;
  /** `auth`: ClickUp từ chối token, mọi lần gọi sau cũng sẽ lỗi. `other`: lỗi khác. */
  failure: 'auth' | 'other' | null;
  /** Bản lưu của tuần sau lần sync, theo tên hạng mục. */
  tasks: { category: string; url: string }[];
}

export type ClickUpSyncDeps = Pick<
  BotDeps,
  'clock' | 'rules' | 'config' | 'logger' | 'leaves' | 'requests' | 'logworkEntries' | 'logworkCategories'
> &
  CalendarRepos & {
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  clickUp: ClickUpPort;
};

const NO_SPRINT_LIST = 'No sprint list in the ClickUp Folder for this week.';

/** Các lần sync cùng người, cùng tuần chạy lần lượt: lần sau thấy task id lần trước đã lưu, nên không tạo task trùng. */
const syncTurns = new KeyedQueue();

/**
 * Sync logwork tuần `week` của `person` lên ClickUp. Hạng mục được ghi là hạng mục có dòng trong tuần cộng hạng mục đã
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
  const [entries, archives, calendar, leaves, requests, allCategories] = await Promise.all([
    deps.logworkEntries.listRange(personnelId, monday, sunday),
    deps.clickUpArchives.listWeek(personnelId, week),
    loadCalendar(deps, monday, sunday),
    deps.leaves.listInRange(monday, sunday),
    deps.requests.listInRange(monday, sunday),
    deps.logworkCategories.list(),
  ]);
  // Chữ thay cho hạng mục trong tên task và tiêu đề: mã ClickUp của hạng mục cùng tên (không phân biệt hoa thường, kể
  // cả hạng mục ngừng dùng); không có thì tên lưu trên dòng. Bản lưu vẫn gom theo tên.
  const codes = new Map(allCategories.flatMap((c) => (c.clickUpCode === null ? [] : [[c.name.toLowerCase(), c.clickUpCode]])));
  const labelOf = (category: string) => codes.get(category.toLowerCase()) ?? category;
  const categories = [...new Set([...entries.map((e) => e.category), ...archives.map((a) => a.category)])].sort();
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
  const create = async (category: string, content: ReturnType<typeof formatClickUpArchive>) => {
    lists ??= deps.clickUp.listLists(folderId);
    const found = await lists;
    if (!found.ok) return found;
    const list = sprintListOf(found.value, monday);
    if (list === null) return { ok: false, kind: 'failed', error: NO_SPRINT_LIST } as const;
    const created = await deps.clickUp.createTask(list.id, content);
    if (created.ok) {
      const archive: ClickUpArchive = { personnelId, week, category, taskId: created.value.id, listId: list.id, url: created.value.url };
      await deps.clickUpArchives.save(archive);
    }
    return created;
  };

  const errors: string[] = [];
  let failure: WriteResult['failure'] = null;
  for (const category of categories) {
    const content = formatClickUpArchive({
      displayName: person.shortName ?? person.fullName,
      category: labelOf(category),
      week,
      days,
      entries: entries.filter((e: LogworkEntry) => e.category === category),
    });
    const archive = archives.find((a) => a.category === category);
    let written = archive === undefined ? await create(category, content) : await deps.clickUp.updateTask(archive.taskId, content);
    // Task đã bị xóa trên ClickUp: tạo task mới thay cho id cũ.
    if (!written.ok && written.kind === 'notFound' && archive !== undefined) written = await create(category, content);
    if (written.ok) continue;
    errors.push(`${category}: ${written.error}`);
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

/** Khoảng `(d/m - d/m)` trong tên List, ví dụ `Sprint 24 (30/11 - 13/12)`. */
const RANGE = /\((\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})\)/;

const pad = (n: number) => String(n).padStart(2, '0');

/** Tên List có khoảng ngày phủ `date`; năm lấy theo `date`, khoảng có thể vắt qua năm mới. */
function coversDate(name: string, date: LocalDate): boolean {
  const m = RANGE.exec(name);
  if (m === null) return false;
  const [sd, sm, ed, em] = m.slice(1).map(Number) as [number, number, number, number];
  const year = Number(date.slice(0, 4));
  return [year - 1, year].some((y) => {
    const start = `${y}-${pad(sm)}-${pad(sd)}`;
    const end = `${em < sm ? y + 1 : y}-${pad(em)}-${pad(ed)}`;
    return start <= date && date <= end;
  });
}

/**
 * List sprint để tạo task của tuần có Thứ 2 `monday`: List cuối cùng có khoảng ngày phủ `monday`; không có thì List
 * `active` có chữ "sprint"; rồi List "sprint" đầu tiên chưa `closed`, `done`. Không có List nào thì `null`.
 */
function sprintListOf(lists: ClickUpList[], monday: LocalDate): ClickUpList | null {
  const dated = lists.filter((l) => coversDate(l.name, monday));
  if (dated.length > 0) return dated.at(-1)!;
  const sprints = lists.filter((l) => /sprint/i.test(l.name));
  const status = (l: ClickUpList) => l.status?.toLowerCase() ?? '';
  return (
    sprints.find((l) => status(l) === 'active') ??
    sprints.find((l) => status(l) !== 'closed' && status(l) !== 'done') ??
    null
  );
}
