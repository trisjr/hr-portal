import { createHash } from 'node:crypto';
import { mayLogwork, type Employee } from './employee.js';

/** Token cá nhân (`PersonalAccessToken`, ADR 0010): agent AI của chủ token đọc và ghi logwork của chính chủ qua `/mcp`. */
export interface PersonalAccessToken {
  id: string;
  /** Chủ token. */
  personnelId: string;
  name: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  /** Gửi được Tin agent (ADR 0018). Chủ chọn lúc tạo, không đổi được sau đó. */
  canSendMessages: boolean;
  /** Quản lý được Ngày lễ và Ngày làm thay khi chủ còn quyền đó (ADR 0020). Chủ chọn lúc tạo, không đổi được sau đó. */
  canManageHolidays: boolean;
  /** Quản lý được Dự án logwork khi chủ còn là Admin hoặc CEO (ADR 0021). Chủ chọn lúc tạo, không đổi được sau đó. */
  canManageProjects: boolean;
}

/** SHA-256 của token: kho chỉ lưu giá trị này, như token đăng nhập. */
export const hashPersonalAccessToken = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Người được có token cá nhân và được `/mcp` nhận là người gọi: người được nhập logwork, tức mọi người `Active` (ADR 0013). */
export const canUsePersonalAccessTokens = (e: Employee | null): e is Employee => e !== null && mayLogwork(e);
