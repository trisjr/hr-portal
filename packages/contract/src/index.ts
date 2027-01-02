/**
 * DTO dùng chung giữa `apps/api` và `apps/web`: chỉ kiểu JSON thuần (cùng danh sách tên tín hiệu realtime, danh sách
 * verb thao tác và các câu 403), không import từ `apps/api`.
 * Mỗi kiểu phản chiếu một kiểu trong `apps/api/src`, với `Date` → chuỗi ISO 8601 và
 * `LocalDate` (`YYYY-MM-DD`) / `LocalTime` (`HH:MM`) → `string`.
 * Riêng các union trạng thái màn hình (`…StateDto<Time>`, `LatePromptDto`) đi chiều ngược lại: định nghĩa một lần ở đây,
 * `Time` mặc định là chuỗi ISO, API dùng bản `<Date>`.
 */

/** Chuỗi ISO 8601, bản JSON của `Date`. */
export type IsoDateTime = string;
/** Ngày theo giờ VN, dạng `YYYY-MM-DD`. */
export type LocalDateStr = string;

export type Role = 'Member' | 'Head' | 'Admin' | 'CEO';
export type ShiftName = 'MORNING' | 'AFTERNOON';
/** Loại nghỉ phép, như `LeaveType` của domain. */
export type LeaveType = 'P' | 'Ô' | 'KL';
export type RequestType = 'LATE_GRACE' | 'MISSING_PUNCH' | 'NO_LOGWORK' | 'ABSENT_SHIFT';
export type RequestStatus = 'OPEN' | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED' | 'HAS_LOGWORK';

/** Tín hiệu server đẩy qua `/api/events`, không kèm dữ liệu (ADR 0006). Thêm tín hiệu thì thêm tên vào đây. */
export const LIVE_SIGNALS = ['today', 'approvals', 'attendance'] as const;
export type LiveSignal = (typeof LIVE_SIGNALS)[number];

/** Bản JSON của `AbsenceDecision`: quyết định của Admin cho một ca vắng. */
export interface AbsenceDecisionDto {
  code: 'P' | 'KL' | 'Ro';
  fullDay: boolean;
  ruleBreach: boolean;
}

/**
 * Người xem được làm gì, server tính từ đúng các quy tắc nó dùng để chặn route (`permissionsOf` của API).
 */
export interface ViewerPermissions {
  /** Quyền Admin: Admin và CEO (ADR 0012). */
  adminRights: boolean;
  /** Quản lý dữ liệu nhân sự (nhân viên, Unit, ngày lễ): owner, Admin, CEO. */
  manageHrData: boolean;
  /** Xem Overview và báo cáo: owner, Admin, CEO, Head có Unit. */
  seeReports: boolean;
  /** Xem Attendance detail: Admin, CEO, Head (Head không có Unit thấy danh sách rỗng). */
  seeAttendanceDetail: boolean;
  /** Có trang Công của tôi: người phải chấm công, bất kể vai. */
  seeMyMonth: boolean;
}

export interface MeDto {
  upn: string;
  isOwner: boolean;
  /**
   * Tính năng bản lưu ClickUp đang bật (server có `CLICKUP_ARCHIVE_TOKEN`, ADR 0005). API luôn gửi; thiếu thì coi như tắt.
   */
  clickUpArchiveEnabled?: boolean;
  /** Sync Bảng giờ sang SharePoint đang bật (server có `TIMESHEET_FLOW_URL`, ADR 0008). API luôn gửi; thiếu thì coi như tắt. */
  timesheetSyncEnabled?: boolean;
  /** Agent AI ghi logwork qua MCP đang bật (server có `MCP_ENABLED=true`, ADR 0010). API luôn gửi; thiếu thì coi như tắt. */
  logworkMcpEnabled?: boolean;
  /** Bắt buộc, khác các cờ môi trường ở trên: bản web do chính API này phục vụ nên luôn đi cùng nhau. */
  can: ViewerPermissions;
  /** `unit` là tên Unit. */
  employee: { personnelId: string; fullName: string; role: Role; unit: string | null } | null;
}

/** Bản JSON của `HrRequest` (`shared/model/request.ts`). */
export interface HrRequestDto {
  requestId: string;
  type: RequestType;
  personnelId: string;
  workDate: LocalDateStr;
  shift: ShiftName | null;
  reason: string;
  note: string | null;
  status: RequestStatus;
  approver: string | null;
  decidedBy: string | null;
  decidedAt: IsoDateTime | null;
  submitDeadline: IsoDateTime | null;
  createdAt: IsoDateTime;
  /** Gửi kèm khi quyết hoặc mở lại đơn; lệch với server thì lượt đó bị từ chối. */
  version: number;
  absence: AbsenceDecisionDto | null;
}

/**
 * Bản JSON của `LogworkEntry` (`shared/model/logwork.ts`), bỏ người và ngày vì màn đã có. Thêm, sửa gửi `links` là
 * một chuỗi, mỗi link một dòng.
 */
export interface LogworkEntryDto {
  lineId: string;
  /** Lúc bấm thêm dòng; sửa dòng không đổi. */
  addedAt: IsoDateTime;
  project: string;
  content: string;
  /** URL `http(s)`, theo thứ tự nhập. */
  links: string[];
  /** Chi tiết dòng logwork: chữ thuần, giữ xuống dòng; `null` khi không có. */
  detail: string | null;
}

/** Một dự án đang dùng trong ô chọn của form logwork: lượt ghi gửi `name`; `description` hiện dưới ô chọn, `null` khi chưa có. */
export interface LogworkProjectOptionDto {
  name: string;
  description: string | null;
}

/**
 * Bản JSON của `LogworkEditor` (`apps/api/src/bot/view.ts`): logwork người xem nhập trên màn Check-out chiều.
 * Thêm, sửa, xóa qua `POST /api/actions` với verb `addLogwork`, `editLogwork`, `deleteLogwork`.
 */
export interface LogworkEditorDto {
  /** Người xem phải logwork; `false` là ghi tự nguyện, không có cảnh báo chưa có logwork. */
  required: boolean;
  /** Dự án đang dùng, theo thứ tự Admin đặt; rỗng thì form hiện thông báo và không thêm được dòng. */
  projects: LogworkProjectOptionDto[];
  /** Theo giờ; rỗng mà `required` thì hiện cảnh báo chưa có logwork. */
  entries: LogworkEntryDto[];
}

/** Một người trong bộ chọn người của trang Logwork (`GET /api/logwork-people`, #60). */
export interface LogworkPersonDto {
  personnelId: string;
  /** `Mã - Tên (Unit)`. */
  label: string;
}

/**
 * Bản JSON của `LogworkDraft` (ADR 0011): dòng agent AI ghi lúc chủ không đang trong ca, chờ chủ xác nhận. Chưa phải
 * logwork, không mang ngày. Bỏ người, token và `requestId`.
 */
export interface LogworkDraftDto {
  draftId: string;
  /** Lúc agent tạo bản nháp; dòng logwork khi xác nhận có giờ lúc xác nhận. */
  createdAt: IsoDateTime;
  project: string;
  content: string;
  links: string[];
  /** Chi tiết dòng logwork của bản nháp: chữ thuần, giữ xuống dòng; `null` khi không có. Xác nhận thì đi theo sang dòng. */
  detail: string | null;
}

