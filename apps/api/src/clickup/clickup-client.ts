// Gọi ClickUp API v2 để ghi bản lưu ClickUp (ADR 0005, 0016), bằng token của tài khoản dịch vụ.
import { systemClock } from '../shared/clock.js';
import type { Clock } from '../shared/ports/clock.js';
import type {
  ClickUpFailure,
  ClickUpList,
  ClickUpMember,
  ClickUpPort,
  ClickUpResult,
  ClickUpTask,
  ClickUpTaskContent,
} from '../shared/ports/clickup.js';

const BASE_URL = 'https://api.clickup.com/api/v2';
const ERROR_BODY_CHARS = 200;
/** Số lần gọi tối đa cho một thao tác khi ClickUp liên tục trả 429. */
const MAX_ATTEMPTS = 5;
/** Chờ tối đa mỗi lần bị 429, để header lạ không treo request (ClickUp đặt lại hạn mức mỗi phút). */
const MAX_WAIT_MS = 60_000;
/** Không đọc được thời điểm đặt lại hạn mức thì chờ chừng này. */
const DEFAULT_WAIT_MS = 1_000;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Số mili giây cần chờ sau 429: `X-RateLimit-Reset` là giây Unix; thiếu thì thử `Retry-After` (giây). */
function waitMs(headers: Headers, now: Date): number {
  const reset = Number(headers.get('X-RateLimit-Reset'));
  if (headers.get('X-RateLimit-Reset') !== null && Number.isFinite(reset)) {
    return Math.min(MAX_WAIT_MS, Math.max(0, reset * 1000 - now.getTime()));
  }
  const retryAfter = Number(headers.get('Retry-After'));
  if (headers.get('Retry-After') !== null && Number.isFinite(retryAfter)) return Math.min(MAX_WAIT_MS, retryAfter * 1000);
  return DEFAULT_WAIT_MS;
}

interface RawList {
  id: string;
  name: string;
  status?: { status?: string } | string | null;
}

const toList = (l: RawList): ClickUpList => ({
  id: String(l.id),
  name: l.name,
  status: typeof l.status === 'string' ? l.status : (l.status?.status ?? null),
});

interface RawTask {
  id: string;
  url: string;
  assignees?: { id: number | string }[];
}

const toTask = (t: RawTask): ClickUpTask => ({
  id: String(t.id),
  url: t.url,
  assignees: t.assignees === undefined ? null : t.assignees.map((a) => String(a.id)),
});

interface RawListDetail {
  statuses?: { status: string; type: string }[];
}

interface RawTeam {
  members?: { user: { id: number | string; email?: string | null } }[];
}

/** Member của mọi Workspace, gộp theo id; member không có email thì bỏ qua (không khớp được). */
function toMembers(teams: RawTeam[]): ClickUpMember[] {
  const byId = new Map<string, ClickUpMember>();
  for (const team of teams) {
    for (const { user } of team.members ?? []) {
      const id = String(user.id);
      if (typeof user.email === 'string' && !byId.has(id)) byId.set(id, { id, email: user.email });
    }
  }
  return [...byId.values()];
}

/** Body ghi task: tên và mô tả markdown. */
const taskBody = (c: ClickUpTaskContent) => ({ name: c.name, markdown_description: c.markdownDescription });

/** ClickUp nhận user ID dạng số. Tạo task thì gán thẳng; sửa task thì chỉ `add`, `rem` rỗng, để giữ assignee người khác thêm tay. */
const createBody = (c: ClickUpTaskContent, assignee: string | null) =>
  assignee === null ? taskBody(c) : { ...taskBody(c), assignees: [Number(assignee)] };
const updateBody = (c: ClickUpTaskContent, assignee: string | null) =>
  assignee === null ? taskBody(c) : { ...taskBody(c), assignees: { add: [Number(assignee)], rem: [] } };

export function createClickUpClient(o: {
  token: string;
  fetch?: typeof fetch;
  clock?: Clock;
  /** Chờ khi bị 429; test thay bằng bản không chờ thật. */
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}): ClickUpPort {
  const doFetch = o.fetch ?? fetch;
  const clock = o.clock ?? systemClock;
  const sleep = o.sleep ?? realSleep;
  const timeoutMs = o.timeoutMs ?? 30_000;
  const mask = (text: string) => text.split(o.token).join('***');
  const failure = (kind: ClickUpFailure['kind'], error: string, status?: number): ClickUpFailure => ({
    ok: false,
    kind,
    error: mask(error),
    ...(status !== undefined && { status }),
  });

  async function call<T>(method: string, path: string, body?: object): Promise<ClickUpResult<T>> {
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(`${BASE_URL}${path}`, {
          method,
          headers: { Authorization: o.token, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'TimeoutError') return failure('failed', `ClickUp did not respond after ${timeoutMs} ms`);
        return failure('failed', `ClickUp request failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (res.ok) return { ok: true, value: (await res.json()) as T };
      const text = (await res.text().catch(() => '')).slice(0, ERROR_BODY_CHARS);
      const error = `ClickUp ${res.status} ${text}`.trim();
      if (res.status === 429 && attempt < MAX_ATTEMPTS) {
        await sleep(waitMs(res.headers, clock.now()));
        continue;
      }
      if (res.status === 401) return failure('auth', error, res.status);
      if (res.status === 404) return failure('notFound', error, res.status);
      return failure('failed', error, res.status);
    }
  }

  const id = encodeURIComponent;
  return {
    async listLists(folderId) {
      const r = await call<{ lists: RawList[] }>('GET', `/folder/${id(folderId)}/list?archived=false`);
      return r.ok ? { ok: true, value: r.value.lists.map(toList) } : r;
    },
    async listMembers() {
      const r = await call<{ teams: RawTeam[] }>('GET', '/team');
      return r.ok ? { ok: true, value: toMembers(r.value.teams) } : r;
    },
    async createTask(listId, content, assignee) {
      const r = await call<RawTask>('POST', `/list/${id(listId)}/task`, createBody(content, assignee));
      return r.ok ? { ok: true, value: toTask(r.value) } : r;
    },
    async updateTask(taskId, content, assignee) {
      const r = await call<RawTask>('PUT', `/task/${id(taskId)}`, updateBody(content, assignee));
      return r.ok ? { ok: true, value: toTask(r.value) } : r;
    },
    async closeTask(taskId, listId) {
      const list = await call<RawListDetail>('GET', `/list/${id(listId)}`);
      if (!list.ok) return list;
      const closed = list.value.statuses?.find((s) => s.type === 'closed');
      if (closed === undefined) return failure('failed', `ClickUp List ${listId} has no closed status`);
      const r = await call<RawTask>('PUT', `/task/${id(taskId)}`, { status: closed.status });
      return r.ok ? { ok: true, value: null } : r;
    },
  };
}
