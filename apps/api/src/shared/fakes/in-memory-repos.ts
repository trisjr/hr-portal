import { KeyedQueue } from '../keyed-queue.js';
import type { AdjustmentLog } from '../model/adjustment-log.js';
import type { AttendanceRecord } from '../model/attendance.js';
import type { CardLogEntry } from '../model/bot-state.js';
import { isoWeekLabel, type ClickUpArchive, type ClickUpSyncStatus, type ClickUpUserLink } from '../model/clickup-archive.js';
import type { Employee } from '../model/employee.js';
import {
  LATE_REMINDER_INTERRUPTED_MS,
  type LateReminderSend,
  type LateReminderSendResult,
  type NewLateReminderSend,
} from '../model/late-reminder.js';
import type { Holiday, Leave, SwapWorkday } from '../model/leave.js';
import {
  DRAFT_ID_PREFIX,
  SITE_ORIGIN,
  type LogworkProject,
  type LogworkDraft,
  type LogworkDraftFields,
  type LogworkDraftKey,
  type LogworkEntry,
  type LogworkEntryFields,
  type LogworkEntryKey,
  type LogworkEntryOrigin,
} from '../model/logwork.js';
import type { NewNotification, NotificationEntry } from '../model/notification.js';
import { requestIdOf, type HrRequest, type NewHrRequest } from '../model/request.js';
import type { CatalogUnit, Unit } from '../model/unit.js';
import type { Clock } from '../ports/clock.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  BotStateRepo,
  CalendarClash,
  ClickUpArchiveRepo,
  ClickUpUserLinkRepo,
  EmployeeRepo,
  HolidayRepo,
  HolidayWriter,
  LateReminderSendRepo,
  LeaveRepo,
  LogworkProjectAddFields,
  LogworkProjectConflict,
  LogworkProjectPatch,
  LogworkProjectRepo,
  LogworkDraftRepo,
  LogworkEntryRepo,
  NotificationRepo,
  RequestRepo,
  SwapWorkdayRepo,
  SwapWorkdayWriter,
  TimesheetHash,
  TimesheetHashRepo,
  UnitRepo,
} from '../ports/repos.js';
import { localDateOf, type IsoWeek, type LocalDate } from '../time.js';

// Mọi lần đọc và ghi đều sao chép, để test không xanh nhờ dùng chung object.
const copy = <T>(value: T): T => structuredClone(value);
const inRange = (date: LocalDate, from: LocalDate, to: LocalDate) => date >= from && date <= to;
/** Theo giờ dòng logwork; sắp xếp ổn định nên cùng giờ giữ thứ tự thêm. */
const byTime = (a: { addedAt: Date }, b: { addedAt: Date }) => a.addedAt.getTime() - b.addedAt.getTime();

/** List do HR nhập: test gọi `seed`, `update`, `remove` để giả lập HR sửa SharePoint. */
class HrEditableList<T extends { id: string }> {
  protected readonly items = new Map<string, T>();
  private seq = 0;

  constructor(private readonly prefix: string) {}

  seed(items: Omit<T, 'id'>[]): T[] {
    return items.map((item) => {
      const created = { ...copy(item), id: `${this.prefix}-${++this.seq}` } as T;
      this.items.set(created.id, created);
      return copy(created);
    });
  }

  update(id: string, patch: Partial<Omit<T, 'id'>>): void {
    const current = this.items.get(id);
    if (!current) throw new Error(`Không có item ${id}`);
    this.items.set(id, { ...current, ...copy(patch) });
  }

  remove(id: string): void {
    this.items.delete(id);
  }

  protected all(): T[] {
    return [...this.items.values()].map(copy);
  }
}

/** Tên hiện tại của Unit theo danh mục, như `LEFT JOIN units` của Postgres; Unit ngoài danh mục giữ tên đã lưu. */
const withCatalogName = <T extends { unit: Unit | null }>(item: T, units: InMemoryUnitRepo | undefined): T =>
  item.unit === null || units === undefined
    ? item
    : { ...item, unit: { ...item.unit, name: units.currentName(item.unit.id) ?? item.unit.name } };