/** Một ngày nhập logwork trên trang Logwork (`GET /api/logwork/:month`). */
export interface LogworkDayDto {
  date: LocalDateStr;
  /** Nghỉ phép cả hai ca: trang ghi "On leave" thay cho "No logwork". Vẫn ghi được logwork. */
  onLeave: boolean;
  /** Theo giờ. */
  entries: LogworkEntryDto[];
}

/**
 * Trang Logwork của người xem cho một tháng (`GET /api/logwork/:month`, `month` dạng `YYYY-MM`). Thêm, sửa, xóa qua
 * `POST /api/actions` với verb `addLogwork`, `editLogwork`, `deleteLogwork` và `workDate` của ngày đó.
 */
export interface LogworkMonthDto {
  /** `YYYY-MM`. */
  month: string;
  /** Người có logwork trên trang: người xem, hoặc người người xem được đọc (#60). Khác người xem thì trang chỉ xem. */
  person: { personnelId: string; fullName: string };
  /** `false`: người đó ghi tự nguyện (ADR 0013), không có ngày thiếu logwork; không còn `Active` thì `days` rỗng. */
  required: boolean;
  /** Giờ chốt công của tháng: 10:30 ngày 1 tháng sau. */
  closesAt: IsoDateTime;
  /** Đã qua `closesAt`: tháng chỉ còn xem, không có nút thêm, sửa, xóa. */
  closed: boolean;
  /** Dự án đang dùng cho form thêm dòng, theo thứ tự Admin đặt. */
  projects: LogworkProjectOptionDto[];
  /** Ngày làm việc của người xem trong tháng, tới hôm nay, mới nhất trước. */
  days: LogworkDayDto[];
  /**
   * Mọi bản nháp logwork đang chờ xác nhận của người đó, không theo ngày hay tháng, theo giờ tạo (ADR 0011). Chỉ chủ
   * thấy: người khác xem thì luôn rỗng. Không tính là có logwork. Xác nhận qua `POST /api/actions` với verb
   * `confirmDraft`, `confirmDrafts`: dòng thuộc ngày xác nhận.
   */
  drafts: LogworkDraftDto[];
}

/**
 * Một token cá nhân của người xem (`GET /api/personal-tokens`, ADR 0010). Không bao giờ có token hay hash của nó.
 * Token đã thu hồi không còn trong danh sách; token hết hạn vẫn còn tới khi chủ thu hồi. Các quyền `can*` chọn lúc tạo và
 * là quyền đang có hiệu lực: chủ thôi giữ vai được phép thì quyền đó là `false`.
 */
export interface PersonalAccessTokenDto {
  id: string;
  name: string;
  createdAt: IsoDateTime;
  expiresAt: IsoDateTime;
  /** Đã tới `expiresAt` theo đồng hồ của service: `/mcp` không nhận token này nữa. */
  expired: boolean;
  /** `null` khi chưa dùng lần nào. */
  lastUsedAt: IsoDateTime | null;
  /** Agent dùng token này gửi được Tin agent (ADR 0018). Chọn lúc tạo, không đổi được sau đó. */
  canSendMessages: boolean;
  /** Agent dùng token này quản lý được Ngày lễ và Ngày làm thay (ADR 0020). Chọn lúc tạo, chỉ người có `manageHrData`. */
  canManageHolidays: boolean;
  /** Agent dùng token này quản lý được Dự án logwork (ADR 0021). Chọn lúc tạo, chỉ người có `adminRights`. */
  canManageProjects: boolean;
}

/** Hạn chọn được khi tạo token cá nhân, theo ngày. */
export const PERSONAL_ACCESS_TOKEN_LIFETIMES = [30, 60, 90] as const;

/**
 * Kết quả tạo token (`POST /api/personal-tokens` với `{ name, days, canSendMessages?, canManageHolidays?, canManageProjects? }`,
 * `days` thuộc `PERSONAL_ACCESS_TOKEN_LIFETIMES`, không gửi quyền nào thì quyền đó là `false`). Chỉ ở đây có `secret`: trang hiện một lần rồi không lấy lại được.
 */
export interface PersonalAccessTokenCreatedDto {
  token: PersonalAccessTokenDto;
  secret: string;
}

/** Kết quả một lần Sync ClickUp: `noFolder` khi người đó không có Unit hoặc Unit chưa có Folder ClickUp. */
export type ClickUpSyncOutcomeDto = 'synced' | 'failed' | 'noFolder';

/**
 * Sync ClickUp của người xem cho một tuần ISO (`GET /api/clickup-sync` cho tuần hiện tại, `GET /api/clickup-sync/:week`).
 * Bật, tắt qua `PUT /api/clickup-sync` với `{ enabled }`; trả bản này cho tuần hiện tại. Sync tay một tuần qua
 * `POST /api/clickup-sync/:week`, trả bản này cho tuần đó. Chỉ có khi `MeDto.clickUpArchiveEnabled`.
 */
export interface ClickUpSyncWeekDto {
  /** `YYYY-Www`, ví dụ `2026-W50`. */
  week: string;
  /** Người xem đã bật Sync ClickUp. */
  enabled: boolean;
  /** Lý do không bật được (không có Unit, Unit chưa có Folder); `null` khi bật được. */
  blockedReason: string | null;
  /** Bấm sync tay được tuần này (`POST /api/clickup-sync/:week`): đã bật và tuần có dòng logwork hoặc bản lưu. */
  canSync: boolean;
  /** Lần sync gần nhất của tuần này; chưa sync thì `null`. */
  lastSync: { at: IsoDateTime; outcome: ClickUpSyncOutcomeDto; error: string | null } | null;
  /** Bản lưu ClickUp của tuần, mỗi dự án một task, theo tên dự án. */
  tasks: { project: string; url: string }[];
}

/**
 * Kết quả Admin sync một tuần cho một Unit, hoặc một người trong Unit (`POST /api/admin/clickup-sync` với
 * `{ unitId, week, personnelId? }`). Chỉ gồm người đã bật Sync ClickUp, mỗi người một dòng.
 */
export interface AdminClickUpSyncDto {
  /** `YYYY-Www`. */
  week: string;
  /** Tên Unit. */
  unit: string;
  people: {
    personnelId: string;
    fullName: string;
    outcome: ClickUpSyncOutcomeDto;
    error: string | null;
    tasks: { project: string; url: string }[];
  }[];
}

/** Admin bấm sync Bảng giờ (`POST /api/admin/timesheet-sync`, trả 202): lượt sync đã bắt đầu chạy nền, kết quả báo vào Nhóm Admin. */
export interface AdminTimesheetSyncDto {
  status: 'started';
}

/** Bốn mốc bấm của `AttendanceRecord` mà thẻ duyệt đơn hiển thị. */
export interface ApprovalPunchesDto {
  inMorning: IsoDateTime | null;
  outMorning: IsoDateTime | null;
  inAfternoon: IsoDateTime | null;
  outAfternoon: IsoDateTime | null;
}

