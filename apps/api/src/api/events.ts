import type { ApiError } from '@hr-portal/contract';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { employeeByUpn } from '../bot/identity.js';
import type { Employee } from '../shared/model/employee.js';
import { APPROVALS_TOPIC, ATTENDANCE_TOPIC, todayTopic, type Topic } from '../shared/ports/events.js';
import type { SiteDeps } from '../site/deps.js';
import { readSession } from '../site/session.js';
import type { ApiEnv } from './app.js';
import { UNKNOWN_VIEWER } from './messages.js';

/** Mỗi lần heartbeat kiểm lại phiên, nhân viên còn Active và chủ đề theo vai trò, rồi gửi một dòng chú thích giữ kết nối qua proxy. */
export const HEARTBEAT_MS = 25_000;

/** Trình duyệt chờ chừng này rồi tự nối lại sau khi mất kết nối; đặt lại ở đầu mỗi kết nối. */
const RETRY_MS = 3000;
/** Kết nối bị đóng vì người đó mở quá nhiều: bảo trình duyệt chờ lâu rồi mới nối lại, tránh các tab cũ đá nhau liên tục. */
const EVICTED_RETRY_MS = 5 * 60_000;

/**
 * Chủ đề của người xem: server gán, client không chọn (ADR 0006). Chỉ Admin nghe `approvals`; Admin, CEO và Head nghe
 * `attendance` (những vai xem được Attendance detail của người khác).
 */
function topicsFor(employee: Employee): Topic[] {
  const own = todayTopic(employee.personnelId);
  if (employee.role === 'Admin') return [own, APPROVALS_TOPIC, ATTENDANCE_TOPIC];
  if (employee.role === 'CEO' || employee.role === 'Head') return [own, ATTENDANCE_TOPIC];
  return [own];
}

/**
 * `GET /api/events`: stream SSE của người xem, chỉ gửi tên tín hiệu. Đóng khi client ngắt, khi phiên hết hạn hoặc
 * nhân viên không còn Active hoặc đổi chủ đề vì đổi vai trò (kiểm ở mỗi heartbeat), hoặc khi người đó mở quá số kết nối
 * cho phép.
 */
export function openEvents(c: Context<ApiEnv>, deps: SiteDeps): Response | Promise<Response> {
  const { employee } = c.get('viewer');
  if (employee === null) return c.json({ error: UNKNOWN_VIEWER } satisfies ApiError, 403);
  return streamSSE(c, async (stream) => {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    stream.onAbort(finish);
    const topics = topicsFor(employee);
    const disconnect = deps.events.connect(employee.personnelId, topics, {
      send: (signal) => void stream.writeSSE({ event: signal, data: '' }),
      close: (reason) => {
        if (reason === 'evicted') void stream.write(`retry: ${EVICTED_RETRY_MS}\n\n`);
        finish();
      },
    });
    const heartbeat = setInterval(() => {
      void (async () => {
        try {
          const upn = await readSession(c, deps.config.site, deps.clock);
          const current = upn === null ? null : await employeeByUpn(deps, upn);
          // Vai trò đổi thì chủ đề đổi: đóng để client nối lại và nhận đúng chủ đề mới.
          if (current === null || topicsFor(current).join() !== topics.join()) finish();
          else await stream.write(': ping\n\n');
        } catch (e) {
          deps.logger.error('Heartbeat của stream /api/events lỗi, đóng stream', { error: String(e) });
          finish();
        }
      })();
    }, HEARTBEAT_MS);
    // Chunk đầu tiên: kết nối đã vào hub. `retry` gỡ thời gian chờ dài còn lại nếu lần trước bị đóng vì quá số kết nối.
    await stream.write(`retry: ${RETRY_MS}\n: connected\n\n`);
    await done;
    clearInterval(heartbeat);
    disconnect();
  });
}
