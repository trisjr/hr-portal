import type { ActionRequestDto, ActionResultDto, ViewDto } from '@hr-portal/contract';
import { useRef, useState } from 'react';

import { api } from '@/api';

/** Kết quả của một thao tác: `view` hoặc `message` server trả, hoặc `error` khi gửi lỗi (server có thể đã ghi một phần). */
export type ActionOutcome = { kind: 'view'; view: ViewDto } | { kind: 'message'; text: string } | { kind: 'error'; text: string };

/**
 * Gửi thao tác tới `POST /api/actions`, một thao tác một lúc. `busy` là khóa của thao tác đang gửi. `run` trả `null` khi
 * đang bận (bỏ qua, kể cả hai lần bấm liền nhau trước khi nút kịp khóa), không thì trả promise kết quả, không bao giờ reject.
 * Hook không bắn toast, không hiện lỗi, không tải lại: nơi gọi tự phản hồi.
 */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const sending = useRef(false);

  const run = (key: string, payload: ActionRequestDto): Promise<ActionOutcome> | null => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(key);
    return api
      .post<ActionResultDto>('/api/actions', payload)
      .then(
        (result): ActionOutcome => result,
        (e: unknown): ActionOutcome => ({ kind: 'error', text: e instanceof Error ? e.message : String(e) }),
      )
      .finally(() => {
        sending.current = false;
        setBusy(null);
      });
  };

  return { busy, run };
}
