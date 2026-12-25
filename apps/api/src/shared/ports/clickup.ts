// Cổng ghi bản lưu ClickUp (ADR 0005, 0016). HR Portal chỉ ghi task do chính nó tạo, không đọc lại nội dung task.

/** Một List trong Folder ClickUp. `status`: trạng thái của List (ví dụ `active`, `closed`), `null` khi List không có. */
export interface ClickUpList {
  id: string;
  name: string;
  status: string | null;
}

export interface ClickUpTask {
  id: string;
  url: string;
  /** User ID của những người được gán trên task ClickUp trả về sau khi ghi; `null` khi phản hồi không có trường đó. */
  assignees: string[] | null;
}

/** Một member của Workspace ClickUp: user ID và email (ADR 0016). */
export interface ClickUpMember {
  id: string;
  email: string;
}

/** Nội dung ghi vào task: tên và mô tả markdown. */
export interface ClickUpTaskContent {
  name: string;
  markdownDescription: string;
}

/**
 * `auth`: token bị từ chối (HTTP 401), kể cả khi token không vào được Folder hay task đó. `notFound`: Folder, List hoặc
 * task không còn (HTTP 404). `failed`: mọi lỗi khác. `error` không chứa token. `status`: mã HTTP khi ClickUp đã trả lời,
 * không có khi lỗi mạng hay hết giờ.
 */
export type ClickUpFailure = { ok: false; kind: 'auth' | 'notFound' | 'failed'; error: string; status?: number };

export type ClickUpResult<T> = { ok: true; value: T } | ClickUpFailure;

export interface ClickUpPort {
  /** Các List của Folder `folderId` (không gồm List đã lưu trữ). */
  listLists(folderId: string): Promise<ClickUpResult<ClickUpList[]>>;
  /** Member của mọi Workspace token thấy được, mỗi người một lần theo id. */
  listMembers(): Promise<ClickUpResult<ClickUpMember[]>>;
  /** Tạo task; `assignee` (user ID) khác `null` thì gán cho người đó. */
  createTask(listId: string, content: ClickUpTaskContent, assignee: string | null): Promise<ClickUpResult<ClickUpTask>>;
  /** Ghi đè tên và mô tả của task `taskId`; `assignee` khác `null` thì thêm người đó vào assignee, không bỏ ai. */
  updateTask(taskId: string, content: ClickUpTaskContent, assignee: string | null): Promise<ClickUpResult<ClickUpTask>>;
  /** Chuyển task sang trạng thái đóng của List `listId` (tên trạng thái khác nhau giữa các List). Task đã đóng thì giữ nguyên. */
  closeTask(taskId: string, listId: string): Promise<ClickUpResult<null>>;
}
