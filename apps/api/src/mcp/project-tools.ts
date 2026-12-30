import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { projectList } from '../api/logwork-projects.js';
import type { SiteDeps } from '../site/deps.js';
import type { ToolRateLimiter } from './rate-limit.js';
import { failure, json, rateLimited, READ_ONLY, type McpCaller } from './tools.js';

/** Dự án logwork gửi agent: chỉ báo có Nhóm dự án hay chưa, không bao giờ có ID nhóm (ADR 0018, ADR 0021). */
const project = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  description: z.string().nullable(),
  active: z.boolean(),
  hasChat: z.boolean(),
});

/** Đăng ký tool quản lý Dự án logwork (ADR 0021); chỉ cho `caller.canManageProjects`. Tính vào hạn mức của token. */
export function registerProjectTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  server.registerTool(
    'list_logwork_projects',
    {
      title: 'List logwork projects',
      description:
        "All of the company's Logwork projects, in the order of the Logwork projects page, including the ones get_logwork_context leaves out: inactive projects (active is false) and projects without a code (code is null). Nobody can log to an inactive project, and no agent can see or log to a project without a code. hasChat: whether the project has a Teams group chat.",
      outputSchema: z.object({ projects: z.array(project) }),
      annotations: READ_ONLY,
    },
    async () => {
      if (!limiter.take(caller.tokenId, 'read')) return failure(rateLimited('read'));
      const projects = await projectList(deps);
      return json({ projects: projects.map(({ chatId, ...p }) => ({ ...p, hasChat: chatId !== null })) });
    },
  );
}
