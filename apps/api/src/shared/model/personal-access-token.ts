import { createHash } from 'node:crypto';
import { logworkApplies, type Employee } from './employee.js';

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
}

/** SHA-256 của token: kho chỉ lưu giá trị này, như token đăng nhập. */
export const hashPersonalAccessToken = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Người được có token cá nhân và được `/mcp` nhận là người gọi: `Active` và phải logwork (ADR 0010). */
export const canUsePersonalAccessTokens = (e: Employee | null): e is Employee => e !== null && e.active && logworkApplies(e);

/** Hạn chọn được khi tạo token, theo ngày. */
export const PERSONAL_TOKEN_LIFETIMES = [30, 60, 90] as const;
