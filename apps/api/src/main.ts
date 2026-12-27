import { existsSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createClickUpClient } from './clickup/clickup-client.js';
import { connectPostgres } from './data/postgres/db.js';
import { createPgRepos, type PgRepos } from './data/postgres/index.js';
import { createFlowClient, createLogOnlyFlowClient, type FlowClient } from './notify/flow-client.js';
import { createMcpApp } from './mcp/app.js';
import { createServer, webDistDir } from './server.js';
import { buildService, consoleLogger } from './service.js';
import { clockFromConfig } from './shared/clock.js';
import { ConfigError, loadConfig, type Config } from './shared/config.js';

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(1);
    }
    throw e;
  }
}

const config = readConfig();
const clock = clockFromConfig(config);
const logger = consoleLogger;

const exportsDir = path.join(config.data.dir, 'exports');
const db = connectPostgres(config.data.databaseUrl);
let pg: PgRepos;
try {
  pg = await createPgRepos({
    db,
    exportsDir,
    baseUrl: config.site.baseUrl,
    clock,
  });
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  await db.close();
  process.exit(1);
}

const flows: FlowClient[] = config.notify.flowUrls.map((url) =>
  createFlowClient({ url, secret: config.notify.flowSecret ?? '', clock }),
);
if (flows.length === 0) {
  logger.info('dev: không gọi flow');
  flows.push(createLogOnlyFlowClient((message, meta) => logger.info(message, { ...meta })));
}

const service = await buildService(config, {
  repos: pg.repos,
  outbox: pg.outbox,
  loginStore: pg.loginStore,
  personalAccessTokens: pg.personalAccessTokens,
  agentMessages: pg.agentMessages,
  exportReader: pg.exportReader,
  hrWriter: pg.writer,
  flows,
  clickUp: config.clickUp.archiveToken === null ? null : createClickUpClient({ token: config.clickUp.archiveToken, clock }),
  clock,
  logger,
});

// Cache phải đầy trước slot đầu tiên (Q11) và trước khi site nhận request.
await service.cache.refresh();
const distDir = webDistDir(process.env);
// Thiếu bản build không chặn khởi động: bot và API vẫn chạy, chỉ các trang web trả 503.
if (!existsSync(path.join(distDir, 'index.html'))) {
  service.logger.error('Chưa có bản build của web, các trang sẽ trả 503', { distDir });
}
const mcp = createMcpApp(service.siteDeps);
const server = serve({
  fetch: createServer(service.siteDeps, service.login, { distDir, mcp }).fetch,
  port: config.port,
});
service.logger.info('Service đã khởi động', { appEnv: config.appEnv, now: clock.now().toISOString() });

service.dispatcher.start();
await service.jobs.bootstrap();
service.jobs.start();

const SERVER_CLOSE_TIMEOUT_MS = 10_000;
let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  service.logger.info('Đang dừng', { signal });
  // Stream `/api/events` không tự kết thúc: đóng trước, không thì `server.close()` luôn chờ hết 10 giây.
  // Trình duyệt tự nối lại khi service lên và tải lại trang để bắt tín hiệu lỡ mất.
  service.siteDeps.events.closeAll();
  // Stream listen của client MCP 2026 cũng giữ `server.close()` như vậy: đóng các lượt MCP đang mở trước.
  await mcp.close();
  // Ngừng nhận request trước (chờ tối đa 10 giây cho request đang chạy), rồi mới dừng job.
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, SERVER_CLOSE_TIMEOUT_MS);
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
  // Dừng job trước dispatcher: lượt job đang chạy có thể còn ghi thông báo và gọi `kick`.
  await service.jobs.stop();
  await service.dispatcher.stop();
  await db.close();
  process.exit(0);
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