/** Lời nhắc In muộn trên thẻ Check-in, dùng chung cho cả hai phía (không có field thời gian). */
export type LatePromptDto =
  | { kind: 'none' }
  | { kind: 'askReason'; lateMinutes: number }
  | { kind: 'ineligible'; lateMinutes: number; why: 'TOO_LATE' | 'WEEK_USED' }
  | { kind: 'graceRequested'; lateMinutes: number }
  | { kind: 'reasonSkipped'; lateMinutes: number };

/**
 * Trạng thái thẻ Check-in, định nghĩa một lần cho cả hai phía: `Time` mặc định là chuỗi ISO (JSON),
 * API dùng `CheckInStateDto<Date>`.
 */
export type CheckInStateDto<Time = IsoDateTime> =
  /** Ô chưa có mốc, trước giờ mở khung In: hiện giờ mở, không có nút. `opensAt`: giờ mở khung. */
  | { kind: 'notOpen'; opensAt: Time }
  | { kind: 'open' }
  /** `outAt`: chỉ Out trước khi khung Check-in đóng (Admin chấm hộ về sớm). */
  | { kind: 'expired'; inAt: Time | null; outAt: Time | null }
  /**
   * `note`: ghi chú mốc của In (In muộn không được ân hạn, ADR 0009), `null` khi không có.
   * `acceptsNote`: thẻ còn nhận ghi chú In muộn (`ineligible`, chưa có ghi chú, trước giờ đóng khung In); web hiện form theo cờ này.
   */
  | { kind: 'done'; inAt: Time; late: LatePromptDto; outAt: Time | null; note: string | null; acceptsNote: boolean };

export interface CheckInViewDto {
  personnelId: string;
  workDate: LocalDateStr;
  shift: ShiftName;
  state: CheckInStateDto;
}

/** Trạng thái thẻ Check-out; `Time` như `CheckInStateDto`. */
export type CheckOutStateDto<Time = IsoDateTime> =
  /** Ca chưa có In, chưa có Out, trước giờ hết ca: hiện giờ mở khung Out, không có nút. `opensAt`: giờ hết ca. */
  | { kind: 'notOpen'; opensAt: Time }
  | { kind: 'open' }
  /** Trước giờ hết ca, ca đã có In, chưa có Out: form Out sớm, bắt buộc ghi chú mốc (ADR 0009). `endsAt`: giờ hết ca. */
  | { kind: 'early'; endsAt: Time }
  | { kind: 'expired'; outAt: Time | null }
  /** `note`: ghi chú mốc của Out, `null` khi không có. */
  | { kind: 'done'; outAt: Time; note: string | null };

export interface CheckOutViewDto {
  personnelId: string;
  workDate: LocalDateStr;
  shift: ShiftName;
  /** Ca chiều, người phải logwork: dòng sửa được ngay trên màn. `null`: không có form, không cảnh báo. */
  logworkEditor: LogworkEditorDto | null;
  state: CheckOutStateDto;
}

/** Trạng thái màn duyệt đơn; `Time` như `CheckInStateDto`. */
export type ApprovalStateDto<Time = IsoDateTime> =
  /** Đơn còn mở. `heldBy`: Admin đã chọn Pending (đơn `PENDING`), `null` khi chưa ai xử lý. */
  | { kind: 'pending'; approveBlocked: 'WEEK_USED' | null; heldBy: { name: string; at: Time } | null }
  /**
   * `retry`: đơn đã duyệt nhưng chưa cập nhật được bản ghi; bấm lại để thử.
   * `canReopen`: người xem là Admin quyết được đơn này và đơn mở lại được.
   */
  | { kind: 'decided'; status: RequestStatus; decidedByName: string; decidedAt: Time; retry?: boolean; canReopen: boolean }
  | { kind: 'forbidden' };

export interface ApprovalViewDto {
  request: HrRequestDto;
  /** `unit` là tên Unit. */
  requester: { personnelId: string; fullName: string; unit: string | null };
  punches: ApprovalPunchesDto | null;
  state: ApprovalStateDto;
}

/** Bản JSON của `View` (`apps/api/src/bot/view.ts`), khớp từng `kind`. */
export type ViewDto =
  | { kind: 'checkIn'; view: CheckInViewDto }
  | { kind: 'checkOut'; view: CheckOutViewDto }
  | { kind: 'approval'; view: ApprovalViewDto }
  | { kind: 'exportReady'; month: string; url: string }
  | { kind: 'notice'; title: string; lines: string[] };

/** Bản JSON của `ActionResult`. */
export type ActionResultDto = { kind: 'view'; view: ViewDto } | { kind: 'message'; text: string };

/**
 * Body của một thao tác gửi tới `POST /api/actions`, một biến thể cho mỗi verb. Trên dây mọi giá trị là chuỗi (server bỏ
 * số, mảng, null): `version` là chuỗi số, `fullDay`/`ruleBreach` là `'true' | 'false'`, `links` mỗi link một dòng.
 * Ô nhập bỏ trống (`note`, `reason`, `content`) thì có thể không gửi.
 */
export type ActionRequestDto =
  | {
      verb: 'punch';
      personnelId: string;
      workDate: LocalDateStr;
      card: 'CHECK_IN' | 'CHECK_OUT';
      shift: ShiftName;
      choice: 'confirm';
      /** Ghi chú mốc của Out trước giờ hết ca. */
      note?: string;
      /**
       * Dòng logwork đang gõ ở form Check-out, chưa bấm thêm: server lưu dòng trước rồi mới ghi mốc. Cùng nghĩa với
       * `addLogwork` (`links` mỗi link một dòng); không gửi thì chỉ ghi mốc.
       */
      project?: string;
      content?: string;
      links?: string;
      detail?: string;
    }
  | {
      verb: 'lateReason';
      personnelId: string;
      workDate: LocalDateStr;
      shift: ShiftName;
      /** Lý do xin ân hạn, hoặc Ghi chú mốc của In muộn không được ân hạn. */
      reason?: string;
    }
  | {
      verb: 'addLogwork';
      personnelId: string;
      workDate: LocalDateStr;
      project: string;
      content?: string;
      links: string;
      /** Chi tiết dòng logwork; không gửi thì dòng không có Chi tiết. */
      detail?: string;
    }
  | {
      verb: 'editLogwork';
      personnelId: string;
      workDate: LocalDateStr;
      lineId: string;
      project: string;
      content?: string;
      links: string;
      /** Không gửi thì giữ Chi tiết đang lưu (tab cũ chưa biết trường này); `""` thì xóa. Web mới luôn gửi. */
      detail?: string;
    }
  | { verb: 'deleteLogwork'; personnelId: string; workDate: LocalDateStr; lineId: string }
  | { verb: 'confirmDraft'; personnelId: string; draftId: string }
  | { verb: 'confirmDrafts'; personnelId: string }
  | {
      verb: 'editDraft';
      personnelId: string;
      draftId: string;
      project: string;
      content?: string;
      links: string;
      /** Không gửi thì giữ Chi tiết đang lưu của bản nháp (tab cũ chưa biết trường này); `""` thì xóa. Web mới luôn gửi. */
      detail?: string;
    }
  | { verb: 'discardDraft'; personnelId: string; draftId: string }
  | {
      verb: 'decide';
      requestId: string;
      decision: 'approve' | 'pending' | 'reject';
      note?: string;
      from: 'approval' | 'report';
      /** Phiên bản đơn người xem đã thấy. */
      version: string;
    }
  | {
      verb: 'decideAbsence';
      requestId: string;
      decision: 'P' | 'KL' | 'Ro' | 'pending';
      fullDay?: 'true' | 'false';
      ruleBreach?: 'true' | 'false';
      version: string;
    }
  | { verb: 'reopen'; requestId: string; reason?: string; version: string }
  | {
      verb: 'proxy';
      mode: 'one' | 'all';
      /** `mode: 'all'` gửi chuỗi rỗng. */
      personnelId: string;
      slot: PunchSlotDto;
      workDate: LocalDateStr;
      time: string;
      reason?: string;
    }
  /** Xóa mốc: gỡ một mốc do chấm hộ ghi trên trang Chấm hộ, chế độ một người. */
  | { verb: 'removePunch'; personnelId: string; slot: PunchSlotDto; workDate: LocalDateStr; reason?: string };

