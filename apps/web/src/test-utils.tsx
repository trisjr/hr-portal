import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { routes } from './App';
import { SessionProvider } from './session';
import { FakeEventSource } from './test-event-source';

export { FakeEventSource };

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

const keyOf = (input: RequestInfo | URL, init?: RequestInit) =>
  `${init?.method ?? 'GET'} ${typeof input === 'string' ? input : input instanceof URL ? input.href : input.url}`;

/**
 * Giả `fetch` theo khóa `"METHOD /đường/dẫn"` (GET là mặc định). Mỗi handler tạo Response mới cho mỗi lần gọi.
 * Gọi tới đường dẫn chưa khai báo sẽ ném lỗi để test không âm thầm gọi nhầm.
 */
export function mockApi(handlers: Record<string, Handler>) {
  const mock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const key = keyOf(input, init);
    const handler = handlers[key];
    if (handler === undefined) return Promise.reject(new Error(`Chưa khai báo ${key}`));
    return Promise.resolve(handler(init));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Số lần `fetch` đã gọi tới khóa `"METHOD /đường/dẫn"`. */
export function callsTo(mock: ReturnType<typeof mockApi>, key: string) {
  return mock.mock.calls.filter(([url, init]) => keyOf(url, init) === key);
}

/** Body JSON của một lượt gọi. */
export function bodyOf(call: [input: RequestInfo | URL, init?: RequestInit | undefined]): unknown {
  return JSON.parse(call[1]?.body as string);
}

/** Nút trong vùng nội dung chính, không tính nút Đăng xuất của khung. */
export const mainButtons = () => within(screen.getByRole('main')).queryAllByRole('button');

/** Màn rộng từ 64rem; các truy vấn khác (điện thoại, theme tối) vẫn không khớp. Gỡ bằng `vi.unstubAllGlobals()`. */
export function onDesktop() {
  const original = window.matchMedia.bind(window);
  vi.stubGlobal('matchMedia', (query: string) => ({ ...original(query), matches: query === '(min-width: 64rem)' }));
}

/** Dựng toàn bộ route thật của app tại `path`, với `/api/me` trả `me`. */
export function renderRoute(path: string) {
  return render(
    <SessionProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </SessionProvider>,
  );
}

/** Kết nối `/api/events` đang mở của tab (bản mới nhất chưa đóng); ném lỗi khi trang không mở kết nối nào. */
export function liveEvents(): FakeEventSource {
  const open = FakeEventSource.instances.filter((s) => s.readyState !== FakeEventSource.CLOSED);
  const last = open.at(-1);
  if (last === undefined) throw new Error('Trang chưa mở kết nối /api/events');
  return last;
}
