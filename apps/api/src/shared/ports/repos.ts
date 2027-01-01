import type { AdjustmentLog } from '../model/adjustment-log.js';
import type { AttendanceRecord } from '../model/attendance.js';
import type { CardLogEntry } from '../model/bot-state.js';
import type { ClickUpArchive, ClickUpSyncStatus, ClickUpUserLink } from '../model/clickup-archive.js';
import type { Employee } from '../model/employee.js';
import type { LateReminderSend, LateReminderSendResult, NewLateReminderSend } from '../model/late-reminder.js';
import type { Holiday, Leave, SwapWorkday } from '../model/leave.js';
import type {
  LogworkProject,
  LogworkDraft,
  LogworkDraftFields,
  LogworkDraftKey,
  LogworkEntry,
  LogworkEntryFields,
  LogworkEntryKey,
  LogworkEntryOrigin,
} from '../model/logwork.js';
import type { NewNotification, NotificationEntry } from '../model/notification.js';
import type { HrRequest, NewHrRequest } from '../model/request.js';
import type { CatalogUnit } from '../model/unit.js';
import type { IsoWeek, LocalDate } from '../time.js';

// Mọi khoảng ngày (`from`, `to`) lấy cả hai đầu.

export interface EmployeeRepo {
  /** Trả cả người không `Active`. */
  list(): Promise<Employee[]>;
}

export interface LeaveRepo {
  listInRange(from: LocalDate, to: LocalDate): Promise<Leave[]>;
}

export interface HolidayRepo {
  listInRange(from: LocalDate, to: LocalDate): Promise<Holiday[]>;
}

/**
 * Ngày định thêm đã có trong lịch nên không ghi gì (ADR 0015): `clash` là loại đã có ở các ngày đó, `dates` là các ngày
 * đó, theo ngày.
 */
export interface CalendarClash {
  clash: 'holiday' | 'swapWorkday';
  dates: LocalDate[];
}

/** Ghi Ngày lễ từ trang Ngày lễ (#116). Mỗi ngày một dòng, `date` không trùng. */
export interface HolidayWriter {
  /**
   * Mỗi ngày trong `dates` thành một Ngày lễ tên `name`, tất cả hoặc không: có ngày đã là Ngày lễ thì trả các ngày
   * đó với `clash: 'holiday'`; không có thì các ngày đã là Ngày làm thay với `clash: 'swapWorkday'`; khi đó không ghi
   * gì. `added` theo ngày.
   */
  addDates(dates: LocalDate[], name: string): Promise<{ added: Holiday[] } | CalendarClash>;
  /**
   * Đặt tên `name` cho mọi ngày trong `dates` (#117), tất cả hoặc không: có ngày không phải Ngày lễ thì trả các ngày đó
   * (theo ngày) trong `missing` và không đổi gì. `renamed` theo ngày, mỗi ngày một lần dù `dates` lặp.
   */
  renameDates(dates: LocalDate[], name: string): Promise<{ renamed: Holiday[] } | { missing: LocalDate[] }>;
  /** Xóa Ngày lễ của mọi ngày trong `dates` (#117), tất cả hoặc không như `renameDates`. `deleted` theo ngày. */
  deleteDates(dates: LocalDate[]): Promise<{ deleted: LocalDate[] } | { missing: LocalDate[] }>;
}

export interface SwapWorkdayRepo {
  listInRange(from: LocalDate, to: LocalDate): Promise<SwapWorkday[]>;
}

/** Ghi Ngày làm thay từ trang Ngày lễ (ADR 0015). Mỗi ngày một dòng, `date` không trùng. */
export interface SwapWorkdayWriter {
  /**
   * Thêm Ngày làm thay `name` vào `date`. Ngày đã là Ngày lễ hay Ngày làm thay thì trả `CalendarClash` (Ngày lễ xét
   * trước) và không ghi gì; kiểm tra cả hai loại trong cùng giao dịch với lượt ghi.
   */
  addDate(date: LocalDate, name: string): Promise<{ added: SwapWorkday } | CalendarClash>;
  /** Đặt tên `name` cho Ngày làm thay của `date`; `null` khi ngày đó không phải Ngày làm thay. */
  renameDate(date: LocalDate, name: string): Promise<SwapWorkday | null>;
  /** Xóa Ngày làm thay của `date`; `false` khi ngày đó không phải Ngày làm thay. */
  deleteDate(date: LocalDate): Promise<boolean>;
}

