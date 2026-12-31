import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/api';

export type ApiState<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/**
 * Tải `GET path` khi vào trang. `retry` tải lại và hiện trạng thái đang tải; `refresh` tải lại ngầm:
 * dữ liệu cũ vẫn hiện, bản mới thay vào khi về, lỗi thì giữ bản cũ. `update` sửa ngay dữ liệu đang hiện
 * bằng thứ trang vừa biết, không gọi API; lượt `refresh` nào bắt đầu trước đó thì bỏ, vì có thể đọc từ lúc chưa có thứ này.
 * Đổi `path` thì đặt `key` cho component gọi hook để bắt đầu lại từ trạng thái đang tải.
 */
export function useApi<T>(path: string): {
  state: ApiState<T>;
  retry: () => void;
  refresh: () => void;
  update: (change: (data: T) => T) => void;
} {
  const [state, setState] = useState<ApiState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // Chỉ lượt tải mới nhất được ghi vào state (tránh bản cũ về trễ đè bản mới).
  const latest = useRef(0);
  const updates = useRef(0);

  useEffect(() => {
    const id = ++latest.current;
    api.get<T>(path).then(
      (data) => {
        if (id === latest.current) setState({ status: 'ready', data });
      },
      (e: unknown) => {
        if (id === latest.current) setState({ status: 'error', error: toError(e) });
      },
    );
  }, [path, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const refresh = useCallback(() => {
    const id = ++latest.current;
    const seen = updates.current;
    api.get<T>(path).then(
      (data) => {
        if (id === latest.current && seen === updates.current) setState({ status: 'ready', data });
      },
      () => undefined,
    );
  }, [path]);

  const update = useCallback((change: (data: T) => T) => {
    updates.current += 1;
    setState((s) => (s.status === 'ready' ? { status: 'ready', data: change(s.data) } : s));
  }, []);

  return { state, retry, refresh, update };
}
