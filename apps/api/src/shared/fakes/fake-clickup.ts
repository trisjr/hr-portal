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
  closed: boolean;
}

export interface FakeClickUpCall {
  op: 'listLists' | 'listMembers' | 'createTask' | 'updateTask' | 'closeTask';
  /** Id Folder, List hoặc task được gọi; `listMembers` thì rỗng. */
  id: string;
}

/**
 * ClickUp trong bộ nhớ cho test và `pnpm dev`. Folder chưa `addFolder` thì như không có (`notFound`);
 * `deniedFolders` giả lập Folder token không vào được, `tokenRejected` giả lập token hỏng (mọi lời gọi trả `auth`),
 * `removeTask` giả lập task bị xóa trên ClickUp. `members` là member của Workspace (email → user ID),
 * `membersFail` giả lập tra member lỗi. `formerMembers` là user ID đã rời Workspace: ghi task gán người đó thì
 * ClickUp trả lỗi (`formerMemberReply` `error`, không ghi gì) hoặc ghi task mà bỏ người đó (`dropped`).
 * `writesFail` giả lập lỗi ghi task khác (HTTP 500). `assigneesOmitted` giả lập phản hồi ghi task không có trường `assignees`.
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
  assigneesOmitted = false;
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
    if (this.tokenRejected || this.deniedFolders.has(folderId)) return fail('auth', 'ClickUp 401 Team not authorized', 401);
    const lists = this.folders.get(folderId);
    if (lists === undefined) return fail('notFound', 'ClickUp 404 Folder not found', 404);
    return Promise.resolve({ ok: true, value: lists.map((l) => ({ ...l })) });
  }

  listMembers(): Promise<ClickUpResult<ClickUpMember[]>> {
    this.calls.push({ op: 'listMembers', id: '' });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid', 401);
    if (this.membersFail) return fail('failed', 'ClickUp 500 Internal error', 500);
    return Promise.resolve({ ok: true, value: [...this.members].map(([email, id]) => ({ id, email })) });
  }

  createTask(listId: string, content: ClickUpTaskContent, assignee: string | null): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'createTask', id: listId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid', 401);
    if (![...this.folders.values()].some((lists) => lists.some((l) => l.id === listId))) {
      return fail('notFound', 'ClickUp 404 List not found', 404);
    }
    return this.write(assignee, (kept) => {
      const id = `task-${++this.seq}`;
      const task: FakeClickUpTask = {
        id,
        url: `https://app.clickup.com/t/${id}`,
        listId,
        ...content,
        assignees: kept === null ? [] : [kept],
        closed: false,
      };
      this.tasks.set(id, task);
      return task;
    });
  }

  updateTask(taskId: string, content: ClickUpTaskContent, assignee: string | null): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'updateTask', id: taskId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid', 401);
    const task = this.tasks.get(taskId);
    if (task === undefined) return fail('notFound', 'ClickUp 404 Task not found', 404);
    return this.write(assignee, (kept) => {
      Object.assign(task, content);
      // Chỉ thêm người, như `assignees.add` của ClickUp: assignee đã có được giữ.
      if (kept !== null && !task.assignees.includes(kept)) task.assignees.push(kept);
      return task;
    });
  }

  closeTask(taskId: string): Promise<ClickUpResult<null>> {
    this.calls.push({ op: 'closeTask', id: taskId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid', 401);
    const task = this.tasks.get(taskId);
    if (task === undefined) return fail('notFound', 'ClickUp 404 Task not found', 404);
    if (this.writesFail) return fail('failed', 'ClickUp 500 Internal error', 500);
    task.closed = true;
    return Promise.resolve({ ok: true, value: null });
  }

  /**
   * Ghi task bằng `apply` với người được gán ClickUp nhận. `writesFail`, hoặc gán người đã rời Workspace khi ClickUp trả
   * lỗi, thì trả lỗi và không ghi gì; người đã rời mà ClickUp bỏ qua thì ghi không gán người đó.
   */
  private write(assignee: string | null, apply: (kept: string | null) => FakeClickUpTask): Promise<ClickUpResult<ClickUpTask>> {
    if (this.writesFail) return fail('failed', 'ClickUp 500 Internal error', 500);
    const former = assignee !== null && this.formerMembers.has(assignee);
    if (former && this.formerMemberReply === 'error') {
      return fail('failed', 'ClickUp 400 Assignee is not a member of the Workspace', 400);
    }
    const task = apply(former ? null : assignee);
    const assignees = this.assigneesOmitted ? null : [...task.assignees];
    return Promise.resolve({ ok: true, value: { id: task.id, url: task.url, assignees } });
  }
}

const fail = (kind: ClickUpFailure['kind'], error: string, status: number): Promise<ClickUpFailure> =>
  Promise.resolve({ ok: false, kind, error, status });
