import type { ClickUpFailure, ClickUpList, ClickUpPort, ClickUpResult, ClickUpTask, ClickUpTaskContent } from '../ports/clickup.js';

/** Một task trong ClickUp giả, để test đọc tên, mô tả và List chứa nó. */
export interface FakeClickUpTask extends ClickUpTask, ClickUpTaskContent {
  listId: string;
}

export interface FakeClickUpCall {
  op: 'listLists' | 'createTask' | 'updateTask';
  /** Id Folder, List hoặc task được gọi. */
  id: string;
}

/**
 * ClickUp trong bộ nhớ cho test và `pnpm dev`. Folder chưa `addFolder` thì như không có (`notFound`);
 * `deniedFolders` giả lập Folder token không vào được, `tokenRejected` giả lập token hỏng (mọi lời gọi trả `auth`),
 * `removeTask` giả lập task bị xóa trên ClickUp.
 */
export class FakeClickUp implements ClickUpPort {
  readonly folders = new Map<string, ClickUpList[]>();
  readonly deniedFolders = new Set<string>();
  readonly tasks = new Map<string, FakeClickUpTask>();
  readonly calls: FakeClickUpCall[] = [];
  tokenRejected = false;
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

  createTask(listId: string, content: ClickUpTaskContent): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'createTask', id: listId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid');
    if (![...this.folders.values()].some((lists) => lists.some((l) => l.id === listId))) {
      return fail('notFound', 'ClickUp 404 List not found');
    }
    const id = `task-${++this.seq}`;
    const task: FakeClickUpTask = { id, url: `https://app.clickup.com/t/${id}`, listId, ...content };
    this.tasks.set(id, task);
    return Promise.resolve({ ok: true, value: { id, url: task.url } });
  }

  updateTask(taskId: string, content: ClickUpTaskContent): Promise<ClickUpResult<ClickUpTask>> {
    this.calls.push({ op: 'updateTask', id: taskId });
    if (this.tokenRejected) return fail('auth', 'ClickUp 401 Token invalid');
    const task = this.tasks.get(taskId);
    if (task === undefined) return fail('notFound', 'ClickUp 404 Task not found');
    Object.assign(task, content);
    return Promise.resolve({ ok: true, value: { id: task.id, url: task.url } });
  }
}

const fail = (kind: ClickUpFailure['kind'], error: string): Promise<ClickUpFailure> => Promise.resolve({ ok: false, kind, error });