export type ActionVerb = ActionRequestDto['verb'];

/** Mọi verb `/api/actions` nhận. Thêm hoặc bỏ verb thì sửa cả `ActionRequestDto`. */
export const ACTION_VERBS = [
  'punch',
  'lateReason',
  'addLogwork',
  'editLogwork',
  'deleteLogwork',
  'confirmDraft',
  'confirmDrafts',
  'editDraft',
  'discardDraft',
  'decide',
  'decideAbsence',
  'reopen',
  'proxy',
  'removePunch',
] as const satisfies readonly ActionVerb[];

/** Một thẻ chấm công hôm nay. Khung chưa mở là trạng thái `notOpen` của chính thẻ. */
export interface TodayPunchDto {
  view: ViewDto;
}

/** Lý do của một đoạn trong đợt nghỉ; nghỉ hai nửa ngày khác loại thì có hai loại. */
export type TimeOffReasonDto = { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; types: LeaveType[] };

export interface TodayDto {
  punches: TodayPunchDto[];
  /** Mọi đơn người xem duyệt được, đơn nộp sớm nhất trước. */
  pending: ApprovalListItemDto[];
  /**
   * Nguồn mốc của bản ghi chấm công hôm nay: có mốc do Admin chấm hộ. Chỉ báo theo ngày vì `SourceAudit` là tập
   * theo bản ghi, không theo từng mốc. Chưa có bản ghi thì `false`.
   */
  sources: { hasProxyPunch: boolean };
  /**
   * Số Điểm cần xử lý của người xem, bằng số điểm trang Công của tôi liệt kê cùng lúc, và giờ chốt công gần nhất trong các
   * tháng có điểm. `null` khi không có điểm nào.
   */
  issues: { count: number; closesAt: IsoDateTime } | null;
  /** Lý do cả ngày không có thẻ chấm công; `null` là ngày làm việc bình thường hoặc người xem không phải chấm công hôm nay. */
  dayOff: { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; type: LeaveType } | null;
  /** Ca nghỉ nửa ngày: không có thẻ chấm công cho ca đó. */
  shiftsOnLeave: { shift: ShiftName; type: LeaveType }[];
  /**
   * Đợt nghỉ chứa hôm nay (GLOSSARY). `ahead`: các đoạn liền nhau cùng lý do, từ hôm nay tới ngày cuối. `next`: ngày đi
   * làm lại, gồm giờ bắt đầu ca đầu tiên, giờ mở khung In của ca đó và các ca phải chấm công. `null` khi `dayOff` là
   * `null`, khi đợt nghỉ dài quá khoảng ngày API xét, hoặc khi sau đó người xem không còn phải chấm công.
   */
  timeOff: {
    from: LocalDateStr;
    to: LocalDateStr;
    ahead: { from: LocalDateStr; to: LocalDateStr; reason: TimeOffReasonDto }[];
    next: { startsAt: IsoDateTime; checkInOpensAt: IsoDateTime; shifts: ShiftName[] };
  } | null;
  /** Ngày lễ từ hôm nay tới một năm sau, sớm nhất trước. Chỉ gửi khi hôm nay không có ca nào; ngày có ca thì rỗng. */
  holidays: { date: LocalDateStr; name: string }[];
  /** Giờ ca theo cấu hình, `HH:MM` giờ VN. */
  shifts: { morning: { start: string; end: string }; afternoon: { start: string; end: string } };
  /** Giờ server lúc trả trang. */
  now: IsoDateTime;
  /**
   * Lần tới trang Today của người xem đổi theo giờ (khung mở hoặc đóng, ca thành ca vắng lúc 08:30 hoặc 14:00; ngày
   * nghỉ cả ngày thì nửa đêm); `null` khi hôm nay không còn gì đổi. Web hẹn giờ tải lại lúc này.
   */
  nextChangeAt: IsoDateTime | null;
}

/** Nghĩa trạng thái do server quyết; web đổi sang màu, luôn kèm chữ. */
export type ReportTone = 'neutral' | 'good' | 'warning' | 'critical';

/** Phần số của một ô chỉ số để vẽ meter và sparkline; chữ hiển thị vẫn là `value` của ô. */
export interface ReportFigureDto {
  /** Số thô; tỷ lệ là 0..1. `null` khi chưa có (mẫu số 0). */
  value: number | null;
  /** Có thì vẽ meter trên thang 0..max (tỷ lệ: 1). */
  max?: number;
  /** Có thì số và meter mang màu trạng thái. */
  tone?: ReportTone;
  /** Vạch so sánh trên meter, vd kỳ trước. */
  compare?: { label: string; value: number; display: string };
  /** Sparkline, cũ trước; điểm cuối là kỳ đang xem. */
  trend?: { label: string; value: number | null; display: string }[];
}

export type ReportSectionDto =
  | { kind: 'metrics'; heading: string; items: { label: string; value: string; figure?: ReportFigureDto }[] }
  | {
      kind: 'list';
      heading: string;
      emptyText: string;
      /** Khác null thì mục có nút duyệt 1 chạm cho đơn đó. */
      items: { text: string; approvalRequestId: string | null }[];
    }
  | { kind: 'table'; heading: string; columns: string[]; rows: string[][] }
  /** Tổng chia phần: một hàng là một thanh xếp chồng (vd cơ cấu ca), nhiều hàng là theo ngày. */
  | {
      kind: 'breakdown';
      heading: string;
      /** Câu tóm tắt, hiện dưới chart và cho trình đọc màn hình. */
      summary: string;
      /** Hiện khi `rows` rỗng. */
      emptyText: string;
      /** Các phần theo thứ tự vẽ; `values` của mỗi hàng theo đúng thứ tự này. */
      parts: { label: string; tone: ReportTone }[];
      /** Nhãn phần chưa có kết quả (vd ca đang mở), vẽ thành rãnh trống. */
      openLabel: string;
      rows: { label: string; values: number[]; open: number }[];
    }
  /** Thanh ngang xếp hạng; server sắp sẵn thứ tự. */
  | {
      kind: 'ranking';
      heading: string;
      summary: string;
      emptyText: string;
      /** Thang chung của các thanh; không có thì lấy giá trị lớn nhất. */
      max?: number;
      rows: { label: string; value: number; display: string; note?: string; tone?: ReportTone }[];
    }
  /** Lưới hàng × cột có mã chữ trong ô (vd người × ngày, ca). */
  | {
      kind: 'matrix';
      heading: string;
      summary: string;
      emptyText: string;
      /**
       * `group` gom các cột liền nhau dưới một đầu chung (vd ngày); `label` là đầu cột (vd AM).
       * `upcoming`: cột của ngày chưa tới, chỉ giữ chỗ cho đủ tuần; mọi ô của cột là `null`.
       */
      columns: { group: string; label: string; upcoming?: boolean }[];
      /** Ô `null`: chưa tới hoặc không tính công. `title` là nghĩa đầy đủ của ô. */
      rows: { label: string; cells: ({ code: string; tone: ReportTone; title: string } | null)[] }[];
      legend: { code: string; label: string; tone: ReportTone }[];
    };

