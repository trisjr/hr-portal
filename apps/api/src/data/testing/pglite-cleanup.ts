// setupFiles của vitest: chạy lại cho từng file test, nên afterAll này đóng DB còn mở khi hết mỗi file.
// Hook after chạy ngược thứ tự khai báo, nên nó chạy sau afterAll của chính file test.
import { afterAll } from 'vitest';
import { closeTestDatabases } from './pglite.js';

afterAll(closeTestDatabases);
