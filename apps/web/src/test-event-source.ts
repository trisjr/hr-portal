/**
 * `EventSource` giả cho test (jsdom không có). `test-setup` cài vào global cho mọi test; test điều khiển kết nối
 * đang mở qua `liveEvents()` của `test-utils`.
 */
export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  /** Mọi bản đã tạo, cũ trước; `test-setup` xóa sau mỗi test. */
  static readonly instances: FakeEventSource[] = [];

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readyState = FakeEventSource.CONNECTING;
  readonly withCredentials = false;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  /** Server nhận kết nối (lần đầu hoặc sau khi nối lại). */
  open(): void {
    this.readyState = FakeEventSource.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  /** Server đẩy tín hiệu `signal` (không dữ liệu). */
  emit(signal: string): void {
    this.dispatchEvent(new MessageEvent(signal, { data: '' }));
  }

  /** Mất kết nối; trình duyệt tự nối lại, gọi `open()` để giả lần nối lại thành công. */
  drop(): void {
    this.readyState = FakeEventSource.CONNECTING;
    this.dispatchEvent(new Event('error'));
  }

  /** Server từ chối (401, 5xx...): trình duyệt không tự nối lại nữa. */
  fail(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.dispatchEvent(new Event('error'));
  }
}
