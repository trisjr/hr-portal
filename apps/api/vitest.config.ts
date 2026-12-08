import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'tests/**/*.test.ts'],
    globalSetup: ['src/data/testing/pglite-setup.ts'],
    setupFiles: ['src/data/testing/pglite-cleanup.ts'],
    // Test chạy PGlite (UAT, stress, db) vượt 5 giây mặc định khi cả bộ chạy song song.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Dùng lại worker giữa các file: không import lại PGlite và bản mẫu DB cho từng file (nhanh gần gấp đôi).
    // Đổi lại các file dùng chung module state: test nào đổi state toàn cục (vi.mock, process.env) phải tự khôi phục,
    // và đóng stream, timer đã mở (`onTestFinished`); DB từ `openTestDatabase` thì `pglite-cleanup.ts` đóng khi hết file.
    // Thứ còn mở sống tới hết shard; trên CI runner hết RAM thì chết với "The runner has received a shutdown signal"
    // dù không test nào fail, còn ở local vẫn xanh.
    isolate: false,
  },
});
