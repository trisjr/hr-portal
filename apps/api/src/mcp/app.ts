import { createMcpHandler, McpServer, type AuthInfo } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { canManageEmployees } from '../api/employees.js';
import { hasAdminRights } from '../shared/model/employee.js';
import { canUsePersonalAccessTokens, hashPersonalAccessToken } from '../shared/model/personal-access-token.js';
import type { PersonalAccessTokenStore } from '../shared/ports/personal-access-tokens.js';
import type { SiteDeps } from '../site/deps.js';
import { isOwnerEmail } from '../site/viewer.js';
import { registerHolidayTools } from './holiday-tools.js';
import { registerProjectTools } from './project-tools.js';
import { createToolRateLimiter } from './rate-limit.js';
import { registerLogworkTools, registerMessageTool, type McpCaller } from './tools.js';

export interface McpApp {
  app: Hono;
  close(): Promise<void>;
}

const NOT_FOUND = 'Not found.';
const BAD_ORIGIN = 'Invalid request.';
const UNAUTHORIZED = 'A valid personal token is required.';

/**
 * Người gọi theo header `Authorization: Bearer <token cá nhân>`: token còn hạn, chưa thu hồi, chủ token `Active`.
 * Thành công thì ghi lần dùng gần nhất. Không ghi log token hay hash của nó.
 */
async function authenticate(deps: SiteDeps, store: PersonalAccessTokenStore, header: string | undefined): Promise<McpCaller | null> {
  const secret = /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
  if (secret === undefined) return null;
  const now = deps.clock.now();
  const token = await store.findUsable(hashPersonalAccessToken(secret), now);
  if (token === null) return null;
  // Repo gốc, không qua cache: `import:hr` cho nghỉ thì request kế tiếp bị chặn ngay.
  const actor = (await deps.employeeRepo.list()).find((e) => e.personnelId === token.personnelId) ?? null;
  if (!canUsePersonalAccessTokens(actor)) return null;
  await store.touch(token.id, now);
  const viewer = { upn: actor.email, employee: actor, isOwner: isOwnerEmail(deps, actor.email) };
  return {
    tokenId: token.id,
    actor,
    canSendMessages: token.canSendMessages,
    canManageHolidays: token.canManageHolidays && canManageEmployees(viewer),
    canManageProjects: token.canManageProjects && hasAdminRights(actor.role),
  };
}

/**
 * Endpoint MCP `/mcp` (ADR 0010): Streamable HTTP stateless, mỗi request một `McpServer` mới, nhận cả client 2025-11-25
 * lẫn 2026-07-28. Nằm ngoài `/api/*` nên không qua kiểm Origin và phiên của `/api`: `Origin` có mặt mà sai thì 403,
 * không có thì cho qua (đặc tả transport MCP). `MCP_ENABLED` tắt thì 404, vẫn mount để không rơi sang fallback SPA.
 * `close` đóng các lượt 2026 đang mở (như stream listen) để service dừng không phải chờ.
 */
export function createMcpApp(deps: SiteDeps): McpApp {
  const origin = new URL(deps.config.site.baseUrl).origin;
  const limiter = createToolRateLimiter(deps.clock);
  const handler = createMcpHandler(({ authInfo }) => {
    const server = new McpServer({ name: 'hr-portal-logwork', version: '1.0.0' });
    const caller = authInfo!.extra!.caller as McpCaller;
    registerLogworkTools(server, deps, caller, limiter);
    if (caller.canSendMessages && deps.agentMessages) registerMessageTool(server, deps, deps.agentMessages, caller, limiter);
    if (caller.canManageHolidays) registerHolidayTools(server, deps, caller, limiter);
    if (caller.canManageProjects) registerProjectTools(server, deps, caller, limiter);
    return server;
  });
  const app = new Hono();

  app.all('/mcp', async (c) => {
    const store = deps.personalAccessTokens;
    if (!store) return c.json({ error: NOT_FOUND }, 404);
    const requestOrigin = c.req.header('Origin');
    if (requestOrigin !== undefined && requestOrigin !== origin) return c.json({ error: BAD_ORIGIN }, 403);
    const caller = await authenticate(deps, store, c.req.header('Authorization'));
    if (caller === null) return c.json({ error: UNAUTHORIZED }, 401, { 'WWW-Authenticate': 'Bearer' });
    // `token` của AuthInfo là id token, không phải token: tool không bao giờ thấy token thật.
    const authInfo: AuthInfo = { token: caller.tokenId, clientId: caller.tokenId, scopes: [], extra: { caller } };
    // Không middleware nào đọc body trước: handler SDK tự đọc `c.req.raw`, nên không cần `parsedBody`.
    const res = await handler.fetch(c.req.raw, { authInfo });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  });

  return { app, close: () => handler.close() };
}