/** Bản JSON của `ReportDocument` (`shared/ports/reports.ts`). */
export interface ReportDto {
  title: string;
  sections: ReportSectionDto[];
}

export interface ApiError {
  error: string;
}

// Câu 403 (`ApiError.error`) API trả, web dùng lại khi chặn sớm theo `MeDto.can` mà chưa cần hỏi server.
/** Trang và route chỉ dành cho quyền Admin (`/api/admin/*`, Duyệt đơn). */
export const ADMIN_ONLY = 'Only Admin and CEO can access this page.';
/** Nhân viên, Unit, ngày lễ, ngày làm bù. */
export const EMPLOYEES_FORBIDDEN = 'Only owner, Admin and CEO can access this page.';
export const REPORT_FORBIDDEN = 'You do not have permission to view this report.';
export const OVERVIEW_FORBIDDEN = 'You do not have permission to view the overview.';
export const ATTENDANCE_DETAIL_FORBIDDEN = 'You do not have permission to view attendance details.';
export const MY_MONTH_FORBIDDEN = 'My month is only for people who must punch in and out.';

/** Một dòng của `GET /api/approvals`; `date` là ngày công của đơn. */
export interface ApprovalListItemDto {
  requestId: string;
  requesterName: string;
  type: RequestType;
  date: LocalDateStr;
  shift: ShiftName | null;
}

export interface ApprovalListDto {
  items: ApprovalListItemDto[];
}

/** Một dòng của trang Nhân viên (`GET /api/employees`), sắp theo mã nhân viên. */
export interface EmployeeDto {
  personnelId: string;
  fullName: string;
  email: string;
  unit: { id: string; name: string } | null;
  role: Role;
  attendanceRequired: boolean;
  logworkRequired: boolean;
  active: boolean;
  startDate: LocalDateStr;
  endDate: LocalDateStr | null;
  /** Tên ngắn (`ShortName`), ví dụ `TrisJr`; `null` là không có. */
  shortName: string | null;
}

/** Body của `POST /api/employees` (thêm một người). Chuỗi rỗng ở trường không bắt buộc là bỏ trống. */
export interface NewEmployeeDto {
  personnelId: string;
  fullName: string;
  email: string;
  /** Id của một Unit đang dùng; chuỗi rỗng là không thuộc Unit nào. */
  unitId: string;
  role: Role;
  attendanceRequired: boolean;
  logworkRequired: boolean;
  active: boolean;
  startDate: LocalDateStr;
  endDate: LocalDateStr;
  /** Tên ngắn: không có khoảng trắng, không trùng người khác (không phân biệt hoa thường). */
  shortName: string;
}

/** Body của `PUT /api/employees/:personnelId` (sửa một người): mã nhân viên là khóa trên đường dẫn, không đổi được. */
export type EmployeeUpdateDto = Omit<NewEmployeeDto, 'personnelId'>;

/** Kết quả `POST /api/employees/import`: số người thêm mới và số người đã có được ghi đè. */
export interface EmployeeImportResultDto {
  created: number;
  updated: number;
}

/** Lỗi 400 của trang Nhân viên: `errors` là từng lỗi, với file import có dạng `"<số dòng>: <cột> <lý do>"`. */
/** Lỗi 400 của `/api/units`: `field` là ô bị lỗi khi lỗi thuộc Folder ClickUp; không có thì lỗi thuộc tên Unit. */
export interface UnitErrorDto extends ApiError {
  field?: 'clickUpFolderId';
}

export interface EmployeeErrorDto extends ApiError {
  errors: string[];
}

/**
 * Một dự án logwork trên trang Logwork projects của Admin (`/api/admin/logwork-projects`), theo thứ tự hiển thị.
 * `active = false`: ngừng dùng, không hiện trên form thêm dòng nhưng các dòng đã có vẫn giữ tên và vẫn tính.
 */
export interface LogworkProjectDto {
  id: string;
  name: string;
  active: boolean;
  /** Mã ClickUp: chữ ngắn thay cho tên trong tên bản lưu ClickUp; `null` khi chưa có. */
  code: string | null;
  /** Mô tả: chữ thuần giải thích dự án dùng cho việc gì; `null` khi chưa có. */
  description: string | null;
  /** ID group chat Teams của Nhóm dự án (ADR 0018); `null` khi chưa gắn. Lúc ghi gửi ID hoặc URL chat Teams. */
  chatId: string | null;
}

/**
 * Một Unit trong danh mục (`/api/units`, owner và Admin), theo tên. `active = false`: Unit ngừng dùng, không gán được
 * cho nhân viên nhưng vẫn hiện trong báo cáo các ngày cũ.
 */
export interface UnitDto {
  id: string;
  name: string;
  active: boolean;
  /** Đã có nhân viên (mọi trạng thái) hoặc bản ghi chấm công: không xóa được, chỉ ngừng dùng. */
  used: boolean;
  /** Họ tên các nhân viên Active role Head của Unit, theo tên. Không phải đúng 1 Head khi `needsHead` là dữ liệu lỗi. */
  heads: string[];
  /** Số nhân viên Active thuộc Unit, mọi role. */
  activeMembers: number;
  /** Unit có Member hoặc Head Active nên phải có đúng 1 Head; Unit chỉ có Admin, CEO thì không. */
  needsHead: boolean;
  /** Id Folder ClickUp chứa bản lưu ClickUp của Unit (ADR 0005); `null` khi Unit chưa có. */
  clickUpFolderId: string | null;
}

/**
 * Một Ngày lễ của `GET /api/holidays?year=YYYY` (owner và Admin), theo ngày. `editable = false`: ngày trước ngày 1 tháng
 * trước (giờ VN), không còn được tính lại nên chỉ xem.
 */
export interface HolidayDto {
  date: string;
  name: string;
  editable: boolean;
}

/** Body của `POST /api/holidays`: mỗi ngày trong [`from`, `to`] (`YYYY-MM-DD`, kể cả thứ Bảy, Chủ nhật) thành Ngày lễ `name`. */
export interface HolidayAddDto {
  from: string;
  to: string;
  name: string;
}

/** Body của `PUT /api/holidays`: đặt tên `name` cho mọi Ngày lễ trong `dates` (`YYYY-MM-DD`). Không tính lại công. */
export interface HolidayRenameDto {
  dates: string[];
  name: string;
}

