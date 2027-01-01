import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG_KEYS, ConfigError, loadConfig } from './config.js';

const valid = {
  APP_ENV: 'development',
  GO_LIVE_DATE: '2026-12-07',
  SITE_BASE_URL: 'https://hr.example.com',
  SESSION_SECRET: 's'.repeat(32),
  OWNER_EMAIL: 'owner@tenomad.com',
  DATABASE_URL: 'postgres://hr:pw@localhost:5432/hr_portal',
};

const prodFlow = {
  APP_ENV: 'production',
  NOTIFY_FLOW_URLS: 'https://flow.example.com/a',
  NOTIFY_FLOW_SECRET: 'flow-secret',
  NOTIFY_ADMIN_CHAT_ID: '19:admins@thread.v2',
};

function errorOf(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return e;
    throw e;
  }
  throw new Error('loadConfig không ném lỗi');
}

describe('loadConfig', () => {
  test('env hợp lệ dùng giá trị mặc định cho giờ ca', () => {
    const c = loadConfig(valid);
    expect(c.shifts.morning.start).toBe('08:00');
    expect(c.shifts.afternoon.end).toBe('17:30');
    expect(c.shifts.onTimeWindowMinutes).toBe(15);
    expect(c.port).toBe(3978);
    expect(c.devClockStart).toBeNull();
    expect(c.site).toEqual({ baseUrl: 'https://hr.example.com', sessionSecret: 's'.repeat(32), trustPrivateProxy: false });
    expect(c.ownerEmail).toBe('owner@tenomad.com');
  });

  test('CHECK_IN_OPENS_BEFORE_MINUTES mặc định 15, nhận 0 và 60, từ chối -1, 61 và số lẻ', () => {
    expect(loadConfig(valid).shifts.checkInOpensBeforeMinutes).toBe(15);
    expect(loadConfig({ ...valid, CHECK_IN_OPENS_BEFORE_MINUTES: '0' }).shifts.checkInOpensBeforeMinutes).toBe(0);
    expect(loadConfig({ ...valid, CHECK_IN_OPENS_BEFORE_MINUTES: '60' }).shifts.checkInOpensBeforeMinutes).toBe(60);
    for (const bad of ['-1', '61', '7.5', 'abc']) {
      expect(errorOf({ ...valid, CHECK_IN_OPENS_BEFORE_MINUTES: bad }).variables).toEqual(['CHECK_IN_OPENS_BEFORE_MINUTES']);
    }
  });

  test('CHECK_OUT_REMINDER_DELAY_MINUTES mặc định 5, nhận 0 và 60, từ chối -1, 61 và số lẻ', () => {
    expect(loadConfig(valid).checkOutReminderDelayMinutes).toBe(5);
    expect(loadConfig({ ...valid, CHECK_OUT_REMINDER_DELAY_MINUTES: '0' }).checkOutReminderDelayMinutes).toBe(0);
    expect(loadConfig({ ...valid, CHECK_OUT_REMINDER_DELAY_MINUTES: '60' }).checkOutReminderDelayMinutes).toBe(60);
    for (const bad of ['-1', '61', '7.5', 'abc']) {
      expect(errorOf({ ...valid, CHECK_OUT_REMINDER_DELAY_MINUTES: bad }).variables).toEqual(['CHECK_OUT_REMINDER_DELAY_MINUTES']);
    }
  });

  test('CHECK_OUT_REMINDER_DELAY_MINUTES chạm giờ vào ca chiều thì từ chối: thông báo Check-out sáng sẽ không bao giờ gửi', () => {
    const shortBreak = { ...valid, SHIFT_AFTERNOON_START: '12:30' };
    expect(loadConfig({ ...shortBreak, CHECK_OUT_REMINDER_DELAY_MINUTES: '29' }).checkOutReminderDelayMinutes).toBe(29);
    expect(errorOf({ ...shortBreak, CHECK_OUT_REMINDER_DELAY_MINUTES: '30' }).variables).toEqual(['CHECK_OUT_REMINDER_DELAY_MINUTES']);
  });

  test('thiếu cả 3 biến site và owner thì báo đủ tên', () => {
    const e = errorOf({ ...valid, SITE_BASE_URL: undefined, SESSION_SECRET: undefined, OWNER_EMAIL: undefined });
    expect(e.variables).toEqual(['SITE_BASE_URL', 'SESSION_SECRET', 'OWNER_EMAIL']);
  });

  test('TRUST_PROXY nhận loopback hoặc private', () => {
    expect(loadConfig({ ...valid, TRUST_PROXY: 'private' }).site.trustPrivateProxy).toBe(true);
    expect(loadConfig({ ...valid, TRUST_PROXY: 'loopback' }).site.trustPrivateProxy).toBe(false);
    expect(errorOf({ ...valid, TRUST_PROXY: 'all' }).variables).toEqual(['TRUST_PROXY']);
  });

  test('SESSION_SECRET 31 ký tự bị từ chối, 32 ký tự hợp lệ', () => {
    expect(errorOf({ ...valid, SESSION_SECRET: 's'.repeat(31) }).variables).toEqual(['SESSION_SECRET']);
    expect(loadConfig({ ...valid, SESSION_SECRET: 's'.repeat(32) }).site.sessionSecret).toHaveLength(32);
  });

  test('SITE_BASE_URL bỏ dấu / ở cuối', () => {
    expect(loadConfig({ ...valid, SITE_BASE_URL: 'https://hr.example.com//' }).site.baseUrl).toBe('https://hr.example.com');
  });

  test('SITE_BASE_URL chuẩn hoá về origin (scheme và host viết thường)', () => {
    expect(loadConfig({ ...valid, SITE_BASE_URL: 'HTTPS://Hr.Example.com' }).site.baseUrl).toBe('https://hr.example.com');
  });

  test.each(['https://hr.example.com/app', 'https://hr.example.com/?x=1', 'https://hr.example.com/#top', 'https://hr.example.com?x=1'])(
    'SITE_BASE_URL có path, query hoặc hash bị từ chối: %s',
    (value) => {
      expect(errorOf({ ...valid, SITE_BASE_URL: value }).variables).toEqual(['SITE_BASE_URL']);
    },
  );

  test.each(['hr.example.com', 'ftp://hr.example.com', 'not a url'])('SITE_BASE_URL không phải URL http(s) bị từ chối: %s', (value) => {
    expect(errorOf({ ...valid, SITE_BASE_URL: value }).variables).toEqual(['SITE_BASE_URL']);
  });

  test('production bắt buộc SITE_BASE_URL dùng https, development được dùng http', () => {
    const e = errorOf({ ...valid, ...prodFlow, SITE_BASE_URL: 'http://hr.example.com' });
    expect(e.variables).toEqual(['SITE_BASE_URL']);
    expect(loadConfig({ ...valid, ...prodFlow }).appEnv).toBe('production');
    expect(loadConfig({ ...valid, SITE_BASE_URL: 'http://localhost:3978' }).site.baseUrl).toBe('http://localhost:3978');
  });

  test('OWNER_EMAIL sai định dạng bị từ chối', () => {
    expect(errorOf({ ...valid, OWNER_EMAIL: 'owner' }).variables).toEqual(['OWNER_EMAIL']);
  });

  test('ADMIN_REPORT_CONVERSATION_ID không còn bắt buộc', () => {
    expect(() => loadConfig({ ...valid, ADMIN_REPORT_CONVERSATION_ID: undefined })).not.toThrow();
  });

  test('thiếu biến bắt buộc thì báo đủ tên biến', () => {
    const e = errorOf({ ...valid, OWNER_EMAIL: undefined, GO_LIVE_DATE: undefined });
    expect(e.variables).toEqual(expect.arrayContaining(['OWNER_EMAIL', 'GO_LIVE_DATE']));
    expect(e.message).toContain('OWNER_EMAIL');
    expect(e.message).toContain('GO_LIVE_DATE');
  });

  test('không có biến CLICKUP_*: vẫn nạp được; .env cũ còn các biến đó cũng không lỗi', () => {
    expect(() => loadConfig(valid)).not.toThrow();
    expect(loadConfig(valid)).not.toHaveProperty('clickup');
    expect(() => loadConfig({ ...valid, CLICKUP_API_TOKEN: 'token', CLICKUP_TEAM_ID: 'team' })).not.toThrow();
  });

  test('CLICKUP_ARCHIVE_TOKEN không bắt buộc; CLICKUP_API_TOKEN cũ không bật bản lưu ClickUp', () => {
    expect(loadConfig(valid).clickUp).toEqual({ archiveToken: null });
    expect(loadConfig({ ...valid, CLICKUP_ARCHIVE_TOKEN: '' }).clickUp).toEqual({ archiveToken: null });
    expect(loadConfig({ ...valid, CLICKUP_API_TOKEN: 'pk_old' }).clickUp).toEqual({ archiveToken: null });
    expect(loadConfig({ ...valid, CLICKUP_ARCHIVE_TOKEN: 'pk_new' }).clickUp).toEqual({ archiveToken: 'pk_new' });
  });

  test('MCP_ENABLED mặc định tắt; chỉ nhận true hoặc false', () => {
    expect(loadConfig(valid).mcp).toEqual({ enabled: false });
    expect(loadConfig({ ...valid, MCP_ENABLED: '' }).mcp).toEqual({ enabled: false });
    expect(loadConfig({ ...valid, MCP_ENABLED: 'false' }).mcp).toEqual({ enabled: false });
    expect(loadConfig({ ...valid, MCP_ENABLED: 'true' }).mcp).toEqual({ enabled: true });
    expect(() => loadConfig({ ...valid, MCP_ENABLED: 'yes' })).toThrow(/MCP_ENABLED/);
  });

  test('TIMESHEET_FLOW_URL không bắt buộc ở mọi môi trường, kể cả production: để trống thì tắt sync Bảng giờ', () => {
    expect(loadConfig(valid).timesheet).toBeNull();
    expect(loadConfig({ ...valid, ...prodFlow }).timesheet).toBeNull();
    expect(loadConfig({ ...valid, ...prodFlow, TIMESHEET_FLOW_URL: '', TIMESHEET_FLOW_SECRET: '' }).timesheet).toBeNull();
  });

  test('TIMESHEET_FLOW_URL kèm TIMESHEET_FLOW_SECRET thì bật sync Bảng giờ, secret riêng với flow thông báo', () => {
    const c = loadConfig({ ...valid, ...prodFlow, TIMESHEET_FLOW_URL: 'https://flow.example.com/ts', TIMESHEET_FLOW_SECRET: 'ts-secret' });
    expect(c.timesheet).toEqual({ flowUrl: 'https://flow.example.com/ts', flowSecret: 'ts-secret' });
    expect(c.notify.flowSecret).toBe('flow-secret');
  });

  test.each([valid, { ...valid, ...prodFlow }])('TIMESHEET_FLOW_URL http (không phải https) bị từ chối (APP_ENV=$APP_ENV)', (env) => {
    const e = errorOf({ ...env, TIMESHEET_FLOW_URL: 'http://flow.example.com/ts', TIMESHEET_FLOW_SECRET: 'ts-secret' });
    expect(e.variables).toEqual(['TIMESHEET_FLOW_URL']);
    expect(e.message).toContain('https');
  });

  test('TIMESHEET_FLOW_URL không phải URL bị từ chối', () => {
    expect(errorOf({ ...valid, TIMESHEET_FLOW_URL: 'khong-phai-url', TIMESHEET_FLOW_SECRET: 'ts-secret' }).variables).toEqual([
      'TIMESHEET_FLOW_URL',
    ]);
  });

  test('có TIMESHEET_FLOW_URL mà thiếu TIMESHEET_FLOW_SECRET thì bị từ chối, không mượn NOTIFY_FLOW_SECRET', () => {
    const e = errorOf({ ...valid, ...prodFlow, TIMESHEET_FLOW_URL: 'https://flow.example.com/ts' });
    expect(e.variables).toEqual(['TIMESHEET_FLOW_SECRET']);
  });

  test('LATE_REMINDER_FLOW_URL không bắt buộc ở mọi môi trường, kể cả production: để trống thì không gửi được Mail nhắc đi muộn', () => {
    expect(loadConfig(valid).lateReminder).toBeNull();
    expect(loadConfig({ ...valid, ...prodFlow }).lateReminder).toBeNull();
    expect(loadConfig({ ...valid, ...prodFlow, LATE_REMINDER_FLOW_URL: '', LATE_REMINDER_FLOW_SECRET: '' }).lateReminder).toBeNull();
  });

  test('LATE_REMINDER_FLOW_URL kèm LATE_REMINDER_FLOW_SECRET thì gửi được, riêng với hai flow kia', () => {
    const c = loadConfig({
      ...valid,
      ...prodFlow,
      LATE_REMINDER_FLOW_URL: 'https://flow.example.com/late',
      LATE_REMINDER_FLOW_SECRET: 'late-secret',
    });
    expect(c.lateReminder).toEqual({ flowUrl: 'https://flow.example.com/late', flowSecret: 'late-secret' });
    expect(c.notify.flowSecret).toBe('flow-secret');
    expect(c.timesheet).toBeNull();
  });

  test.each(['http://flow.example.com/late', 'khong-phai-url'])('LATE_REMINDER_FLOW_URL phải là https: %s bị từ chối, lỗi không chép lại URL', (url) => {
    const e = errorOf({ ...valid, LATE_REMINDER_FLOW_URL: url, LATE_REMINDER_FLOW_SECRET: 'late-secret' });
    expect(e.variables).toEqual(['LATE_REMINDER_FLOW_URL']);
    expect(e.message).toContain('https');
    expect(e.message).not.toContain(url);
  });

  test('có LATE_REMINDER_FLOW_URL mà thiếu LATE_REMINDER_FLOW_SECRET thì bị từ chối, không mượn secret của flow khác', () => {
    const e = errorOf({
      ...valid,
      ...prodFlow,
      TIMESHEET_FLOW_URL: 'https://flow.example.com/ts',
      TIMESHEET_FLOW_SECRET: 'ts-secret',
      LATE_REMINDER_FLOW_URL: 'https://flow.example.com/late',
    });
    expect(e.variables).toEqual(['LATE_REMINDER_FLOW_SECRET']);
  });

  test('DATA_DIR mặc định ./data, DATABASE_URL giữ nguyên', () => {
    expect(loadConfig(valid).data).toEqual({ dir: './data', databaseUrl: valid.DATABASE_URL });
    expect(loadConfig({ ...valid, DATA_DIR: '/srv/hr' }).data.dir).toBe('/srv/hr');
    expect(loadConfig({ ...valid, DATABASE_URL: 'postgresql://h/db' }).data.databaseUrl).toBe('postgresql://h/db');
  });

  test('DATABASE_URL bắt buộc và phải là URL postgres', () => {
    expect(errorOf({ ...valid, DATABASE_URL: undefined }).variables).toEqual(['DATABASE_URL']);
    expect(errorOf({ ...valid, DATABASE_URL: 'mysql://h/db' }).message).toContain('postgres://');
    expect(errorOf({ ...valid, DATABASE_URL: 'khong-phai-url' }).variables).toEqual(['DATABASE_URL']);
  });

  test('development để trống NOTIFY_FLOW_URLS, NOTIFY_FLOW_SECRET và NOTIFY_ADMIN_CHAT_ID vẫn nạp được', () => {
    expect(loadConfig(valid).notify).toEqual({ flowUrls: [], flowSecret: null, adminChatId: null });
  });

  test('NOTIFY_FLOW_URLS tách theo dấu phẩy, bỏ phần tử rỗng', () => {
    const c = loadConfig({ ...valid, ...prodFlow, NOTIFY_FLOW_URLS: 'https://flow.example.com/a, https://flow.example.com/b,' });
    expect(c.notify).toEqual({
      flowUrls: ['https://flow.example.com/a', 'https://flow.example.com/b'],
      flowSecret: 'flow-secret',
      adminChatId: '19:admins@thread.v2',
    });
  });

  test.each(['NOTIFY_FLOW_URLS', 'NOTIFY_FLOW_SECRET', 'NOTIFY_ADMIN_CHAT_ID'])('production thiếu %s thì báo đúng tên biến', (name) => {
    const e = errorOf({ ...valid, ...prodFlow, [name]: undefined });
    expect(e.variables).toEqual([name]);
    expect(e.message).toContain(name);
  });

  test('production có một URL flow http thì bị từ chối', () => {
    const e = errorOf({ ...valid, ...prodFlow, NOTIFY_FLOW_URLS: 'https://flow.example.com/a,http://flow.example.com/b' });
    expect(e.variables).toEqual(['NOTIFY_FLOW_URLS']);
  });

  test('ENTRA_* và SHAREPOINT_SITE_ID còn trong env thì bị bỏ qua', () => {
    expect(() => loadConfig({ ...valid, ENTRA_CLIENT_ID: 'x', SHAREPOINT_SITE_ID: 'y' })).not.toThrow();
  });

  test('LOGWORK_CATEGORIES còn trong env thì bị bỏ qua: dự án logwork nằm trong DB (#67)', () => {
    expect(() => loadConfig({ ...valid, LOGWORK_CATEGORIES: 'HR Portal' })).not.toThrow();
  });

  test('giờ sai định dạng', () => {
    expect(errorOf({ ...valid, SHIFT_MORNING_START: '8h' }).variables).toEqual(['SHIFT_MORNING_START']);
  });

  test('mốc ca không tăng dần', () => {
    expect(errorOf({ ...valid, SHIFT_MORNING_END: '14:00' }).variables).toContain('SHIFT_MORNING_END');
  });

  test('production không được đặt DEV_CLOCK_START', () => {
    const e = errorOf({ ...valid, ...prodFlow, DEV_CLOCK_START: '2026-12-07T07:55:00+07:00' });
    expect(e.variables).toEqual(['DEV_CLOCK_START']);
  });

  test('DEV_CLOCK_START ở dev được đọc đúng múi giờ', () => {
    const c = loadConfig({ ...valid, DEV_CLOCK_START: '2026-12-07T07:55:00+07:00' });
    expect(c.devClockStart?.toISOString()).toBe('2026-12-07T00:55:00.000Z');
  });

  test('DEV_CLOCK_START rỗng coi như không đặt', () => {
    expect(loadConfig({ ...valid, DEV_CLOCK_START: '' }).devClockStart).toBeNull();
  });

  test('DEV_CLOCK_START thiếu múi giờ bị từ chối', () => {
    expect(errorOf({ ...valid, DEV_CLOCK_START: '2026-12-07T07:55:00' }).variables).toEqual([
      'DEV_CLOCK_START',
    ]);
  });

  test.each(['2026-12-07T25:00+07:00', '2026-02-30T07:55:00+07:00', '2026-12-07T07:60:00Z', '2026-12-07T07:55:00+15:00'])(
    'DEV_CLOCK_START không có thật bị từ chối: %s',
    (value) => {
      expect(errorOf({ ...valid, DEV_CLOCK_START: value }).variables).toEqual(['DEV_CLOCK_START']);
    },
  );

  test('.env.example liệt kê mọi biến loadConfig đọc', () => {
    const example = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
    const listed = [...example.matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
    expect(CONFIG_KEYS.filter((k) => !listed.includes(k))).toEqual([]);
  });
});
