// Chỉ test dùng: service thật (`buildService`) trên Postgres trong bộ nhớ (PGlite), dispatcher thật, gửi tới một máy
// chủ HTTP giả đóng vai flow Power Automate.
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Database } from '../data/postgres/db.js';
import { createPgRepos } from '../data/postgres/index.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import { createMcpApp } from '../mcp/app.js';
import { createServer } from '../server.js';
import { buildService } from '../service.js';
import type { FakeClock } from '../shared/fakes/fake-clock.js';
import type { Employee } from '../shared/model/employee.js';
import { testConfig, TEST_ORIGIN } from '../shared/testing/config.js';
import { newEmployee } from '../shared/testing/fixtures.js';
import { parseLocalDate } from '../shared/time.js';
import { createFlowClient, createLogOnlyFlowClient } from './flow-client.js';

export const FLOW_SECRET = 'flow-secret-test';

export interface FlowCall {
  secret: string | undefined;
  body: {
    key: string;
    recipient: string;
    kind: string;
    target: string;
    card: { body: { text: string }[]; actions?: { title: string; url: string }[] };
  };
}

/**
 * Máy chủ HTTP giả đóng vai flow: sai secret thì 401, đúng thì ghi lại body và trả `reply` (mặc định 200, tin vào
 * group chat kèm `messageId` như flow thật).
 * Nơi gọi phải `close`.
 */
export async function startFlow() {
  const calls: FlowCall[] = [];
  const reply = { status: 200, body: '' };
  const server = createHttpServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      const secret = req.headers['x-hr-secret'] as string | undefined;
      if (secret !== FLOW_SECRET) {
        res.writeHead(401).end();
        return;
      }
      const body = JSON.parse(raw) as FlowCall['body'];
      calls.push({ secret, body });
      const messageId = body.target === 'group' ? JSON.stringify({ ok: true, messageId: `MSG-${body.key}` }) : '';
      res.writeHead(reply.status).end(reply.status === 200 ? messageId : reply.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/flow`;
  let closed = false;
  const close = () => {
    if (closed) return Promise.resolve();
    closed = true;
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { calls, reply, url, close };
}

export type Flow = Awaited<ReturnType<typeof startFlow>>;

/**
 * Service trên `db` (không truyền thì một DB mới, nạp sẵn `people`, ai có `unitName` thì thuộc Unit đó), gửi thông báo
 * tới `flowUrl` (`null`: chưa cấu hình flow, chỉ ghi log). `/mcp` bật. `stop` không đóng DB, để lần khởi động sau dùng
 * lại đúng DB đó.
 */
export async function startService(o: {
  dir: string;
  flowUrl: string | null;
  clock: FakeClock;
  people?: (Partial<Employee> & { unitName?: string })[];
  adminChatId?: string | null;
  db?: Database;
}) {
  const { dir, clock } = o;
  const db = o.db ?? (await openTestDatabase());
  const pg = await createPgRepos({ db, exportsDir: join(dir, 'exports'), baseUrl: TEST_ORIGIN, clock, create: !o.db });
  // employees.unit_id có khóa ngoại tới units: tạo Unit trước rồi dùng id thật.
  for (const { unitName, ...p } of o.db ? [] : (o.people ?? [])) {
    const unit = unitName === undefined ? null : await pg.repos.units.add(unitName);
    await pg.writer.upsertEmployee(newEmployee({ ...p, unit: unit === null ? null : { id: unit.id, name: unit.name } }));
  }
  const logs: { message: string; meta: unknown }[] = [];
  const log = (message: string, meta?: object) => void logs.push({ message, meta });
  const config = testConfig({
    goLiveDate: parseLocalDate('2026-12-08'),
    ownerEmail: 'owner@tenomad.test',
    notify: { flowUrls: [], flowSecret: FLOW_SECRET, adminChatId: o.adminChatId ?? null },
    mcp: { enabled: true },
  });
  const service = await buildService(config, {
    repos: pg.repos,
    outbox: pg.outbox,
    loginStore: pg.loginStore,
    personalAccessTokens: pg.personalAccessTokens,
    agentMessages: pg.agentMessages,
    exportReader: pg.exportReader,
    hrWriter: pg.writer,
    flows: [o.flowUrl === null ? createLogOnlyFlowClient(log) : createFlowClient({ url: o.flowUrl, secret: FLOW_SECRET, clock })],
    clock,
    logger: { info: log, error: log },
  });
  await service.cache.refresh();
  const mcp = createMcpApp(service.siteDeps);
  const app = createServer(service.siteDeps, service.login, { distDir: join(dir, 'khong-co-dist'), mcp });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    service.siteDeps.events.closeAll();
    await mcp.close();
    await service.jobs.stop();
    await service.dispatcher.stop();
  };
  return { pg, service, app, logs, stop };
}