export class InMemoryEmployeeRepo extends HrEditableList<Employee> implements EmployeeRepo {
  constructor(private readonly units?: InMemoryUnitRepo) {
    super('EMP');
  }

  list(): Promise<Employee[]> {
    return Promise.resolve(this.all().map((e) => withCatalogName(e, this.units)));
  }

  /** Unit mà từng người đang thuộc, kể cả người không Active. */
  unitReferences(): UnitReference[] {
    return this.all().flatMap((e) => (e.unit === null ? [] : [{ unitId: e.unit.id, activeEmployee: e.active }]));
  }
}

export class InMemoryLeaveRepo extends HrEditableList<Leave> implements LeaveRepo {
  constructor() {
    super('LEAVE');
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<Leave[]> {
    return Promise.resolve(this.all().filter((l) => inRange(l.date, from, to)));
  }
}

export class InMemoryHolidayRepo extends HrEditableList<Holiday> implements HolidayRepo, HolidayWriter {
  /** `swapWorkdayDates`: ngày của mọi Ngày làm thay, để kiểm tra trùng như Postgres. */
  constructor(private readonly swapWorkdayDates: () => LocalDate[]) {
    super('HOLIDAY');
  }

  /** Ngày của mọi Ngày lễ. */
  dates(): LocalDate[] {
    return this.all().map((h) => h.date);
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<Holiday[]> {
    return Promise.resolve(this.all().filter((h) => inRange(h.date, from, to)));
  }

  addDates(dates: LocalDate[], name: string): Promise<{ added: Holiday[] } | CalendarClash> {
    const sorted = [...dates].sort();
    const taken = new Set(this.dates());
    const holidayClash = sorted.filter((date) => taken.has(date));
    if (holidayClash.length > 0) return Promise.resolve({ clash: 'holiday', dates: holidayClash });
    const swaps = new Set(this.swapWorkdayDates());
    const swapClash = sorted.filter((date) => swaps.has(date));
    if (swapClash.length > 0) return Promise.resolve({ clash: 'swapWorkday', dates: swapClash });
    return Promise.resolve({ added: this.seed(sorted.map((date) => ({ date, name }))) });
  }

  renameDates(dates: LocalDate[], name: string): Promise<{ renamed: Holiday[] } | { missing: LocalDate[] }> {
    const found = this.findDates(dates);
    if ('missing' in found) return Promise.resolve(found);
    for (const h of found.holidays) this.update(h.id, { name });
    return Promise.resolve({ renamed: found.holidays.map((h) => ({ ...h, name })) });
  }

  deleteDates(dates: LocalDate[]): Promise<{ deleted: LocalDate[] } | { missing: LocalDate[] }> {
    const found = this.findDates(dates);
    if ('missing' in found) return Promise.resolve(found);
    for (const h of found.holidays) this.remove(h.id);
    return Promise.resolve({ deleted: found.holidays.map((h) => h.date) });
  }

  /** Ngày lễ của từng ngày (bỏ lặp, theo ngày), hoặc các ngày không phải Ngày lễ. */
  private findDates(dates: LocalDate[]): { holidays: Holiday[] } | { missing: LocalDate[] } {
    const byDate = new Map(this.all().map((h) => [h.date, h]));
    const sorted = [...new Set(dates)].sort();
    const missing = sorted.filter((date) => !byDate.has(date));
    return missing.length > 0 ? { missing } : { holidays: sorted.map((date) => byDate.get(date)!) };
  }
}

export class InMemorySwapWorkdayRepo extends HrEditableList<SwapWorkday> implements SwapWorkdayRepo, SwapWorkdayWriter {
  constructor(private readonly holidays: InMemoryHolidayRepo) {
    super('SWAP');
  }

