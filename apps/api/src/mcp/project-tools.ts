import type { LogworkProjectDto } from '@hr-portal/contract';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  addProject,
  MAX_PROJECT_CODE,
  MAX_PROJECT_DESCRIPTION,
  MAX_PROJECT_NAME,
  PROJECT_NOT_FOUND,
  projectList,
  updateProject,
  type ProjectWrite,
} from '../api/logwork-projects.js';
import type { SiteDeps } from '../site/deps.js';
import type { ToolRateLimiter } from './rate-limit.js';
import { ASK_USER, failure, json, rateLimited, READ_ONLY, type McpCaller } from './tools.js';

/** Dự án logwork gửi agent: chỉ báo có Nhóm dự án hay chưa, không bao giờ có ID nhóm (ADR 0018, ADR 0021). */
const project = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  description: z.string().nullable(),
  active: z.boolean(),
  hasChat: z.boolean(),
});
const projectOut = ({ chatId, ...p }: LogworkProjectDto) => ({ ...p, hasChat: chatId !== null });

const NAME_INPUT = `Project name, 1 to ${MAX_PROJECT_NAME} characters.`;
const CODE_INPUT = `ClickUp code, at most ${MAX_PROJECT_CODE} characters, e.g. GLA.`;
const DESCRIPTION_INPUT = `What the project covers, at most ${MAX_PROJECT_DESCRIPTION} characters of plain text.`;

const UNIQUE_NOTE = 'A name or code already used by another project, ignoring case and including inactive projects, is refused.';
const PAGE_ONLY_NOTE = 'The group chat and the order of projects can be changed only on the Logwork projects page.';

/**
 * Đăng ký tool quản lý Dự án logwork (ADR 0021); chỉ cho `caller.canManageProjects`. Tool ghi gọi đúng hàm mà trang Logwork
 * projects dùng, nên cùng luật tên, mã, mô tả và trùng. Tính vào hạn mức đọc, ghi của token.
 */
export function registerProjectTools(server: McpServer, deps: SiteDeps, caller: McpCaller, limiter: ToolRateLimiter): void {
  /** Một lượt ghi: hết hạn mức thì không gọi `run`; `run` từ chối thì trả câu lỗi của trang; xong thì ghi một dòng log. */
  const write = async (tool: string, run: () => Promise<ProjectWrite<LogworkProjectDto>>) => {
    if (!limiter.take(caller.tokenId, 'write')) return failure(rateLimited('write'));
    const result = await run();
    if (result.kind === 'not-found') return failure(PROJECT_NOT_FOUND);
    if (result.kind === 'invalid') return failure(result.error);
    deps.logger.info('Sửa Dự án logwork qua MCP', {
      personnelId: caller.actor.personnelId,
      tokenId: caller.tokenId,
      tool,
      projectId: result.value.id,
    });
    return json({ project: projectOut(result.value) });
  };

  server.registerTool(
    'list_logwork_projects',
    {
      title: 'List logwork projects',
      description:
        "All of the company's Logwork projects, in the order of the Logwork projects page, including the ones get_logwork_context leaves out: inactive projects (active is false) and projects without a code (code is null). Nobody can log to an inactive project, and no agent can log to a project without a code. hasChat: whether the project has a Teams group chat.",
      outputSchema: z.object({ projects: z.array(project) }),
      annotations: READ_ONLY,
    },
    async () => {
      if (!limiter.take(caller.tokenId, 'read')) return failure(rateLimited('read'));
      return json({ projects: (await projectList(deps)).map(projectOut) });
    },
  );

  // Hai tool ghi không khai trường nhóm chat: zod bỏ mọi trường lạ client gửi thêm, nên nó không tới được hàm ghi (ADR 0021).
  server.registerTool(
    'add_logwork_project',
    {
      title: 'Add a logwork project',
      description: `Add one Logwork project for the whole company. It is active and last in the list. Call list_logwork_projects first to see whether the project already exists, and call it again before you retry a call that failed or timed out. If the user gave no code, ask for one: without a code get_logwork_context leaves the project out and no agent can log to it. Add it without a code only when the user chooses to. ${UNIQUE_NOTE} ${PAGE_ONLY_NOTE}`,
      inputSchema: z.object({
        name: z.string().describe(NAME_INPUT),
        code: z.string().nullable().optional().describe(`${CODE_INPUT} Ask the user when they did not give one. null or an empty string: no code.`),
        description: z.string().nullable().optional().describe(`${DESCRIPTION_INPUT} null or an empty string: no description.`),
      }),
      outputSchema: z.object({ project }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: ASK_USER,
    },
    async (input) => write('add_logwork_project', () => addProject(deps, input)),
  );

  server.registerTool(
    'update_logwork_project',
    {
      title: 'Change a logwork project',
      description: `Change the name, code, description or active state of one Logwork project for the whole company. Fields you leave out do not change. Set active to false to stop using a project and to true to use it again. Warn the user before you call: after the code is cleared, get_logwork_context leaves the project out and no agent can log to it; after a rename or after a project is no longer used, people with a Logwork draft on it must choose a project again before they can confirm the draft; a rename in the middle of a week splits that week's Logwork into two ClickUp archives. Logwork lines already recorded keep the old name. ${UNIQUE_NOTE} ${PAGE_ONLY_NOTE}`,
      inputSchema: z.object({
        id: z.string().describe('Project id from list_logwork_projects.'),
        name: z.string().optional().describe(NAME_INPUT),
        code: z.string().nullable().optional().describe(`${CODE_INPUT} null or an empty string clears it.`),
        description: z.string().nullable().optional().describe(`${DESCRIPTION_INPUT} null or an empty string clears it.`),
        active: z.boolean().optional().describe('false: stop using the project. true: use it again.'),
      }),
      outputSchema: z.object({ project }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      _meta: ASK_USER,
    },
    async ({ id, ...fields }) => write('update_logwork_project', () => updateProject(deps, id, fields)),
  );
}
