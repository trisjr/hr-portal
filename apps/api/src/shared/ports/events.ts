import type { LiveSignal } from '@hr-portal/contract';

/**
 * Hub realtime (ADR 0006): giữ các kết nối `/api/events` đang mở theo chủ đề và đẩy tín hiệu không kèm dữ liệu.
 * Cài bởi `realtime/hub.ts`.
 */

/** Tên sự kiện gửi xuống client. Client nhận thì gọi lại API như khi tải trang. */
export type Signal = LiveSignal;

/** Chủ đề do server gán theo người xem; client không tự chọn. Tín hiệu là phần trước dấu `:`. */
export type Topic = `today:${string}` | 'approvals' | 'attendance';

export const todayTopic = (personnelId: string): Topic => `today:${personnelId}`;

/** Đơn được tạo hoặc đổi trạng thái; chỉ Admin nghe. */
export const APPROVALS_TOPIC: Topic = 'approvals';

/**
 * Bản ghi chấm công của bất kỳ ai đổi; Admin, CEO và Head nghe để trang Attendance detail tải lại. Một chủ đề chung,
 * không chia theo Unit: tín hiệu không mang dữ liệu và API áp lại phạm vi xem, tải thừa thì chấp nhận.
 */
export const ATTENDANCE_TOPIC: Topic = 'attendance';

/**
 * Một kết nối SSE: `send` đẩy một tín hiệu, `close` đóng kết nối. Hub đóng khi người đó mở quá số kết nối (`evicted`)
 * hoặc khi service dừng (`shutdown`).
 */
export interface Connection {
  send(signal: Signal): void;
  close(reason: 'evicted' | 'shutdown'): void;
}

export interface EventHub {
  /** Đăng ký kết nối của `personnelId` nghe `topics`. Trả hàm gỡ đăng ký, gọi khi kết nối đóng. */
  connect(personnelId: string, topics: Topic[], connection: Connection): () => void;
  /** Đẩy tín hiệu của `topic` tới mọi kết nối đang nghe; không ai nghe thì không làm gì. */
  publish(topic: Topic): void;
  /** Đóng mọi kết nối, gọi lúc tắt service để `server.close()` không phải chờ các stream không bao giờ tự kết thúc. */
  closeAll(): void;
  /** Đẩy `signal` tới mọi kết nối đang mở, mỗi kết nối một lần (như Ngày lễ đổi: ai cũng bị ảnh hưởng). */
  broadcast(signal: Signal): void;
}

/** Phần của hub mà các decorator phát tín hiệu cần. */
export type EventPublisher = Pick<EventHub, 'publish' | 'broadcast'>;