  /** Ngày của mọi Ngày làm thay. */
  dates(): LocalDate[] {
    return this.all().map((s) => s.date);
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<SwapWorkday[]> {
    return Promise.resolve(this.all().filter((s) => inRange(s.date, from, to)));
  }

  addDate(date: LocalDate, name: string): Promise<{ added: SwapWorkday } | CalendarClash> {
    if (this.holidays.dates().includes(date)) return Promise.resolve({ clash: 'holiday', dates: [date] });
    if (this.dates().includes(date)) return Promise.resolve({ clash: 'swapWorkday', dates: [date] });
    return Promise.resolve({ added: this.seed([{ date, name }])[0]! });
  }

  renameDate(date: LocalDate, name: string): Promise<SwapWorkday | null> {
    const found = this.all().find((s) => s.date === date);
    if (found === undefined) return Promise.resolve(null);
    this.update(found.id, { name });
    return Promise.resolve({ ...found, name });
  }

  deleteDate(date: LocalDate): Promise<boolean> {
    const found = this.all().find((s) => s.date === date);
    if (found !== undefined) this.remove(found.id);
    return Promise.resolve(found !== undefined);
  }
}

export class InMemoryAttendanceRepo implements AttendanceRepo {
  private readonly records = new Map<string, AttendanceRecord>();
  private readonly queue = new KeyedQueue();

  constructor(private readonly units?: InMemoryUnitRepo) {}

  private read(r: AttendanceRecord): AttendanceRecord {
    return withCatalogName(copy(r), this.units);
  }

  /** Unit của từng bản ghi chấm công. */
  unitReferences(): UnitReference[] {
    return [...this.records.values()].flatMap((r) => (r.unit === null ? [] : [{ unitId: r.unit.id, activeEmployee: false }]));
  }

  get(recordId: string): Promise<AttendanceRecord | null> {
    const r = this.records.get(recordId);
    return Promise.resolve(r ? this.read(r) : null);
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<AttendanceRecord[]> {
    return Promise.resolve(
      [...this.records.values()].filter((r) => inRange(r.workDate, from, to)).map((r) => this.read(r)),
    );
  }

  mutate(
    recordId: string,
    fn: (current: AttendanceRecord | null) => AttendanceRecord,
  ): Promise<AttendanceRecord> {
    return this.queue.run(recordId, () => {
      const current = this.records.get(recordId);
      const next = fn(current ? this.read(current) : null);
      if (next.recordId !== recordId) {
        throw new Error(`mutate(${recordId}) trả về bản ghi ${next.recordId}`);
      }
      this.records.set(recordId, copy(next));
      return Promise.resolve(this.read(next));
    });
  }
}

export class InMemoryRequestRepo implements RequestRepo {
  private readonly requests = new Map<string, HrRequest>();
  private readonly queue = new KeyedQueue();

  constructor(private readonly clock: Clock) {}

  create(req: NewHrRequest): Promise<HrRequest> {
    const requestId = requestIdOf(req.type, req.workDate, req.personnelId, req.shift);
    return this.queue.run(requestId, () => {
      const existing = this.requests.get(requestId);
      let stored: HrRequest;
      if (!existing) {
        stored = { ...copy(req), absence: req.absence ?? null, requestId, createdAt: this.clock.now(), version: 0 };
      } else {
        return Promise.resolve(copy(existing));
      }
      this.requests.set(requestId, stored);
      return Promise.resolve(copy(stored));
    });
  }

  get(requestId: string): Promise<HrRequest | null> {
    const r = this.requests.get(requestId);
    return Promise.resolve(r ? copy(r) : null);
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<HrRequest[]> {
    return Promise.resolve(
      [...this.requests.values()].filter((r) => inRange(r.workDate, from, to)).map(copy),
    );
  }

  mutate(requestId: string, fn: (current: HrRequest) => HrRequest): Promise<HrRequest> {
    return this.queue.run(requestId, () => {
      const current = this.requests.get(requestId);
      if (!current) throw new Error(`Không có đơn ${requestId}`);
      const next = fn(copy(current));
      if (next.requestId !== requestId) {
        throw new Error(`mutate(${requestId}) trả về đơn ${next.requestId}`);
      }
      this.requests.set(requestId, copy(next));
      return Promise.resolve(copy(next));
    });
  }
}

export class InMemoryAdjustmentLogRepo implements AdjustmentLogRepo {
  private readonly logs: AdjustmentLog[] = [];

