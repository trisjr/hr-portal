// Hạng mục logwork và form logwork mẫu, dùng chung cho test và các trang dev ở `src/dev`. Chỉ `import type` từ contract,
// không import thư viện test.
import type { LogworkCategoryOptionDto, LogworkEditorDto } from '@hr-portal/contract';

/** Hạng mục đang dùng, theo thứ tự Admin đặt; hai hạng mục đầu có mô tả. */
export const LOGWORK_CATEGORIES: LogworkCategoryOptionDto[] = [
  { name: 'Dev', description: 'Viết, sửa và kiểm thử code' },
  { name: 'Review', description: 'Đọc và góp ý PR của người khác' },
  { name: 'Meeting', description: null },
  { name: 'Support', description: null },
];

/** Form logwork bắt buộc, chưa có dòng nào. */
export const logworkEditor = (over: Partial<LogworkEditorDto> = {}): LogworkEditorDto => ({
  required: true,
  categories: LOGWORK_CATEGORIES,
  entries: [],
  ...over,
});
