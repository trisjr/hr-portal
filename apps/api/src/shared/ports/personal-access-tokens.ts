import type { PersonalAccessToken } from '../model/personal-access-token.js';

/** Kho token cá nhân (ADR 0010). Chỉ lưu SHA-256 của token, như token đăng nhập. Chỉ bản Postgres cài. */
export interface PersonalAccessTokenStore {
  create(t: {
    personnelId: string;
    name: string;
    tokenHash: string;
    createdAt: Date;
    expiresAt: Date;
    canSendMessages: boolean;
    canManageHolidays: boolean;
    canManageProjects: boolean;
  }): Promise<PersonalAccessToken>;
  /** Token chưa thu hồi của `personnelId` (kể cả đã hết hạn), mới tạo trước. */
  listOwn(personnelId: string): Promise<PersonalAccessToken[]>;
  /** Token có hash khớp, chưa thu hồi và `expiresAt > now`; ngược lại `null`. */
  findUsable(tokenHash: string, now: Date): Promise<PersonalAccessToken | null>;
  /** Ghi lần dùng gần nhất. */
  touch(id: string, at: Date): Promise<void>;
  /** Thu hồi token `id` của `personnelId`. `false` khi không có token chưa thu hồi nào như vậy. */
  revoke(personnelId: string, id: string, at: Date): Promise<boolean>;
}
