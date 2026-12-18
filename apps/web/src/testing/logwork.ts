// Dự án logwork và form logwork mẫu, dùng chung cho test và các trang dev ở `src/dev`. Chỉ `import type` từ contract,
// không import thư viện test.
import type { LogworkEditorDto, LogworkProjectOptionDto } from '@hr-portal/contract';

/** Dự án đang dùng, theo thứ tự Admin đặt; hai dự án đầu có mô tả. */
export const LOGWORK_PROJECTS: LogworkProjectOptionDto[] = [
  { name: 'Dev', description: 'Viết, sửa và kiểm thử code' },
  { name: 'Review', description: 'Đọc và góp ý PR của người khác' },
  { name: 'Meeting', description: null },
  { name: 'Support', description: null },
];

/** Form logwork bắt buộc, chưa có dòng nào. */
export const logworkEditor = (over: Partial<LogworkEditorDto> = {}): LogworkEditorDto => ({
  required: true,
  projects: LOGWORK_PROJECTS,
  entries: [],
  ...over,
});