  append(entries: Omit<AdjustmentLog, 'id'>[]): Promise<void> {
    for (const entry of entries) {
      this.logs.push({ ...copy(entry), id: `LOG-${this.logs.length + 1}` });
    }
    return Promise.resolve();
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<AdjustmentLog[]> {
    return Promise.resolve(this.logs.filter((l) => inRange(localDateOf(l.at), from, to)).map(copy));
  }
}

export class InMemoryBotStateRepo implements BotStateRepo {
  private readonly cards = new Map<string, CardLogEntry>();

  constructor(private readonly clock: Clock) {}

  getCard(key: string): Promise<CardLogEntry | null> {
    const c = this.cards.get(key);
    return Promise.resolve(c ? copy(c) : null);
  }

  putCard(entry: Omit<CardLogEntry, 'updatedAt'>): Promise<void> {
    this.cards.set(entry.key, { ...copy(entry), updatedAt: this.clock.now() });
    return Promise.resolve();
  }

  listCards(workDate: LocalDate): Promise<CardLogEntry[]> {
    return Promise.resolve([...this.cards.values()].filter((c) => c.workDate === workDate).map(copy));
  }
}

export class InMemoryLogworkEntryRepo implements LogworkEntryRepo {
  private readonly entries: LogworkEntry[] = [];
  private readonly origins = new Map<string, LogworkEntryOrigin>();
  private seq = 0;

  listDay(personnelId: string, workDate: LocalDate): Promise<LogworkEntry[]> {
    return Promise.resolve(
      this.entries.filter((e) => e.personnelId === personnelId && e.workDate === workDate).sort(byTime).map(copy),
    );
  }

  listRange(personnelId: string, from: LocalDate, to: LocalDate): Promise<LogworkEntry[]> {
    return Promise.resolve(
      this.entries
        .filter((e) => e.personnelId === personnelId && inRange(e.workDate, from, to))
        .sort((a, b) => a.workDate.localeCompare(b.workDate) || byTime(a, b))
        .map(copy),
    );
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<LogworkEntry[]> {
    return Promise.resolve(this.entries.filter((e) => inRange(e.workDate, from, to)).map(copy));
  }

  add(entry: Omit<LogworkEntry, 'lineId'>, origin: LogworkEntryOrigin = SITE_ORIGIN): Promise<LogworkEntry> {
    if (origin.requestId !== null && this.byRequestId(entry.personnelId, origin.requestId) !== undefined) {
      return Promise.reject(new Error(`requestId ${origin.requestId} đã có dòng của ${entry.personnelId}`));
    }
    const created = { ...copy(entry), lineId: String(++this.seq) };
    this.entries.push(created);
    this.origins.set(created.lineId, { ...origin });
    return Promise.resolve(copy(created));
  }

  findByRequestId(personnelId: string, requestId: string): Promise<LogworkEntry | null> {
    const found = this.byRequestId(personnelId, requestId);
    return Promise.resolve(found === undefined ? null : copy(found));
  }

  originOf(key: LogworkEntryKey): Promise<LogworkEntryOrigin | null> {
    const i = this.indexOf(key);
    return Promise.resolve(i < 0 ? null : { ...this.origins.get(key.lineId)! });
  }

  private byRequestId(personnelId: string, requestId: string): LogworkEntry | undefined {
    return this.entries.find((e) => e.personnelId === personnelId && this.origins.get(e.lineId)?.requestId === requestId);
  }

  update(key: LogworkEntryKey, fields: LogworkEntryFields): Promise<LogworkEntry | null> {
    const i = this.indexOf(key);
    if (i < 0) return Promise.resolve(null);
    const current = this.entries[i]!;
    const next = { ...current, project: fields.project, content: fields.content, links: [...fields.links], detail: fields.detail === undefined ? current.detail : fields.detail };
    this.entries[i] = next;
    return Promise.resolve(copy(next));
  }

  remove(key: LogworkEntryKey): Promise<boolean> {
    const i = this.indexOf(key);
    if (i >= 0) this.entries.splice(i, 1);
    return Promise.resolve(i >= 0);
  }

  private indexOf(key: LogworkEntryKey): number {
    return this.entries.findIndex(
      (e) => e.lineId === key.lineId && e.personnelId === key.personnelId && e.workDate === key.workDate,
    );
  }
}

export class InMemoryLogworkDraftRepo implements LogworkDraftRepo {
  private readonly drafts: LogworkDraft[] = [];
  private seq = 0;

