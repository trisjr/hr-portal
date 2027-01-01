// Server dữ liệu giả để dev FE khi chưa có `.env` thật. Chạy: `pnpm dev` (gốc repo) hoặc `pnpm --filter @hr-portal/api dev:fake`.
// Chỉ chạy khi `APP_ENV=development`. Chỉ nghe 127.0.0.1. Xem README.md ở gốc repo.
import { serve } from '@hono/node-server';
import { createDevFakeApp, DEFAULT_PORT } from './dev-fake-app.js';

const port = Number(process.env.PORT || DEFAULT_PORT);

let dev: ReturnType<typeof createDevFakeApp>;
try {
  dev = createDevFakeApp(process.env);
  await dev.ready;
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

serve({ fetch: dev.app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`dev-fake (dữ liệu giả) nghe ở http://127.0.0.1:${port}, SITE_BASE_URL=${dev.baseUrl}`);
  console.log(`Đăng nhập giả: ${dev.baseUrl}/dev-login?as=member|head|admin|ceo|owner|unknown`);
});
