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

/** Hạn chọn được khi tạo token, theo ngày. */
export const PERSONAL_TOKEN_LIFETIMES = [30, 60, 90] as const;