  list(personnelId: string): Promise<LogworkDraft[]> {
    return Promise.resolve(
      this.drafts
        .filter((x) => x.personnelId === personnelId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(copy),
    );
  }

  add(draft: Omit<LogworkDraft, 'draftId'>): Promise<LogworkDraft> {
    if (this.drafts.some((x) => x.personnelId === draft.personnelId && x.requestId === draft.requestId)) {
      return Promise.reject(new Error(`requestId ${draft.requestId} đã có bản nháp của ${draft.personnelId}`));
    }
    // Tiền tố như bản Postgres: id bản nháp không bao giờ trùng id dòng logwork.
    const created = { ...copy(draft), draftId: `${DRAFT_ID_PREFIX}${++this.seq}` };
    this.drafts.push(created);
    return Promise.resolve(copy(created));
  }

  findByRequestId(personnelId: string, requestId: string): Promise<LogworkDraft | null> {
    const found = this.drafts.find((x) => x.personnelId === personnelId && x.requestId === requestId);
    return Promise.resolve(found === undefined ? null : copy(found));
  }

  update(key: LogworkDraftKey, fields: LogworkDraftFields): Promise<LogworkDraft | null> {
    const i = this.indexOf(key);
    if (i < 0) return Promise.resolve(null);
    const next = { ...this.drafts[i]!, project: fields.project, content: fields.content, links: [...fields.links], detail: fields.detail };
    this.drafts[i] = next;
    return Promise.resolve(copy(next));
  }

  remove(key: LogworkDraftKey): Promise<LogworkDraft | null> {
    const i = this.indexOf(key);
    if (i < 0) return Promise.resolve(null);
    const [removed] = this.drafts.splice(i, 1);
    return Promise.resolve(copy(removed!));
  }

  private indexOf(key: LogworkDraftKey): number {
    return this.drafts.findIndex((x) => x.draftId === key.draftId && x.personnelId === key.personnelId);
  }
}

export class InMemoryLogworkProjectRepo implements LogworkProjectRepo {
  /** Theo thứ tự hiển thị. */
  private projects: LogworkProject[] = [];
  private seq = 0;

  list(): Promise<LogworkProject[]> {
    return Promise.resolve(this.projects.map(copy));
  }

  add(
    name: string,
    fields: LogworkProjectAddFields = {},
  ): Promise<LogworkProject | LogworkProjectConflict> {
    const code = fields.code ?? null;
    const conflict = this.conflictOf({ name, code }, null);
    if (conflict !== null) return Promise.resolve(conflict);
    const created = { id: String(++this.seq), name, active: true, code, description: fields.description ?? null, chatId: fields.chatId ?? null };
    this.projects.push(created);
    return Promise.resolve(copy(created));
  }

  update(id: string, patch: LogworkProjectPatch): Promise<LogworkProject | 'not-found' | LogworkProjectConflict> {
    const i = this.projects.findIndex((p) => p.id === id);
    if (i < 0) return Promise.resolve('not-found');
    const conflict = this.conflictOf(patch, id);
    if (conflict !== null) return Promise.resolve(conflict);
    const current = this.projects[i]!;
    const next = {
      ...current,
      name: patch.name ?? current.name,
      active: patch.active ?? current.active,
      code: patch.code === undefined ? current.code : patch.code,
      description: patch.description === undefined ? current.description : patch.description,
      chatId: patch.chatId === undefined ? current.chatId : patch.chatId,
    };
    this.projects[i] = next;
    return Promise.resolve(copy(next));
  }