/** Body của `DELETE /api/holidays`: xóa mọi Ngày lễ trong `dates` (`YYYY-MM-DD`), rồi tính lại công ngay. */
export interface HolidayDeleteDto {
  dates: string[];
}

/**
 * Lỗi 400 (và 404 khi có ngày không phải Ngày lễ) của `POST`, `PUT`, `DELETE /api/holidays`. `field`: ô của form bị
 * lỗi, tên hoặc ngày.
 */
export interface HolidayErrorDto {
  error: string;
  field: 'name' | 'dates';
}

/**
 * Một Ngày làm thay của `GET /api/swap-workdays?year=YYYY` (owner, Admin, CEO), theo ngày: Thứ 7 hoặc CN cả công ty đi
 * làm như ngày thường (ADR 0015). `editable` như `HolidayDto`.
 */
export interface SwapWorkdayDto {
  date: string;
  name: string;
  editable: boolean;
}

/**
 * Body của `POST /api/swap-workdays`: `date` (`YYYY-MM-DD`, Thứ 7 hoặc CN, chưa là Ngày lễ) thành Ngày làm thay `name`,
 * rồi tính lại công ngay. Lỗi trả `HolidayErrorDto`.
 */
export interface SwapWorkdayAddDto {
  date: string;
  name: string;
}

/** Body của `PUT /api/swap-workdays`: đặt tên `name` cho Ngày làm thay `date`. Không tính lại công. */
export interface SwapWorkdayRenameDto {
  date: string;
  name: string;
}

/** Body và kết quả của `DELETE /api/swap-workdays`: xóa Ngày làm thay `date`, rồi tính lại công ngay. */
export interface SwapWorkdayDeleteDto {
  date: string;
}

/** Một lựa chọn trong form chấm hộ của Admin (`GET /api/admin/employees`). */
export interface AdminEmployeeOptionDto {
  personnelId: string;
  label: string;
}

export type PunchSlotDto = 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon';

/** Nguồn của một mốc: tự bấm, chấm hộ, hay `unknown` khi mốc ghi trước khi có Thiết bị bấm. */
export type PunchTriggerDto = 'self' | 'proxy' | 'unknown';

/** Thiết bị bấm (ADR 0007): IP (`unknown` khi không xác định được) và User-Agent thô của request đã ghi mốc. */
export interface PunchDeviceDto {
  ip: string;
  userAgent: string | null;
  /** Nhãn ngắn tính ở server, ví dụ "iPhone · Safari"; không nhận ra thì "Unknown device". */
  label: string;
}

/** Thiết bị bấm đã bị xóa vì ngày làm việc đã qua 3 tháng (ADR 0007); giờ và nguồn mốc vẫn giữ. */
export type ExpiredPunchDeviceDto = 'expired';

/** Một mốc trên trang Attendance detail. Mốc chưa có giờ thì `source` và `device` là `null`. */
export interface AttendanceSlotDto {
  slot: PunchSlotDto;
  time: IsoDateTime | null;
  source: PunchTriggerDto | null;
  /** Chỉ mốc tự bấm có thiết bị bấm; `'expired'` khi đã bị xóa theo hạn lưu. */
  device: PunchDeviceDto | ExpiredPunchDeviceDto | null;
  /** Ghi chú mốc (ADR 0009), ai xem được giờ mốc thì xem được ghi chú; `null` khi mốc không có ghi chú. */
  note: string | null;
}

/** Một người, một ngày trên trang Attendance detail (`GET /api/attendance-detail/:date/:personnelId`): 4 mốc theo thứ tự trong ngày. */
export interface AttendanceDetailDto {
  person: { personnelId: string; fullName: string };
  date: LocalDateStr;
  slots: AttendanceSlotDto[];
}

/** Trạng thái một ca, đúng giá trị lưu trên bản ghi chấm công. */
export type ShiftStatusDto =
  | 'ON_TIME'
  | 'LATE'
  | 'P'
  | 'Ô'
  | 'KL'
  | 'L'
  | 'Ro';

/** Loại Thiết bị bấm, suy từ User-Agent ở server. */
export type PunchDeviceKindDto = 'phone' | 'tablet' | 'desktop';

/**
 * Một mốc trong bảng Attendance detail: giờ (`null` khi chưa có), có phải chấm hộ, có ghi chú mốc, và Thiết bị bấm rút gọn
 * (loại và nhãn, không có IP hay User-Agent thô). `device` là `null` khi chưa bấm, chấm hộ, không nhận ra thiết bị hoặc
 * thiết bị đã bị xóa theo hạn lưu.
 */
export interface AttendanceTablePunchDto {
  time: IsoDateTime | null;
  proxyPunch: boolean;
  hasPunchNote: boolean;
  device: { kind: PunchDeviceKindDto; label: string } | null;
}

/**
 * Một người, một ngày trong bảng Attendance detail. `outOfScope`: ngày đó người xem không được xem (Head, khác Unit),
 * không kèm mốc. Người không có bản ghi ngày đó có 4 mốc trống và trạng thái `null`; trạng thái cũng `null` khi ca đang mở.
 * `employed`: ngày đó nằm trong `StartDate`–`EndDate` của người đó (ô Ngày lễ không có bản ghi chỉ hiện L khi `true`).
 */
export type AttendanceTableDayDto =
  | { date: LocalDateStr; outOfScope: true }
  | {
      date: LocalDateStr;
      outOfScope: false;
      employed: boolean;
      punches: Record<PunchSlotDto, AttendanceTablePunchDto>;
      shiftStatus: Record<ShiftName, ShiftStatusDto | null>;
    };

/** Một người trong bảng Attendance detail; `days` theo đúng thứ tự `AttendanceTableDto.days`. */
export interface AttendanceTableRowDto {
  personnelId: string;
  fullName: string;
  shortName: string | null;
  /**
   * Tên Unit của bản ghi gần nhất trong khoảng mà người xem được xem, không có thì Unit hiện tại; `null`: không thuộc
   * Unit nào. Web nhóm dòng theo Unit này.
   */
  unit: string | null;
  days: AttendanceTableDayDto[];
}

/**
 * Bảng Attendance detail (`GET /api/attendance-detail?from=&to=`, tối đa 7 ngày): mọi người trong phạm vi người xem,
 * sắp theo mã nhân viên. `holiday`: ngày đó là Ngày lễ. `weekend`: chỉ có (luôn `true`) khi ngày đó là Thứ 7, CN mà công ty
 * nghỉ theo lịch chung (ADR 0015). `shifts`: giờ ca theo cấu hình như `TodayDto.shifts`, để web biết
 * ca hôm nay đã bắt đầu chưa.
 */
export interface AttendanceTableDto {
  days: { date: LocalDateStr; holiday: boolean; weekend?: true }[];
  rows: AttendanceTableRowDto[];
  shifts: TodayDto['shifts'];
}

/** Một người trong các danh sách tên của Overview. */
export interface OverviewPersonDto {
  personnelId: string;
  fullName: string;
}

