import type { LocalDate } from '../time.js';

/**
 * Một dòng logwork nhân viên nhập trên site khi xong một việc (ADR 0003). Không có trạng thái. Các dòng trong ngày xếp
 * theo `addedAt`.
 */
export interface LogworkEntry {
  lineId: string;
  personnelId: string;
  workDate: LocalDate;
  /** Lúc bấm thêm dòng, bot ghi; không sửa được, sửa dòng không đổi. */
  addedAt: Date;
  /**
   * Tên dự án lúc ghi dòng (`LogworkProject.name`). Lưu chữ, không lưu id: đổi tên hay ngừng dùng dự án
   * không đổi các dòng đã có.
   */
  project: string;
  content: string;
  /** URL `http(s)` (PR, doc, ticket), theo thứ tự nhập; có thể rỗng. Bot không mở link. */
  links: string[];
  /**
   * Chi tiết dòng logwork: mô tả dài, chữ thuần, giữ xuống dòng; `null` khi không có. Chỉ nằm trên HR Portal: không chép
   * sang Bản lưu ClickUp, không vào báo cáo, không ảnh hưởng Ngày thiếu logwork.
   */
  detail: string | null;
}

/**
 * Nơi một dòng được thêm (ADR 0010): trên site, hoặc qua MCP bằng token cá nhân `tokenId` với `requestId` của agent.
 * Chỉ lưu để lần vết; không hiện trên trang, báo cáo hay Nhóm Admin.
 */
export interface LogworkEntryOrigin {
  source: 'site' | 'mcp';
  tokenId: string | null;
  requestId: string | null;
}

export const SITE_ORIGIN: LogworkEntryOrigin = { source: 'site', tokenId: null, requestId: null };

/** Các trường người nhập sửa được. `detail` không có (`undefined`) thì giữ Chi tiết đang lưu (tab web cũ chưa biết Chi tiết). */
export type LogworkEntryFields = Pick<LogworkEntry, 'project' | 'content' | 'links'> & { detail?: string | null };

/** Khóa một dòng: chỉ khớp dòng của đúng người, đúng ngày. */
export type LogworkEntryKey = Pick<LogworkEntry, 'lineId' | 'personnelId' | 'workDate'>;

/**
 * Bản nháp logwork (ADR 0011): dòng agent AI ghi bằng token cá nhân `tokenId` lúc chủ không đang trong ca, chờ chủ xác
 * nhận trên site. Chưa phải logwork: không có trong `LogworkEntryRepo`. Chỉ chủ thấy. `draftId` không bao giờ trùng
 * `lineId` của dòng logwork.
 */
export interface LogworkDraft {
  draftId: string;
  personnelId: string;
  /** Lúc agent tạo bản nháp. Bản nháp không mang ngày: xác nhận thì dòng logwork thuộc ngày xác nhận. Không phải giờ của dòng logwork: dòng có giờ lúc xác nhận. */
  createdAt: Date;
  project: string;
  content: string;
  links: string[];
  /** Chi tiết dòng logwork của bản nháp, như `LogworkEntry.detail`; xác nhận thì đi theo sang dòng logwork. */
  detail: string | null;
  tokenId: string;
  /** Không trùng trong bản nháp và dòng logwork của một người. */
  requestId: string;
}

/** Các trường sửa được của bản nháp. */
export type LogworkDraftFields = Pick<LogworkDraft, 'project' | 'content' | 'links' | 'detail'>;

/** Khóa một bản nháp: chỉ khớp bản nháp của đúng người. */
export type LogworkDraftKey = Pick<LogworkDraft, 'draftId' | 'personnelId'>;

/** Tiền tố của mọi `draftId`: `lineId` của dòng logwork là số, nên không bao giờ mang tiền tố này. */
export const DRAFT_ID_PREFIX = 'draft-';

/** Dự án logwork, Admin quản lý trên site (issue #67). Ngừng dùng thì `active = false`, không bao giờ xóa. */
export interface LogworkProject {
  id: string;
  name: string;
  active: boolean;
  /**
   * Mã ClickUp: chữ ngắn thay cho tên trong tên bản lưu ClickUp; `null` khi chưa có. Không trùng mã ClickUp của dự án khác, không
   * phân biệt hoa thường. Không đổi việc gom dòng vào bản lưu (vẫn theo tên).
   */
  code: string | null;
  /** Mô tả: chữ thuần giải thích dự án dùng cho việc gì; `null` khi chưa có. Không đưa vào bản lưu ClickUp. */
  description: string | null;
  /** ID group chat Teams của Nhóm dự án (ADR 0018); `null` khi chưa gắn. Nhiều dự án dùng chung một nhóm được. */
  chatId: string | null;
}

/** Tên các dự án đang dùng, giữ thứ tự: danh sách lượt ghi chấp nhận. */
export const activeProjectNames = (projects: LogworkProject[]): string[] =>
  projects.filter((p) => p.active).map((p) => p.name);

/** Một dự án trong ô chọn của form logwork: lượt ghi gửi `name`, form hiện `description` dưới ô chọn. Không có mã ClickUp. */
export interface LogworkProjectOption {
  name: string;
  description: string | null;
}

/** Các dự án đang dùng cho ô chọn của form logwork (và agent AI), giữ thứ tự. */
export const activeProjectOptions = (projects: LogworkProject[]): LogworkProjectOption[] =>
  projects.filter((p) => p.active).map(({ name, description }) => ({ name, description }));

/** Một dự án agent AI chọn được qua MCP: agent gửi `code`, server đổi sang `name` để ghi lên dòng. */
export interface AgentProjectOption {
  code: string;
  name: string;
  description: string | null;
  /** Dự án có Nhóm dự án (ADR 0018); agent không bao giờ thấy ID nhóm. */
  hasChat: boolean;
}

/** Các dự án đang dùng có mã, giữ thứ tự: dự án chưa có mã thì agent không thấy và không chọn được. */
export const agentProjectOptions = (projects: LogworkProject[]): AgentProjectOption[] =>
  projects.flatMap(({ active, code, name, description, chatId }) =>
    active && code !== null ? [{ code, name, description, hasChat: chatId !== null }] : [],
  );

/**
 * Tên dự án có mã `code` (không phân biệt hoa thường, kể cả dự án ngừng dùng để lượt ghi báo đúng lỗi "ngừng
 * dùng"); không dự án nào có mã đó thì `null`.
 */
export function projectNameByCode(projects: LogworkProject[], code: string): string | null {
  const key = code.trim().toLowerCase();
  return projects.find((p) => p.code?.toLowerCase() === key)?.name ?? null;
}

/**
 * Chữ thay cho dự án `project` (tên lưu trên dòng) trong bản lưu ClickUp: mã ClickUp của dự án cùng tên (không
 * phân biệt hoa thường, kể cả dự án ngừng dùng); không có thì chính `project`.
 */
export function clickUpLabelOf(projects: LogworkProject[], project: string): string {
  const key = project.toLowerCase();
  return projects.find((p) => p.name.toLowerCase() === key)?.code ?? project;
}

/** Link của dòng logwork chỉ nhận `http:` và `https:`. */
export function isLogworkLink(s: string): boolean {
  try {
    const { protocol } = new URL(s);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