  reorder(ids: string[]): Promise<boolean> {
    const byId = new Map(this.projects.map((p) => [p.id, p]));
    if (ids.length !== byId.size || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) {
      return Promise.resolve(false);
    }
    this.projects = ids.map((id) => byId.get(id)!);
    return Promise.resolve(true);
  }

  private conflictOf(fields: LogworkProjectPatch, exceptId: string | null): LogworkProjectConflict | null {
    const others = this.projects.filter((p) => p.id !== exceptId);
    const { name, code } = fields;
    if (name !== undefined && others.some((p) => p.name.toLowerCase() === name.toLowerCase())) return 'duplicate-name';
    if (code != null && others.some((p) => p.code?.toLowerCase() === code.toLowerCase())) {
      return 'duplicate-code';
    }
    return null;
  }
}

/** Một chỗ tham chiếu Unit, như khóa ngoại `unit_id` của Postgres. `activeEmployee`: nhân viên Active. */
interface UnitReference {
  unitId: string;
  activeEmployee: boolean;
}

export class InMemoryUnitRepo implements UnitRepo {
  private readonly units: CatalogUnit[] = [];
  private seq = 0;
  // Gắn sau khi tạo, vì nhân viên và chấm công cần danh mục trước để đọc tên Unit.
  private references: () => UnitReference[] = () => [];

  linkReferences(references: () => UnitReference[]): void {
    this.references = references;
  }

  /** Nạp sẵn các Unit mà `employees` tham chiếu, giữ id, đang dùng (dữ liệu mẫu của test và `pnpm dev`). */
  seedFromEmployees(employees: { unit: Unit | null }[]): void {
    for (const { unit } of employees) {
      if (unit !== null && !this.units.some((u) => u.id === unit.id)) this.units.push({ ...copy(unit), active: true, clickUpFolderId: null });
    }
    this.seq = Math.max(this.seq, ...this.units.map((u) => Number(u.id)).filter(Number.isInteger));
  }

  list(): Promise<CatalogUnit[]> {
    // Như `ORDER BY lower(name) COLLATE "C"` của Postgres.
    const key = (u: CatalogUnit) => u.name.toLowerCase();
    return Promise.resolve([...this.units].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)).map(copy));
  }

  add(name: string): Promise<CatalogUnit | null> {
    if (this.units.some((u) => u.name.toLowerCase() === name.toLowerCase())) return Promise.resolve(null);
    const created = { id: String(++this.seq), name, active: true, clickUpFolderId: null };
    this.units.push(created);
    return Promise.resolve(copy(created));
  }

  rename(id: string, name: string): Promise<CatalogUnit | 'not-found' | 'duplicate'> {
    const unit = this.units.find((u) => u.id === id);
    if (unit === undefined) return Promise.resolve('not-found');
    if (this.units.some((u) => u.id !== id && u.name.toLowerCase() === name.toLowerCase())) return Promise.resolve('duplicate');
    unit.name = name;
    return Promise.resolve(copy(unit));
  }

  setActive(id: string, active: boolean): Promise<CatalogUnit | 'not-found' | 'in-use'> {
    const unit = this.units.find((u) => u.id === id);
    if (unit === undefined) return Promise.resolve('not-found');
    if (!active && this.references().some((r) => r.unitId === id && r.activeEmployee)) return Promise.resolve('in-use');
    unit.active = active;
    return Promise.resolve(copy(unit));
  }

  setClickUpFolder(id: string, folderId: string | null): Promise<CatalogUnit | 'not-found'> {
    const unit = this.units.find((u) => u.id === id);
    if (unit === undefined) return Promise.resolve('not-found');
    unit.clickUpFolderId = folderId;
    return Promise.resolve(copy(unit));
  }

  usedIds(): Promise<string[]> {
    return Promise.resolve([...new Set(this.references().map((r) => r.unitId))]);
  }

