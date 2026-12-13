// Chỉ test dùng: `Config` đầy đủ, dựng qua `loadConfig` như production nên luôn hợp lệ và có đủ trường mới.
import { loadConfig, type Config } from '../config.js';

const TEST_ENV = {
  APP_ENV: 'development',
  GO_LIVE_DATE: '2026-12-01',
  SITE_BASE_URL: 'https://hr.example.com',
  SESSION_SECRET: 'test-config-session-secret-0123456789',
  OWNER_EMAIL: 'owner@tenomad.com',
  DATABASE_URL: 'postgres://khong-dung/db',
};

/**
 * `Config` development với ca mặc định (08:00–12:00, 13:30–17:30), site gốc `https://hr.example.com` (= `TEST_ORIGIN`),
 * go-live 2026-12-01, owner `owner@tenomad.com`, không flow thông báo, ClickUp, Bảng giờ hay MCP.
 * `overrides` đè từng phần ở cấp đầu (vd. `{ timesheet: null }`, `{ notify: { ... } }`).
 */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return { ...loadConfig(TEST_ENV), ...overrides };
}
