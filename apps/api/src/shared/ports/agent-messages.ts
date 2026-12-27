import type { NotificationStatus, NotificationTarget } from '../model/notification.js';

/** Nguyên văn agent gửi, đã cắt khoảng trắng; `person` viết thường. Lượt gọi lại được so theo đúng các trường này. */
export interface AgentMessageInput {
  /** Email hoặc Tên ngắn agent gửi, không phải người đã tìm ra. */
  person: string;
  title: string;
  content: string;
  link: string | null;
}

/** Một Tin agent đã nhận (ADR 0018). */
export interface AgentMessage {
  key: string;
  status: NotificationStatus;
  input: AgentMessageInput;
}

export interface NewAgentMessage {
  /** PersonnelID người gửi (chủ token). */
  senderId: string;
  tokenId: string;
  requestId: string;
  input: AgentMessageInput;
  /** Email người nhận. */
  recipient: string;
  target: NotificationTarget;
  card: unknown;
}

/** Tin agent nằm chung hàng đợi `notifications`, dispatcher gửi như thông báo khác. */
export interface AgentMessageStore {
  /** Tin `senderId` đã gửi bằng `requestId`; chưa có thì `null`. */
  find(senderId: string, requestId: string): Promise<AgentMessage | null>;
  /** Xếp hàng tin mới. Người đó đã dùng `requestId` này thì không ghi gì và trả tin đã có (`added: false`). */
  add(m: NewAgentMessage): Promise<{ added: boolean; message: AgentMessage }>;
}