export interface AttendanceRepo {
  get(recordId: string): Promise<AttendanceRecord | null>;
  listInRange(from: LocalDate, to: LocalDate): Promise<AttendanceRecord[]>;
  /**
   * Cách ghi duy nhất. Các lượt cùng `recordId` chạy tuần tự.
   * `fn` phải thuần, không sửa `current`, và có thể bị gọi lại nhiều lần khi thử lại.
   * `fn` phải đặt giá trị tuyệt đối, không cộng dồn: một lần ghi đã thành công nhưng response
   * lỗi có thể khiến `fn` chạy lại trên chính kết quả của nó.
   * `current` của lần gọi `fn` cuối cùng chính là bản ghi bị thay thế (dùng làm giá trị cũ cho log).
   * `fn` ném lỗi thì bản ghi giữ nguyên và promise reject với lỗi đó.
   */
  mutate(
    recordId: string,
    fn: (current: AttendanceRecord | null) => AttendanceRecord,
  ): Promise<AttendanceRecord>;
}

/** Dòng logwork nhập trên site (ADR 0003). */
export interface LogworkEntryRepo {
  /** Các dòng của một người một ngày, theo giờ. */
  listDay(personnelId: string, workDate: LocalDate): Promise<LogworkEntry[]>;
  /** Các dòng của một người trong [`from`, `to`], theo ngày rồi giờ. */
  listRange(personnelId: string, from: LocalDate, to: LocalDate): Promise<LogworkEntry[]>;
  /** Dòng của mọi người trong [`from`, `to`], cho báo cáo. Không hứa thứ tự. */
  listInRange(from: LocalDate, to: LocalDate): Promise<LogworkEntry[]>;
  /**
   * Thêm một dòng; `lineId` do nơi lưu cấp. Không kèm `origin` là dòng site. `requestId` không trùng trong dòng của một
   * người: trùng thì ném lỗi.
   */
  add(entry: Omit<LogworkEntry, 'lineId'>, origin?: LogworkEntryOrigin): Promise<LogworkEntry>;
  /** Dòng của người đó đã thêm với `requestId`; `null` khi chưa có. */
  findByRequestId(personnelId: string, requestId: string): Promise<LogworkEntry | null>;
  /** Nơi dòng `key` được thêm; `null` khi người đó không có dòng này vào ngày đó. */
  originOf(key: LogworkEntryKey): Promise<LogworkEntryOrigin | null>;
  /** Sửa dòng `key`, giữ giờ. `null` khi người đó không có dòng này vào ngày đó. */
  update(key: LogworkEntryKey, fields: LogworkEntryFields): Promise<LogworkEntry | null>;
  /** `false` khi người đó không có dòng này vào ngày đó. */
  remove(key: LogworkEntryKey): Promise<boolean>;
}

/** Bản nháp logwork (ADR 0011). */
export interface LogworkDraftRepo {
  /** Mọi bản nháp của một người, theo giờ tạo; cùng giờ thì theo thứ tự thêm. */
  list(personnelId: string): Promise<LogworkDraft[]>;
  /** Thêm; `draftId` do nơi lưu cấp. `requestId` trùng trong bản nháp của người đó thì ném lỗi. */
  add(draft: Omit<LogworkDraft, 'draftId'>): Promise<LogworkDraft>;
  /** Bản nháp của người đó với `requestId`; `null` khi không có. */
  findByRequestId(personnelId: string, requestId: string): Promise<LogworkDraft | null>;
  /** Sửa các trường của bản nháp `key`. `null` khi người đó không có bản nháp này. */
  update(key: LogworkDraftKey, fields: LogworkDraftFields): Promise<LogworkDraft | null>;
  /**
   * Gỡ bản nháp `key` và trả nó, một bước: hai lượt cùng lúc chỉ một lượt nhận được bản nháp (bỏ hay xác nhận).
   * `null` khi người đó không có bản nháp này.
   */
  remove(key: LogworkDraftKey): Promise<LogworkDraft | null>;
}

/** Tên hoặc mã ClickUp đã thuộc dự án khác. */
export type LogworkProjectConflict = 'duplicate-name' | 'duplicate-code';