  remove(id: string): Promise<'removed' | 'not-found' | 'in-use'> {
    const i = this.units.findIndex((u) => u.id === id);
    if (i < 0) return Promise.resolve('not-found');
    if (this.references().some((r) => r.unitId === id)) return Promise.resolve('in-use');
    this.units.splice(i, 1);
    return Promise.resolve('removed');
  }

  /** Tên hiện tại của Unit `id`; `undefined` khi không có trong danh mục. */
  currentName(id: string): string | undefined {
    return this.units.find((u) => u.id === id)?.name;
  }
}

/** `markSent`, `markFailed` giả lập flow Power Automate cập nhật item. */
export class InMemoryNotificationRepo implements NotificationRepo {
  private readonly items = new Map<string, NotificationEntry>();

  constructor(private readonly clock: Clock) {}

  enqueue(n: NewNotification): Promise<void> {
    if (!this.items.has(n.key)) {
      const now = this.clock.now();
      this.items.set(n.key, { ...copy(n), status: 'QUEUED', error: null, createdAt: now, updatedAt: now });
    }
    return Promise.resolve();
  }

  replaceCard(key: string, card: unknown): Promise<boolean> {
    const current = this.items.get(key);
    if (current) this.items.set(key, { ...current, card: copy(card), status: 'QUEUED', error: null, updatedAt: this.clock.now() });
    return Promise.resolve(current !== undefined);
  }

  listInRange(from: LocalDate, to: LocalDate): Promise<NotificationEntry[]> {
    return Promise.resolve([...this.items.values()].filter((n) => inRange(n.workDate, from, to)).map(copy));
  }

  markSent(key: string): void {
    this.flowUpdate(key, { status: 'SENT', error: null });
  }

  markFailed(key: string, error: string): void {
    this.flowUpdate(key, { status: 'FAILED', error });
  }

  private flowUpdate(key: string, patch: Pick<NotificationEntry, 'status' | 'error'>): void {
    const current = this.items.get(key);
    if (!current) throw new Error(`Không có thông báo ${key}`);
    this.items.set(key, { ...current, ...patch });
  }
}

export class InMemoryClickUpArchiveRepo implements ClickUpArchiveRepo {
  private readonly archives = new Map<string, ClickUpArchive>();
  private readonly statuses = new Map<string, ClickUpSyncStatus>();

  listWeek(personnelId: string, week: IsoWeek): Promise<ClickUpArchive[]> {
    const prefix = `${personnelId}|${isoWeekLabel(week)}|`;
    return Promise.resolve([...this.archives].filter(([k]) => k.startsWith(prefix)).map(([, a]) => copy(a)));
  }

  save(archive: ClickUpArchive): Promise<void> {
    this.archives.set(`${archive.personnelId}|${isoWeekLabel(archive.week)}|${archive.project}`, copy(archive));
    return Promise.resolve();
  }

  getStatus(personnelId: string, week: IsoWeek): Promise<ClickUpSyncStatus | null> {
    const status = this.statuses.get(`${personnelId}|${isoWeekLabel(week)}`);
    return Promise.resolve(status === undefined ? null : copy(status));
  }

  saveStatus(status: ClickUpSyncStatus): Promise<void> {
    this.statuses.set(`${status.personnelId}|${isoWeekLabel(status.week)}`, copy(status));
    return Promise.resolve();
  }
}

export class InMemoryClickUpUserLinkRepo implements ClickUpUserLinkRepo {
  private readonly links = new Map<string, ClickUpUserLink>();

  get(personnelId: string): Promise<ClickUpUserLink | null> {
    const link = this.links.get(personnelId);
    return Promise.resolve(link === undefined ? null : copy(link));
  }

  save(link: ClickUpUserLink): Promise<void> {
    this.links.set(link.personnelId, copy(link));
    return Promise.resolve();
  }

  delete(personnelId: string): Promise<void> {
    this.links.delete(personnelId);
    return Promise.resolve();
  }
}

export class InMemoryTimesheetHashRepo implements TimesheetHashRepo {
  private readonly hashes = new Map<string, string>();

