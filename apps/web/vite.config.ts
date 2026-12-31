import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import Icons from 'unplugin-icons/vite';
import { defineConfig } from 'vitest/config';

const API_ORIGIN = 'http://localhost:3978';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Bộ icon Solar Linear, biên dịch thành component React lúc build (import từ '~icons/solar/<tên>-linear').
    // Mặc định 24px và aria-hidden như lucide trước đây; class size-* hay prop truyền vào vẫn đè được.
    Icons({
      compiler: 'jsx',
      jsx: 'react',
      iconCustomizer(_collection, _icon, props) {
        props.width = '24';
        props.height = '24';
        props['aria-hidden'] = 'true';
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Cố định cổng: API (dev-fake) đòi Origin khớp http://localhost:5173, Vite tự đổi cổng thì mọi POST bị 403.
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': API_ORIGIN,
      '/auth': API_ORIGIN,
      // Chỉ có ở dev-fake; production không có route này (SPA fallback sẽ xử lý).
      '/dev-login': API_ORIGIN,
      '/dev-clock': API_ORIGIN,
      '/dev-timesheet': API_ORIGIN,
      '/dev-mails': API_ORIGIN,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    // Như apps/api: dùng lại worker giữa các file để khỏi import lại module cho từng file.
    isolate: false,
  },
});