/**
 * Ô "chưa vào ca" của khối Right now, đổi nghĩa theo giờ (server quyết để web không tự tính giờ ca). Ca sáng và ca chiều
 * mỗi ca có pha của mình: trước khi khung In ca sáng mở là `beforeWindow`; từ lúc khung In của một ca mở tới giờ thành ca
 * vắng (08:30 sáng, 14:00 chiều) là `notCheckedIn` (Chưa check-in theo GLOSSARY: ca có khung In đã mở mà chưa có In; từ
 * 13:15 tới 14:00 có thể khác mục "Not Checked In" của báo cáo ngày);
 * còn lại là `absent` (ca vắng hôm nay còn chờ quyết, kể cả Pending).
 * `people` tối đa 8 dòng, `total` là tổng thật (Chưa check-in đếm theo người, ca vắng đếm theo ca).
 */
export type OverviewNotYetInDto =
  | { phase: 'beforeWindow'; opensAt: IsoDateTime }
  | {
      phase: 'notCheckedIn';
      /** Giờ ô này thành ca vắng. */
      until: IsoDateTime;
      total: number;
      people: OverviewPersonDto[];
    }
  | ({ phase: 'absent' } & OverviewAbsentShiftsDto);

/** Ca vắng hôm nay còn chờ quyết (kể cả Pending), đếm theo ca; `people` tối đa 8 dòng, `total` là tổng thật. */
export interface OverviewAbsentShiftsDto {
  total: number;
  people: (OverviewPersonDto & { shift: ShiftName })[];
}

/**
 * Khối "Right now" của Overview. Ngày không làm việc (cuối tuần, Ngày lễ) chỉ có lý do. Số liệu lấy từ đúng các hàm của
 * báo cáo ngày, nên bằng số báo cáo ngày hôm nay hiện cùng lúc.
 */
export type OverviewRightNowDto =
  | { kind: 'nonWorking'; reason: 'weekend' | 'holiday'; holidayName: string | null }
  | {
      kind: 'working';
      /** Người có ít nhất một ca phải chấm công (sau nghỉ phép, Ngày lễ, người không phải chấm công). */
      mustPunch: number;
      /** Người đã có mốc In ở ít nhất một ca phải chấm công. */
      checkedIn: number;
      /** Chưa check-out, đếm theo người. */
      notCheckedOut: number;
      /** Đi muộn đếm theo ca có mốc In muộn; `graced`: số ca trong đó được Ân hạn. */
      late: { total: number; graced: number };
      /**
       * Nghỉ và vắng, đếm theo người mỗi loại: P, Ô, KL là nghỉ phép hoặc ca vắng đã quyết loại đó; Ro là Vắng không phép
       * (ca vắng Admin quyết Ro).
       */
      absence: Record<LeaveType | 'Ro', number>;
      /**
       * Ca thiếu mốc, đếm theo ca trên danh sách "Missing Data" của báo cáo ngày (gồm Out chiều còn thiếu của ngày làm việc
       * trước): người thiếu cả hai ca của một ngày là 2.
       */
      missingEntries: number;
      /** Ca đang mở, đếm theo ca. */
      openShifts: number;
      notYetIn: OverviewNotYetInDto;
      /**
       * Chỉ có từ khi khung In chiều mở tới 14:00, lúc ô chưa vào ca là Chưa check-in ca chiều: ca vắng sáng còn chờ quyết,
       * để Head vẫn thấy chúng. Ngoài khung đó không có trường này.
       */
      morningAbsences?: OverviewAbsentShiftsDto;
    };

/** Số việc chờ quyết của một loại; `oldestWorkDate` (ngày công cũ nhất) chỉ có khi `count > 0`. */
export interface OverviewPendingCountDto {
  count: number;
  oldestWorkDate?: LocalDateStr;
}

/**
 * Khối "Awaiting decision" của Overview (Admin, CEO, owner; Head không có): việc còn mở (`OPEN`, `PENDING`) đếm
 * như trang Approvals, không gồm việc của chính người xem. `monthClose` chỉ có từ ngày làm việc cuối tháng tới giờ chốt
 * công (10:30 ngày 1 tháng sau) và khi còn ca vắng hoặc ngày thiếu logwork của tháng đó chưa quyết; dòng này đếm cả
 * công ty, kể cả việc của chính người xem.
 */
export interface OverviewAwaitingDecisionDto {
  lateGrace: OverviewPendingCountDto;
  absentShifts: OverviewPendingCountDto;
  missingLogwork: OverviewPendingCountDto;
  monthClose?: {
    /** Tháng sắp chốt, `MM/YYYY`. */
    month: string;
    closesAt: IsoDateTime;
    absentShifts: number;
    missingLogwork: number;
  };
}

/**
 * Khối "Operational health" của Overview (Admin, CEO, owner), cùng hàm với hai mục "Failed Notifications" và
 * "Data Errors" của báo cáo ngày Admin hôm nay.
 */
export interface OverviewHealthDto {
  /**
   * Thông báo hôm nay gửi `FAILED`, hoặc còn `QUEUED` từ 15 phút. `type`: tên loại thông báo đã dịch như báo cáo;
   * `error`: `null` khi flow chưa ghi lỗi (chưa gửi được sau 15 phút).
   */
  notificationFailures: { recipient: string; type: string; error: string | null }[];
  /** Lỗi dữ liệu, mỗi lỗi một câu như mục "Data Errors" của báo cáo. */
  dataErrors: string[];
}

/**
 * Khối "5-day trend" của Overview: On-time và Attendance hôm nay kèm sparkline 5 ngày làm việc kết thúc hôm nay, đúng
 * figure của báo cáo ngày (Admin, Head) cùng lúc. Head chỉ có On-time của Unit mình (báo cáo Head không có Attendance).
 * `openShifts`: Ca đang mở hôm nay, Attendance bỏ khỏi mẫu số; 0 khi ngày đã đóng.
 */
export interface OverviewTrendDto {
  onTime: ReportFigureDto;
  attendance?: { figure: ReportFigureDto; openShifts: number };
}

/**
 * Khối "Unit comparison" của Overview: Attendance Rate và On-time Rate từng Unit từ Thứ 2 tới hôm nay, theo thứ tự xếp
 * hạng Unit của báo cáo tuần.
 */
export interface OverviewUnitComparisonDto {
  units: { unit: string; attendance: OverviewUnitRateDto; onTime: OverviewUnitRateDto }[];
}

/**
 * Một tỷ lệ của Unit: `value` từ 0 tới 1, `null` khi Unit không có ca nào để tính; `display` là chữ đã định dạng như số
 * của báo cáo (`92.0%`, `—` khi `null`, không hiện 0%).
 */
export interface OverviewUnitRateDto {
  value: number | null;
  display: string;
}

/**
 * Trang Overview (`GET /api/overview`): hôm nay theo giờ VN, không chọn ngày. Mỗi khối là một trường; khối vai người
 * xem không được thấy thì không có trường đó. `unit`: `null` là toàn công ty (Admin, CEO, owner), tên Unit là Head xem
 * Unit mình. `generatedAt`: lúc server dựng dữ liệu ("Updated HH:MM").
 */