  get(keys: string[]): Promise<Map<string, string>> {
    return Promise.resolve(new Map(keys.flatMap((k) => (this.hashes.has(k) ? [[k, this.hashes.get(k)!] as const] : []))));
  }

  save(entries: TimesheetHash[]): Promise<void> {
    for (const e of entries) this.hashes.set(e.key, e.hash);
    return Promise.resolve();
  }

  /** Chỉ test dùng: quên mọi dấu băm, như chưa gửi dòng nào. */
  clear(): void {
    this.hashes.clear();
  }
}

export class InMemoryLateReminderSendRepo implements LateReminderSendRepo {
  /** Mọi lượt theo thứ tự ghi, kèm mail đã lưu: test đọc để kiểm lịch sử. */
  readonly all: (LateReminderSend & NewLateReminderSend)[] = [];

  constructor(private readonly clock: Clock) {}

  latest(month: string): Promise<Map<string, LateReminderSend>> {
    this.closeInterrupted();
    return Promise.resolve(new Map(this.all.filter((s) => s.month === month).map((s) => [s.personnelId, this.toSend(s)])));
  }

  start(send: NewLateReminderSend, lastSeenId: string | null): Promise<{ started: LateReminderSend } | { refused: 'sending' | 'newer' }> {
    this.closeInterrupted();
    const last = this.all.findLast((s) => s.month === send.month && s.personnelId === send.personnelId);
    if (last?.result === 'SENDING') return Promise.resolve({ refused: 'sending' });
    if ((last?.id ?? null) !== lastSeenId) return Promise.resolve({ refused: 'newer' });
    const added = { ...copy(send), id: String(this.all.length + 1), at: this.clock.now(), result: 'SENDING' as const };
    this.all.push(added);
    return Promise.resolve({ started: this.toSend(added) });
  }

  finish(id: string, result: Exclude<LateReminderSendResult, 'SENDING'>): Promise<void> {
    const send = this.all.find((s) => s.id === id);
    if (send !== undefined) send.result = result;
    return Promise.resolve();
  }

  private toSend({ id, personnelId, at, result }: LateReminderSend): LateReminderSend {
    return { id, personnelId, at, result };
  }

  private closeInterrupted(): void {
    const cutoff = this.clock.now().getTime() - LATE_REMINDER_INTERRUPTED_MS;
    for (const s of this.all) if (s.result === 'SENDING' && s.at.getTime() <= cutoff) s.result = 'UNKNOWN';
  }
}

export function createInMemoryRepos(clock: Clock) {
  const units = new InMemoryUnitRepo();
  const employees = new InMemoryEmployeeRepo(units);
  const attendance = new InMemoryAttendanceRepo(units);
  units.linkReferences(() => [...employees.unitReferences(), ...attendance.unitReferences()]);
  // Hai repo kiểm tra trùng ngày của nhau; closure chỉ đọc `swapWorkdays` khi được gọi, lúc đó đã tạo xong.
  const holidays = new InMemoryHolidayRepo((): LocalDate[] => swapWorkdays.dates());
  const swapWorkdays = new InMemorySwapWorkdayRepo(holidays);
  return {
    employees,
    leaves: new InMemoryLeaveRepo(),
    holidays,
    swapWorkdays,
    attendance,
    requests: new InMemoryRequestRepo(clock),
    logs: new InMemoryAdjustmentLogRepo(),
    botState: new InMemoryBotStateRepo(clock),
    notifications: new InMemoryNotificationRepo(clock),
    logworkEntries: new InMemoryLogworkEntryRepo(),
    logworkDrafts: new InMemoryLogworkDraftRepo(),
    logworkProjects: new InMemoryLogworkProjectRepo(),
    units,
    clickUpArchives: new InMemoryClickUpArchiveRepo(),
    clickUpUserLinks: new InMemoryClickUpUserLinkRepo(),
    timesheetHashes: new InMemoryTimesheetHashRepo(),
    lateReminderSends: new InMemoryLateReminderSendRepo(clock),
  };
}

export type InMemoryRepos = ReturnType<typeof createInMemoryRepos>;
