import type { ApiError } from '@hr-portal/contract';

/**
 * Lỗi HTTP của API: `message` là câu `error` server trả, `status` để trang phân biệt 403/404,
 * `errors` là danh sách lỗi chi tiết khi server trả kèm (trang Nhân viên), không có thì rỗng.
 * `field` là ô bị lỗi khi server trả kèm (ví dụ `clickUpFolderId` của Unit), không có thì `null`.
 */
export class ApiHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors: string[] = [],
    readonly field: string | null = null,
  ) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, credentials: 'same-origin' });
  if (res.status === 401) {
    window.location.assign('/dang-nhap?returnTo=' + encodeURIComponent(window.location.pathname + window.location.search));
    // Trang sắp rời đi: giữ promise treo để caller không render trạng thái lỗi.
    return new Promise<T>(() => undefined);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as (Partial<ApiError> & { errors?: unknown; field?: unknown }) | null;
    const errors = Array.isArray(body?.errors) ? body.errors.filter((e): e is string => typeof e === 'string') : [];
    const field = typeof body?.field === 'string' ? body.field : null;
    throw new ApiHttpError(typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`, res.status, errors, field);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path, {}),
  post: <T>(path: string, body: unknown): Promise<T> =>
    request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown): Promise<T> =>
    request<T>(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  /** `body` (nếu có) gửi dạng JSON, như xóa Ngày lễ theo danh sách ngày. */
  delete: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(
      path,
      body === undefined ? { method: 'DELETE' } : { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    ),
  /** Gửi `multipart/form-data` (tải file); trình duyệt tự đặt `Content-Type` kèm boundary. */
  postForm: <T>(path: string, form: FormData): Promise<T> => request<T>(path, { method: 'POST', body: form }),
};
