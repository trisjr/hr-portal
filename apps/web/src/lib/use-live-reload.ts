import { LIVE_SIGNALS, type LiveSignal } from '@hr-portal/contract';
import { useEffect } from 'react';

import { api } from '@/api';

/** Server từ chối kết nối mà phiên vẫn còn (lỗi server, đang deploy): chờ chừng này rồi nối lại. */
const RETRY_MS = 5000;

interface Subscriber {
  signals: readonly LiveSignal[];
  reload: () => void;
}

// Một kết nối SSE cho cả tab, dùng chung cho mọi trang đang nghe; đóng khi không còn ai nghe.
const subscribers = new Set<Subscriber>();
let source: EventSource | null = null;
/** Kết nối đã mở ít nhất một lần: mỗi lần mở sau đó là nối lại. */
let opened = false;
let retryTimer: number | null = null;

function connect() {
  const es = new EventSource('/api/events');
  source = es;
  es.addEventListener('open', () => {
    // Nối lại: tải lại mọi trang để bắt các tín hiệu lỡ mất lúc đứt.
    if (opened) for (const s of subscribers) s.reload();
    opened = true;
  });
  for (const signal of LIVE_SIGNALS) {
    es.addEventListener(signal, () => {
      for (const s of subscribers) if (s.signals.includes(signal)) s.reload();
    });
  }
  es.addEventListener('error', () => {
    // Đang CONNECTING là trình duyệt tự nối lại; CLOSED là server đã từ chối và trình duyệt bỏ cuộc.
    if (es.readyState !== EventSource.CLOSED || source !== es) return;
    source = null;
    // Hỏi lại phiên: hết phiên thì `api` chuyển sang trang đăng nhập (promise treo) và không nối lại nữa.
    api.get('/api/me').then(scheduleRetry, scheduleRetry);
  });
}

function scheduleRetry() {
  if (subscribers.size === 0 || source !== null || retryTimer !== null) return;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (subscribers.size > 0 && source === null) connect();
  }, RETRY_MS);
}

function subscribe(s: Subscriber): () => void {
  subscribers.add(s);
  if (source === null && retryTimer === null) connect();
  return () => {
    subscribers.delete(s);
    if (subscribers.size > 0) return;
    source?.close();
    source = null;
    opened = false;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    retryTimer = null;
  };
}

/**
 * Tải lại ngầm (`reload`, như `refresh` của `useApi`) khi server đẩy một trong `signals`, khi kết nối SSE nối lại,
 * khi tab hiện lại và khi trình duyệt có mạng lại. Điện thoại khóa màn hình là mất SSE, nên ba trường hợp sau là cần
 * để đúng, không chỉ cho đẹp. Không có chỉ báo trạng thái kết nối. `signals` rỗng (người xem không có SSE, như owner không
 * có hồ sơ) thì không mở kết nối, chỉ còn tải lại khi tab hiện lại và khi có mạng lại.
 */
export function useLiveReload(signals: readonly LiveSignal[], reload: () => void): void {
  const key = signals.join(',');
  useEffect(() => {
    const unsubscribe = key === '' ? null : subscribe({ signals: key.split(',') as LiveSignal[], reload });
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', reload);
    return () => {
      unsubscribe?.();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', reload);
    };
  }, [key, reload]);
}
