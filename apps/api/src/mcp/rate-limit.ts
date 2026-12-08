import type { Clock } from '../shared/ports/clock.js';

/** Loại tool: mỗi loại có hạn mức riêng cho từng token (ADR 0010). */
export type ToolKind = 'read' | 'write';

/** Số lượt gọi tool tối đa mỗi phút cho một token. */
export const TOOL_CALLS_PER_MINUTE: Record<ToolKind, number> = { read: 120, write: 30 };

const WINDOW_MS = 60_000;

/**
 * Đếm lượt gọi tool theo token trong bộ nhớ (service chỉ có một instance). Cửa sổ cố định 60 giây, mở từ lượt đầu tiên.
 * Mỗi `createMcpApp` có một bộ đếm riêng, nên test không dùng chung đếm.
 */
export function createToolRateLimiter(clock: Clock) {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    /** Ghi một lượt `kind` của `tokenId`; `false` khi đã quá hạn mức trong phút này. */
    take(tokenId: string, kind: ToolKind): boolean {
      const now = clock.now().getTime();
      const key = `${kind}:${tokenId}`;
      const current = windows.get(key);
      if (current === undefined || now - current.start >= WINDOW_MS) {
        windows.set(key, { start: now, count: 1 });
        return true;
      }
      current.count++;
      return current.count <= TOOL_CALLS_PER_MINUTE[kind];
    },
  };
}

export type ToolRateLimiter = ReturnType<typeof createToolRateLimiter>;
