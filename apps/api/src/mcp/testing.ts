// Chỉ test dùng: server đã ghép (`createServer`) với kho token cá nhân trên PGlite và client MCP SDK trong tiến trình.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { PersonalAccessTokenCreatedDto } from '@hr-portal/contract';
import { onTestFinished } from 'vitest';
import { makeTestDeps } from '../bot/testing/fixtures.js';
import { PgPersonalAccessTokenStore } from '../data/postgres/personal-access-token-store.js';
import { openTestDatabase } from '../data/testing/pglite.js';
import { createRepoCache } from '../jobs/cache.js';
import { createReferenceData } from '../jobs/reference-data.js';
import { createEventHub } from '../realtime/hub.js';
import { withSignals } from '../realtime/signalling-repos.js';
import { createReportBuilder, createReportDatasetLoader } from '../reports/index.js';
import { createServer } from '../server.js';
import { createMcpApp } from './app.js';
import { InMemoryEmployeeWriter } from '../shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../shared/fakes/in-memory-export-store.js';
import { recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { sessionCookie, stubLogin, TEST_ORIGIN } from '../site/testing.js';

/** Bản giao thức client dùng: `legacy` là 2025-11-25 (mặc định của client SDK), còn lại là bản 2026. */
export type McpVersion = 'legacy' | '2026-07-28';

/**
 * `cachedEmployees`: `deps.employees` đọc qua cache như `service.ts` (làm mới một lần lúc dựng), để thấy chỗ nào còn
 * đọc người từ cache thay vì repo gốc.
 */
export async function setupMcpServer(o: { now: Date; distDir?: string; enabled?: boolean; cachedEmployees?: boolean }) {
  const t = makeTestDeps(o.now);
  const { deps, repos } = t;
  const db = await openTestDatabase();
  // Đóng ngay khi hết test: mỗi clone PGlite là một Postgres WASM riêng, để tới hết file thì RAM của runner CI cứ tăng.
  onTestFinished(() => db.close());
  const tokens = new PgPersonalAccessTokenStore(db);
  const events = createEventHub();
  // Bọc các repo ghi như `service.ts`: ghi qua MCP phát tín hiệu realtime như ghi trên site.
  onTestFinished(() => events.closeAll());
  const cache = createRepoCache(repos, t.clock);
  if (o.cachedEmployees === true) await cache.refresh();
  // Bản ghi phát tín hiệu realtime; module dữ liệu nền cũng ghi qua đây khi tính lại công.
  const signalled = withSignals(
    {
      attendance: deps.attendance,
      requests: deps.requests,
      logworkEntries: deps.logworkEntries,
      logworkDrafts: repos.logworkDrafts,
    },
    events,
  );
  const siteDeps: SiteDeps = {
    ...deps,
    ...signalled,
    ...(o.cachedEmployees === true ? { employees: cache.employees } : {}),
    reports: createReportBuilder({ rules: deps.rules, shifts: deps.config.shifts }),
    loader: createReportDatasetLoader(repos),
    exportReader: new InMemoryExportStore(),
    units: repos.units,
    referenceData: createReferenceData({
      ...deps,
      ...signalled,
      hrWriter: new InMemoryEmployeeWriter(repos.employees),
      holidayWriter: repos.holidays,
      swapWorkdayWriter: repos.swapWorkdays,
      refreshCache: () => Promise.resolve(),
    }),
    employeeRepo: repos.employees,
    refreshCache: () => Promise.resolve(),
    clickUp: null,
    clickUpArchives: repos.clickUpArchives,
    events,
    personalAccessTokens: o.enabled === false ? null : tokens,
  };
  const mcp = createMcpApp(siteDeps);
  onTestFinished(() => mcp.close());
  const app = createServer(siteDeps, stubLogin, { distDir: o.distDir ?? '/khong-co-ban-build', mcp });

  /** Gọi `/api` như trang web: cookie phiên của `upn`, `Origin` đúng, body JSON. */
  const api = async (method: string, target: string, upn: string, body?: unknown) =>
    app.request(target, {
      method,
      headers: { Cookie: await sessionCookie(siteDeps, upn), Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** `upn` tự bấm mốc ngày 07/12 lúc giờ hiện tại của đồng hồ qua `/api/actions`; mốc không được ghi thì ném lỗi. */
  const punch = async (upn: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName) => {
    const me = (await siteDeps.employeeRepo.list()).find((e) => e.email === upn)!;
    const res = await api('POST', '/api/actions', upn, {
      verb: 'punch', personnelId: me.personnelId, workDate: '2026-12-07', card, shift, choice: 'confirm',
    });
    const record = await siteDeps.attendance.get(recordIdOf(parseLocalDate('2026-12-07'), me.personnelId));
    const slot = card === 'CHECK_IN' ? (shift === 'MORNING' ? 'inMorning' : 'inAfternoon') : shift === 'MORNING' ? 'outMorning' : 'outAfternoon';
    if (res.status !== 200 || !record?.[slot]) throw new Error(`Bấm ${slot} lỗi ${res.status}: ${await res.text()}`);
  };

  /** Tạo token qua API cho `upn` và trả token (chỉ lần tạo mới thấy). */
  const createToken = async (upn: string, body: { name?: string; days?: number } = {}) => {
    const res = await api('POST', '/api/personal-tokens', upn, { name: 'Claude Code laptop', days: 30, ...body });
    if (res.status !== 200) throw new Error(`Tạo token lỗi ${res.status}: ${await res.text()}`);
    return (await res.json()) as PersonalAccessTokenCreatedDto;
  };

  /** Client MCP SDK nói chuyện với `/mcp` ngay trong tiến trình (không mở cổng); tự đóng khi hết test. */
  const connect = async (secret: string, version: McpVersion = 'legacy') => {
    const client = new Client(
      { name: 'test', version: '0.0.0' },
      version === 'legacy' ? {} : { versionNegotiation: { mode: { pin: version } } },
    );
    const transport = new StreamableHTTPClientTransport(new URL('/mcp', TEST_ORIGIN), {
      fetch: (url, init) => Promise.resolve(app.fetch(new Request(url, init))),
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    });
    onTestFinished(() => client.close());
    await client.connect(transport);
    return { client, protocolVersion: () => transport.protocolVersion };
  };

  /** Một request JSON-RPC thô tới `/mcp` (bản 2025), để xem mã HTTP. */
  const rawMcp = (headers: Record<string, string>, method = 'tools/list') =>
    app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-11-25',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }),
    });

  return { t, deps: siteDeps, app, tokens, api, punch, createToken, connect, rawMcp };
}