export interface OverviewDto {
  date: LocalDateStr;
  generatedAt: IsoDateTime;
  unit: string | null;
  rightNow: OverviewRightNowDto;
  awaitingDecision?: OverviewAwaitingDecisionDto;
  /** Không có với Head. */
  health?: OverviewHealthDto;
  trend: OverviewTrendDto;
  /** Chỉ Admin, CEO, owner; Head không có. */
  unitComparison?: OverviewUnitComparisonDto;
  /**
   * Người vi phạm lặp lại của tuần này (Thứ 2 tới hôm nay) trong phạm vi người xem, cùng quy tắc với báo cáo tuần: từ 2
   * vi phạm trở lên, nhiều vi phạm trước rồi theo tên. Mọi vai xem được Overview đều có khối này.
   */
  repeatViolators: OverviewRepeatViolatorDto[];
  /**
   * Chỉ Head, từ 15:00: thành viên phải logwork, có ca phải làm hôm nay mà chưa có dòng logwork nào, như mục "Without
   * Logwork" của báo cáo ngày Head. Không có trường này với vai khác, ngày không làm việc và trước 15:00.
   */
  noLogwork?: OverviewPersonDto[];
}

export interface OverviewRepeatViolatorDto extends OverviewPersonDto {
  /** Số vi phạm trong tuần tới hôm nay. */
  count: number;
}

/** Một mốc trên trang Công của tôi. Không có lý do chấm hộ, tên Admin hay Thiết bị bấm. */
export interface MyMonthPunchDto {
  time: IsoDateTime | null;
  proxyPunch: boolean;
  /** Ghi chú mốc (ADR 0009); `null` khi mốc không có ghi chú. */
  note: string | null;
}

/** Một ca trên trang Công của tôi. */
export interface MyMonthShiftDto {
  /** Mã của ca trong bảng công; `PENDING`: ca còn mở hoặc chờ quyết (bảng công ghi chữ `Pending`). */
  code: 'X' | 'P' | 'Ô' | 'KL' | 'L' | 'Ro' | 'PENDING';
  /** Phút muộn đo từ mốc In; 0 khi trong 15 phút đầu ca, và ở ca nghỉ phép. */
  lateMinutes: number;
  earlyMinutes: number;
  in: MyMonthPunchDto;
  out: MyMonthPunchDto;
}

/** Kết quả của một việc Admin xử lý. Chỉ có kết quả: không có tên Admin, giờ quyết hay lý do. */
export interface MyMonthDecisionDto {
  /**
   * `GRACE_*`: đơn ân hạn. `LEAVE_*`, `ABSENT_UNEXCUSED`: ca vắng quyết P, KL, Ro; `TIME_RULE_BREACH` đi kèm khi Admin đánh
   * dấu. `NO_LOGWORK`: ngày thiếu logwork bị từ chối.
   */
  result:
    | 'GRACE_WAITING'
    | 'GRACE_APPROVED'
    | 'GRACE_REJECTED'
    | 'LEAVE_P'
    | 'LEAVE_KL'
    | 'ABSENT_UNEXCUSED'
    | 'TIME_RULE_BREACH'
    | 'NO_LOGWORK';
  /** `null`: của cả ngày, như ca vắng quyết "Full day" và ngày thiếu logwork. */
  shift: ShiftName | null;
  /** Ghi chú từ chối của đúng lần từ chối đang có hiệu lực; `null` khi không có. */
  note: string | null;
}

/**
 * Một ngày trên trang Công của tôi. `shortfallMinutes` là Phút thiếu hụt của ngày: khác tổng phút muộn và về sớm khi có
 * Làm bù cho phút được Ân hạn, hoặc khi ca thành Ro.
 */
export interface MyMonthDayDto {
  date: LocalDateStr;
  shifts: Record<ShiftName, MyMonthShiftDto>;
  shortfallMinutes: number;
  /** Điều Admin đã quyết về ngày này; rỗng khi không có. */
  decisions: MyMonthDecisionDto[];
}

/** Số của tháng trên trang Công của tôi: đúng dòng của người xem trong bảng công nếu xuất lúc này. */
export interface MyMonthSummaryDto {
  /** Số công theo mã, mỗi ca 0.5. `X` là công đi làm, chưa trừ `monthlyDeduction`. */
  workdays: Record<'X' | 'P' | 'Ô' | 'KL' | 'L' | 'Ro', number>;
  /** Số ca `PENDING`: chưa vào mã nào ở `workdays`. */
  pendingShifts: number;
  /** Phút thiếu hụt lũy kế: tổng `shortfallMinutes` của các ngày. */
  monthlyShortfall: number;
  /** Công bị trừ, bội số của 0.25. */
  monthlyDeduction: number;
  /** Số phút còn lại tới bậc trừ công sau; `null` khi tháng đã chốt. */
  minutesToNextDeduction: number | null;
  /** Ân hạn của tuần chứa hôm nay: còn, đơn đang chờ Admin quyết, hay đã dùng; `null` khi không xem tháng này. */
  weeklyGrace: 'AVAILABLE' | 'WAITING' | 'USED' | null;
}

/** Một Điểm cần xử lý: mỗi ca tối đa một, mỗi ngày tối đa một ngày thiếu logwork. */
export type AttendanceIssueDto =
  /** Ca thiếu mốc; `slots` là các mốc còn thiếu của ca `shift`. */
  | { kind: 'missingEntry'; date: LocalDateStr; shift: ShiftName; slots: PunchSlotDto[] }
  /** Ca vắng Admin chưa quyết (kể cả Pending). `checkInClosesAt`: lúc khung In của ca đóng, `null` khi đã đóng. */
  | { kind: 'absentShift'; date: LocalDateStr; shift: ShiftName; checkInClosesAt: IsoDateTime | null }
  /** Ngày thiếu logwork Admin chưa quyết (kể cả Pending). */
  | { kind: 'missingLogwork'; date: LocalDateStr };

/** Các Điểm cần xử lý của một tháng chưa chốt, mới nhất trước; luôn có ít nhất một điểm. */
export interface AttendanceIssueGroupDto {
  /** `YYYY-MM`. */
  month: string;
  /** Giờ chốt công của tháng này. */
  closesAt: IsoDateTime;
  items: AttendanceIssueDto[];
}

/**
 * Trang Công của tôi (`GET /api/my-month/:month`, `month` dạng `YYYY-MM`): luôn là tháng của chính người xem. Mỗi khối của
 * trang là một trường.
 */
export interface MyMonthDto {
  /** `YYYY-MM`. */
  month: string;
  /** Tháng đầu tiên xem được, `YYYY-MM`: tháng muộn hơn giữa `GoLiveDate` và ngày bắt đầu làm việc. */
  firstMonth: string;
  /** Giờ chốt công của tháng: 10:30 ngày 1 tháng sau. */
  closesAt: IsoDateTime;
  /** Đã qua `closesAt`: bảng công của HR là bản cuối cùng. */
  closed: boolean;
  /** `null`: bảng công của tháng không có dòng của người xem (tháng trước ngày vào làm). */
  summary: MyMonthSummaryDto | null;
  /**
   * Điểm cần xử lý, tháng chốt sớm hơn trước; rỗng khi không có gì phải sửa. Trang tháng này kèm cả tháng trước khi tháng đó
   * chưa chốt. Không có trường này với tháng đã chốt.
   */
  issues?: AttendanceIssueGroupDto[];
  /** Các ngày bảng công có mã hoặc ca `Pending`, mới nhất trước. */
  days: MyMonthDayDto[];
}
