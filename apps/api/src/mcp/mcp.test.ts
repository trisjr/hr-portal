import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { makeTestDeps, vn } from '../bot/testing/fixtures.js';
import { createEventHub } from '../realtime/hub.js';
import { createReportBuilder, createReportDatasetLoader } from '../reports/index.js';
import { createServer } from '../server.js';
import { InMemoryEmployeeWriter } from '../shared/fakes/in-memory-employee-writer.js';
import { InMemoryExportStore } from '../shared/fakes/in-memory-export-store.js';
import type { SiteDeps } from '../site/deps.js';
import { stubLogin, TEST_ORIGIN } from '../site/testing.js';

const NOW = vn('2026-12-07', '09:00');

let dist: string;
const clients: Client[] = [];

beforeAll(async () => {
  dist = await mkdtemp(path.join(tmpdir(), 'hr-mcp-'));
  await mkdir(dist, { recursive: true });
  await writeFile(path.join(dist, 'index.html'), '<!doctype html><div id="root">spa-shell</div>');
});

afterAll(async () => {
  await rm(dist, { recursive: true, force: true });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

function setup() {
  const t = makeTestDeps(NOW);
  const { deps, repos } = t;
  const siteDeps: SiteDeps = {
    ...deps,
    reports: createReportBuilder({ rules: deps.rules, shifts: deps.config.shifts }),
    loader: createReportDatasetLoader(repos),
    exportReader: new InMemoryExportStore(),
    hrWriter: new InMemoryEmployeeWriter(repos.employees),
    units: repos.units,
    holidayWriter: repos.holidays,
    refreshCache: () => Promise.resolve(),
    clickUp: null,
    clickUpArchives: repos.clickUpArchives,
    events: createEventHub(),
  };
  const app = createServer(siteDeps, stubLogin, { distDir: dist });
  /** Client MCP SDK nói chuyện với server ngay trong tiến trình, không mở cổng. */
  const connect = async (version: 'legacy' | '2026-07-28' = 'legacy') => {
    const client = new Client(
      { name: 'test', version: '0.0.0' },
      version === 'legacy' ? {} : { versionNegotiation: { mode: { pin: version } } },
    );
    const transport = new StreamableHTTPClientTransport(new URL('/mcp', TEST_ORIGIN), {
      fetch: (url, init) => Promise.resolve(app.fetch(new Request(url, init))),
    });
    clients.push(client);
    await client.connect(transport);
    return { client, protocolVersion: () => transport.protocolVersion };
  };
  return { t, deps: siteDeps, app, connect };
}

test('spike: client SDK gọi get_logwork_context qua /mcp của server đã ghép, cả hai bản giao thức', async () => {
  const { connect } = setup();
  for (const version of ['legacy', '2026-07-28'] as const) {
    const { client, protocolVersion } = await connect(version);
    expect(protocolVersion()).toBe(version === 'legacy' ? '2025-11-25' : '2026-07-28');
    const tools = await client.listTools();
    expect(tools.tools.map((x) => x.name), version).toContain('get_logwork_context');
    const result = await client.callTool({ name: 'get_logwork_context', arguments: {} });
    expect(result.isError, version).toBeFalsy();
    expect(result.structuredContent, version).toMatchObject({ today: '2026-12-07' });
  }
});
