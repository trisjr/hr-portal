import type { NotificationStatus, NotificationTarget } from '../model/notification.js';

/**
 * Nguyên văn agent gửi, đã cắt khoảng trắng; `project`, `person` viết thường, đúng một trong hai khác `null`. Lượt gọi
 * lại được so theo đúng các trường này.
 */
export interface AgentMessageInput {
  /** Mã dự án agent gửi, không phải ID Nhóm dự án đã tìm ra. */
  project: string | null;
  /** Email hoặc Tên ngắn agent gửi, không phải người đã tìm ra. */
  person: string | null;
  title: string;
  content: string;
  link: string | null;
}

/** Một Tin agent đã nhận (ADR 0018). */
export interface AgentMessage {
  status: NotificationStatus;
  input: AgentMessageInput;
}

export interface NewAgentMessage {
  /** PersonnelID người gửi (chủ token). */
  senderId: string;
  tokenId: string;
  requestId: string;
  input: AgentMessageInput;
  /** Email người nhận, hoặc ID Nhóm dự án khi `target = 'group'`. */
  recipient: string;
  target: NotificationTarget;
  card: unknown;
}

/**
 * Hạn mức Tin agent trong `windowMs` gần nhất, đếm theo người (mọi token) và cả công ty (ADR 0018). Teams nhận khoảng 25
 * tin mỗi 5 phút trên một connection, dùng chung với nhắc chấm công và link đăng nhập.
 */
export const AGENT_MESSAGE_LIMITS = { perPerson: 5, company: 10, windowMs: 5 * 60_000 } as const;

export type AddAgentMessageResult =
  /** Khóa thông báo của tin mới. */
  | { added: string }
  /** Người đó đã dùng `requestId` này: tin đã có, không ghi gì. */
  | { existing: AgentMessage }
  /** Hết hạn mức của người gửi hoặc của cả công ty; không ghi gì. */
  | { limited: 'person' | 'company' };

/** Tin agent nằm chung hàng đợi `notifications`, dispatcher gửi như thông báo khác. */
export interface AgentMessageStore {
  /** Tin `senderId` đã gửi bằng `requestId`; chưa có thì `null`. */
  find(senderId: string, requestId: string): Promise<AgentMessage | null>;
  /**
   * Xếp hàng tin mới khi còn hạn mức (`AGENT_MESSAGE_LIMITS`). Nhận ra lượt gọi lại, kiểm hạn mức và ghi là một bước:
   * các lượt cùng lúc không gửi trùng và không vượt hạn mức.
   */
  add(m: NewAgentMessage): Promise<AddAgentMessageResult>;
}