/**
 * Sửa dự án: trường không có trong patch thì giữ nguyên; `code: null` xóa mã, `description: null` xóa mô tả, `chatId: null` gỡ Nhóm dự án.
 */
export interface LogworkProjectPatch {
  name?: string;
  active?: boolean;
  code?: string | null;
  description?: string | null;
  chatId?: string | null;
}

/** Trường không bắt buộc khi thêm dự án; không gửi thì `null`. */
export type LogworkProjectAddFields = Pick<LogworkProjectPatch, 'code' | 'description' | 'chatId'>;

/**
 * Dự án logwork (issue #67). Tên không trùng nhau, mã ClickUp khác `null` cũng không trùng nhau, đều không phân biệt
 * hoa thường, kể cả dự án ngừng dùng.
 */
export interface LogworkProjectRepo {
  /** Mọi dự án, kể cả ngừng dùng, theo thứ tự hiển thị. */
  list(): Promise<LogworkProject[]>;
  /** Thêm vào cuối, đang dùng. Tên hoặc mã đã có thì trả xung đột (tên xét trước), không thêm. */
  add(name: string, fields?: LogworkProjectAddFields): Promise<LogworkProject | LogworkProjectConflict>;
  /**
   * Đổi tên, mã ClickUp, mô tả, Nhóm dự án, bật tắt `active`, giữ thứ tự. Tên hoặc mã thuộc dự án khác thì trả xung đột (tên xét
   * trước); khi đó không đổi gì.
   */
  update(id: string, patch: LogworkProjectPatch): Promise<LogworkProject | 'not-found' | LogworkProjectConflict>;
  /** Đặt thứ tự hiển thị theo `ids`. `false` và không đổi gì khi `ids` không đúng là tập mọi dự án. */
  reorder(ids: string[]): Promise<boolean>;
}

/** Danh mục Unit (ADR 0004). Tên không trùng nhau, không phân biệt hoa thường, kể cả Unit ngừng dùng. */
export interface UnitRepo {
  /** Mọi Unit, kể cả ngừng dùng, theo tên. */
  list(): Promise<CatalogUnit[]>;
  /** Thêm Unit đang dùng. `null` khi tên đã có. */
  add(name: string): Promise<CatalogUnit | null>;
  /** Đổi tên, giữ id. Tên thuộc Unit khác thì `duplicate`; khi đó không đổi gì. */
  rename(id: string, name: string): Promise<CatalogUnit | 'not-found' | 'duplicate'>;
  /** Ngừng dùng (`false`) hoặc dùng lại (`true`). Ngừng dùng khi Unit còn nhân viên Active thì `in-use`, không đổi gì. */
  setActive(id: string, active: boolean): Promise<CatalogUnit | 'not-found' | 'in-use'>;
  /** Id các Unit đã từng dùng: có nhân viên (mọi trạng thái) hoặc bản ghi chấm công. Không hứa thứ tự. */
  usedIds(): Promise<string[]>;
  /** Xóa Unit chưa từng dùng. Unit đã dùng thì `in-use`, không xóa (chỉ ngừng dùng được). */
  remove(id: string): Promise<'removed' | 'not-found' | 'in-use'>;
  /** Đặt (`folderId`) hoặc xóa (`null`) Folder ClickUp của Unit. Không kiểm tra Folder trên ClickUp. */
  setClickUpFolder(id: string, folderId: string | null): Promise<CatalogUnit | 'not-found'>;
}

/** Bản lưu ClickUp và trạng thái sync theo người, tuần (ADR 0005). */
export interface ClickUpArchiveRepo {
  /** Bản lưu của một người trong một tuần, mỗi dự án một bản. Không hứa thứ tự. */
  listWeek(personnelId: string, week: IsoWeek): Promise<ClickUpArchive[]>;
  /** Tạo, hoặc ghi đè task của bản lưu cùng người, tuần, dự án. */
  save(archive: ClickUpArchive): Promise<void>;
  /** Lần sync gần nhất của một người, một tuần; chưa sync lần nào thì `null`. */
  getStatus(personnelId: string, week: IsoWeek): Promise<ClickUpSyncStatus | null>;
  /** Ghi đè trạng thái sync của người, tuần đó. */
  saveStatus(status: ClickUpSyncStatus): Promise<void>;
}

