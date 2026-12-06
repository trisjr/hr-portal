// Cổng ghi bản lưu ClickUp (ADR 0005). HR Portal chỉ ghi task do chính nó tạo, không đọc lại nội dung task.

/** Một List trong Folder ClickUp. `status`: trạng thái của List (ví dụ `active`, `closed`), `null` khi List không có. */
export interface ClickUpList {
  id: string;
  name: string;
  status: string | null;
}

export interface ClickUpTask {
  id: string;
  url: string;
}

/** Nội dung ghi vào task: tên và mô tả markdown. Task không bao giờ gán người. */
export interface ClickUpTaskContent {
  name: string;
  markdownDescription: string;
}

/**
 * `auth`: token bị từ chối (HTTP 401), kể cả khi token không vào được Folder hay task đó. `notFound`: Folder, List hoặc
 * task không còn (HTTP 404). `failed`: mọi lỗi khác. `error` không chứa token.
 */
export type ClickUpFailure = { ok: false; kind: 'auth' | 'notFound' | 'failed'; error: string };

export type ClickUpResult<T> = { ok: true; value: T } | ClickUpFailure;

export interface ClickUpPort {
  /** Các List của Folder `folderId` (không gồm List đã lưu trữ). */
  listLists(folderId: string): Promise<ClickUpResult<ClickUpList[]>>;
  createTask(listId: string, content: ClickUpTaskContent): Promise<ClickUpResult<ClickUpTask>>;
  /** Ghi đè tên và mô tả của task `taskId`. */
  updateTask(taskId: string, content: ClickUpTaskContent): Promise<ClickUpResult<ClickUpTask>>;
}
