import type {
  ClickUpFailure,
  ClickUpList,
  ClickUpMember,
  ClickUpPort,
  ClickUpResult,
  ClickUpTask,
  ClickUpTaskContent,
} from '../ports/clickup.js';

/** Một task trong ClickUp giả, để test đọc tên, mô tả, List chứa nó và người được gán. */
export interface FakeClickUpTask extends ClickUpTask, ClickUpTaskContent {
  listId: string;
  assignees: string[];
}

export interface FakeClickUpCall {
  op: 'listLists' | 'listMembers' | 'createTask' | 'updateTask';
  /** Id Folder, List hoặc task được gọi; `listMembers` thì rỗng. */
  id: string;
}

/**
 * ClickUp trong bộ nhớ cho test và `pnpm dev`. Folder chưa `addFolder` thì như không có (`notFound`);
 * `deniedFolders` giả lập Folder token không vào được, `tokenRejected` giả lập token hỏng (mọi lời gọi trả `auth`),
 * `removeTask` giả lập task bị xóa trên ClickUp. `members` là member của Workspace (email → user ID),
 * `membersFail` giả lập tra member lỗi. `formerMembers` là user ID đã rời Workspace: ghi task gán người đó thì
 * ClickUp trả lỗi (`formerMemberReply` `error`, không ghi gì) hoặc ghi task mà bỏ người đó (`dropped`).
 * `writesFail` giả lập lỗi ghi task khác (HTTP 500).
 */
export class FakeClickUp implements ClickUpPort {
  readonly folders = new Map<string, ClickUpList[]>();
  readonly deniedFolders = new Set<string>();
  readonly tasks = new Map<string, FakeClickUpTask>();
  readonly members = new Map<string, string>();
  readonly calls: FakeClickUpCall[] = [];
  tokenRejected = false;
  membersFail = false;
  readonly formerMembers = new Set<string>();
  formerMemberReply: 'error' | 'dropped' = 'error';
  writesFail = false;
  private seq = 0;

  /** Thêm Folder với các List; List thiếu `status` thì `null`. */
  addFolder(folderId: string, lists: (Omit<ClickUpList, 'status'> & { status?: string | null })[] = []): void {
    this.folders.set(
      folderId,
      lists.map((l) => ({ id: l.id, name: l.name, status: l.status ?? null })),
    );
  }

  removeTask(taskId: string): void {
    this.tasks.delete(taskId);
  }

  listLists(folderId: string): Promise<ClickUpResult<ClickUpList[]>> {
    this.calls.push({ op: 'listLists', id: folderId });
    if (this.tokenRejected || this.deniedFolders.has(folderId)) return fail('auth', 'ClickUp 401 Team not authorized');
    const lists = this.folders.get(folderId);
    if (lists === undefined) return fail('notFound', 'ClickUp 404 Folder not found');
    return Promise.resolve({ ok: true, value: lists.map((l) => ({ ...l })) });
  }

  listMembers(): Promise<ClickUpResult<ClickUpMember[]>> {
    this.calls.push({ op: 'listMembers', id: '' });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid');
    if (this.membersFail) return fail('failed', 'ClickUp 500 Internal error');
    return Promise.resolve({ ok: true, value: [...this.members].map(([email, id]) => ({ id, email })) });
  }

  createTask(listId: string, content: ClickUpTaskContent, assignee?: string | null): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'createTask', id: listId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid');
    if (![...this.folders.values()].some((lists) => lists.some((l) => l.id === listId))) {
      return fail('notFound', 'ClickUp 404 List not found');
    }
    const refused = this.refuse(assignee);
    if (refused !== null) return refused;
    if (this.formerMembers.has(assignee ?? '')) assignee = null;
    const id = `task-${++this.seq}`;
    const assignees = assignee == null ? [] : [assignee];
    const task: FakeClickUpTask = { id, url: `https://app.clickup.com/t/${id}`, listId, ...content, assignees };
    this.tasks.set(id, task);
    return Promise.resolve({ ok: true, value: { id, url: task.url, assignees: [...assignees] } });
  }

  updateTask(taskId: string, content: ClickUpTaskContent, assignee?: string | null): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'updateTask', id: taskId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid');
    const task = this.tasks.get(taskId);
    if (task === undefined) return fail('notFound', 'ClickUp 404 Task not found');
    const refused = this.refuse(assignee);
    if (refused !== null) return refused;
    if (this.formerMembers.has(assignee ?? '')) assignee = null;
    Object.assign(task, content);
    // Chỉ thêm người, như `assignees.add` của ClickUp: assignee đã có được giữ.
    if (assignee != null && !task.assignees.includes(assignee)) task.assignees.push(assignee);
    return Promise.resolve({ ok: true, value: { id: task.id, url: task.url, assignees: [...task.assignees] } });
  }

  /** Lỗi trả về thay cho lần ghi task: `writesFail`, hoặc gán người đã rời Workspace khi ClickUp trả lỗi. */
  private refuse(assignee: string | null | undefined): Promise<ClickUpFailure> | null {
    if (this.writesFail) return fail('failed', 'ClickUp 500 Internal error');
    if (assignee != null && this.formerMembers.has(assignee) && this.formerMemberReply === 'error') {
      return fail('failed', 'ClickUp 400 Assignee is not a member of the Workspace');
    }
    return null;
  }
}

const fail = (kind: ClickUpFailure['kind'], error: string): Promise<ClickUpFailure> => Promise.resolve({ ok: false, kind, error });
