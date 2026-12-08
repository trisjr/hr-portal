import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { z } from 'zod';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

/** Một `McpServer` mới cho mỗi request (stateless): handler SDK gọi factory này mỗi lượt. */
function buildMcpServer(deps: SiteDeps): McpServer {
  const server = new McpServer({ name: 'hr-portal-logwork', version: '1.0.0' });
  server.registerTool(
    'get_logwork_context',
    {
      description: 'Today in Asia/Ho_Chi_Minh.',
      outputSchema: z.object({ today: z.string() }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    () => {
      const output = { today: localDateOf(deps.clock.now()) };
      return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
    },
  );
  return server;
}

/** Endpoint MCP `/mcp` (ADR 0010): Streamable HTTP stateless, nằm ngoài `/api/*`. */
export function createMcpApp(deps: SiteDeps): Hono {
  const app = new Hono();
  const handler = createMcpHandler(() => buildMcpServer(deps));
  // Không middleware nào đọc body trước: handler SDK tự đọc `c.req.raw`, nên không cần `parsedBody`.
  app.all('/mcp', (c) => handler.fetch(c.req.raw));
  return app;
}