/** Tài khoản ClickUp đã khớp, mỗi người một dòng (ADR 0016). */
export interface ClickUpUserLinkRepo {
  /** Chưa lưu thì `null`. */
  get(personnelId: string): Promise<ClickUpUserLink | null>;
  /** Tạo, hoặc ghi đè dòng của người đó. */
  save(link: ClickUpUserLink): Promise<void>;
  /** Xóa dòng của người đó; chưa có thì thôi. */
  delete(personnelId: string): Promise<void>;
}

/** Dấu băm nội dung một dòng Bảng giờ, theo khóa dòng. */
export interface TimesheetHash {
  key: string;
  hash: string;
}

/** Dấu băm nội dung dòng Bảng giờ mà flow đã nhận lần gần nhất, theo khóa dòng (ADR 0008). */
export interface TimesheetHashRepo {
  /** Dấu băm đã lưu của các khóa trong `keys`; khóa chưa lưu thì không có trong Map. */
  get(keys: string[]): Promise<Map<string, string>>;
  /** Tạo, hoặc ghi đè dấu băm của từng khóa. */
  save(entries: TimesheetHash[]): Promise<void>;
}

/**
 * Các lượt gửi Mail nhắc đi muộn, mỗi lần bấm Send một dòng (ADR 0019). Lượt `SENDING` quá `LATE_REMINDER_INTERRUPTED_MS`
 * được ghi lại thành `UNKNOWN` ở lần `latest` hoặc `start` kế tiếp.
 */
export interface LateReminderSendRepo {
  /** Lượt mới nhất trong `month` của từng người, theo mã nhân viên; người chưa được gửi thì không có trong Map. */
  latest(month: string): Promise<Map<string, LateReminderSend>>;
  /**
   * Ghi lượt mới ở trạng thái `SENDING`. Không ghi gì khi người đó đang có lượt `SENDING` của tháng (`sending`), hoặc lượt
   * mới nhất không phải `lastSeenId` (`newer`). Kiểm và ghi là một bước: các lượt cùng lúc chỉ một lượt được ghi.
   */
  start(send: NewLateReminderSend, lastSeenId: string | null): Promise<{ started: LateReminderSend } | { refused: 'sending' | 'newer' }>;
  /** Ghi kết quả thật, kể cả khi lượt đã bị coi là `UNKNOWN`. */
  finish(id: string, result: Exclude<LateReminderSendResult, 'SENDING'>): Promise<void>;
}

export interface RequestRepo {
  /** Trùng mã đơn thì trả đơn đã có, không ném lỗi. */
  create(req: NewHrRequest): Promise<HrRequest>;
  get(requestId: string): Promise<HrRequest | null>;
  listInRange(from: LocalDate, to: LocalDate): Promise<HrRequest[]>;
  /** Cùng ngữ nghĩa với `AttendanceRepo.mutate`. Đơn không tồn tại thì reject. */
  mutate(requestId: string, fn: (current: HrRequest) => HrRequest): Promise<HrRequest>;
}

export interface AdjustmentLogRepo {
  /** Không tự thử lại khi gặp 5xx hoặc timeout (tránh log trùng); lỗi thì reject cho nơi gọi. */
  append(entries: Omit<AdjustmentLog, 'id'>[]): Promise<void>;
  /** Lọc theo ngày của `at` tính theo giờ VN. */
  listInRange(from: LocalDate, to: LocalDate): Promise<AdjustmentLog[]>;
}

export interface BotStateRepo {
  getCard(key: string): Promise<CardLogEntry | null>;
  /** Khóa là `key`: tạo mới hoặc ghi đè. */
  putCard(entry: Omit<CardLogEntry, 'updatedAt'>): Promise<void>;
  listCards(workDate: LocalDate): Promise<CardLogEntry[]>;
}

export interface NotificationRepo {
  /** Tạo item `QUEUED`. `key` đã có thì không làm gì, kể cả khi `card` khác. */
  enqueue(n: NewNotification): Promise<void>;
  /**
   * Thay thẻ của item `key` và đưa về `QUEUED` để gửi lại: item đã có `messageId` thì flow cập nhật tin đó,
   * chưa có thì gửi tin mới. `false` khi không có item.
   */
  replaceCard(key: string, card: unknown): Promise<boolean>;
  /** Lọc theo `WorkDate`, lấy cả hai đầu. */
  listInRange(from: LocalDate, to: LocalDate): Promise<NotificationEntry[]>;
}
