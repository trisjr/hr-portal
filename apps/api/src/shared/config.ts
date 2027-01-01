import { z } from 'zod';
import type { ShiftConfig } from './ports/attendance-rules.js';
import { parseLocalDate, parseLocalTime, type LocalDate, type LocalTime } from './time.js';

export interface Config {
  appEnv: 'development' | 'production';
  port: number;
  goLiveDate: LocalDate;
  shifts: ShiftConfig;
  /** Số phút sau giờ hết ca mới gửi thông báo Check-out, chung cho hai ca. Không đổi khung bấm. */
  checkOutReminderDelayMinutes: number;
  /** `baseUrl` không có `/` ở cuối. */
  site: { baseUrl: string; sessionSecret: string; trustPrivateProxy?: boolean };
  /** Người vận hành hệ thống: nhận cùng các thông báo của Admin, không cần có trong `HR_Employees`. */
  ownerEmail: string;
  /** `dir` chứa `exports/`; `databaseUrl` là chuỗi kết nối Postgres. */
  data: { dir: string; databaseUrl: string };
  /**
   * `flowUrls` rỗng và `flowSecret = null` chỉ được ở development. `adminChatId`: ID group chat Nhóm Admin,
   * `null` chỉ được ở development.
   */
  notify: { flowUrls: string[]; flowSecret: string | null; adminChatId: string | null };
  /** Chỉ dùng ở dev: service coi như khởi động tại mốc này rồi chạy tiếp với tốc độ thật. */
  devClockStart: Date | null;
  /** Token tài khoản dịch vụ ghi bản lưu ClickUp (ADR 0005). `null`: tắt hẳn tính năng. */
  clickUp: { archiveToken: string | null };
  /** Flow Power Automate ghi Bảng giờ vào SharePoint List (ADR 0008). `null`: chưa đặt URL, sync chỉ ghi log. */
  timesheet: { flowUrl: string; flowSecret: string } | null;
  /** Flow Power Automate gửi Mail nhắc đi muộn (ADR 0019). `null`: chưa đặt URL, trang chỉ xem được, không gửi được. */
  lateReminder: { flowUrl: string; flowSecret: string } | null;
  /** Endpoint `/mcp` và API token cá nhân (ADR 0010). Mặc định tắt. */
  mcp: { enabled: boolean };
}

export class ConfigError extends Error {
  constructor(
    readonly variables: string[],
    details: string[],
  ) {
    super(['Cấu hình không hợp lệ:', ...details.map((d) => `- ${d}`)].join('\n'));
    this.name = 'ConfigError';
  }
}

const DEFAULTS: Record<string, string> = {
  PORT: '3978',
  SHIFT_MORNING_START: '08:00',
  SHIFT_MORNING_END: '12:00',
  SHIFT_AFTERNOON_START: '13:30',
  SHIFT_AFTERNOON_END: '17:30',
  ON_TIME_WINDOW_MINUTES: '15',
  CHECK_IN_OPENS_BEFORE_MINUTES: '15',
  CHECK_OUT_REMINDER_DELAY_MINUTES: '5',
  DATA_DIR: './data',
  TRUST_PROXY: 'loopback',
};

const ISO_WITH_OFFSET = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

/** Regex chỉ kiểm hình dạng; phần này chặn ngày giờ không có thật (25:00, 30/02) mà `new Date` sẽ cho NaN hoặc tự dời ngày. */
function parseIsoInstant(s: string): Date {
  const m = ISO_WITH_OFFSET.exec(s);
  if (!m) throw new Error('bad format');
  const [y, mo, d, h, mi, sec, oh, om] = m.slice(1).map((x) => Number(x ?? 0)) as [
    number, number, number, number, number, number, number, number,
  ];
  const local = new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
  const valid =
    local.getUTCFullYear() === y &&
    local.getUTCMonth() === mo - 1 &&
    local.getUTCDate() === d &&
    local.getUTCHours() === h &&
    local.getUTCMinutes() === mi &&
    local.getUTCSeconds() === sec &&
    oh <= 14 &&
    om < 60;
  if (!valid) throw new Error('bad value');
  return new Date(s);
}

const required = z.string().min(1);

function parsed<T>(parse: (s: string) => T, hint: string) {
  return z.string().transform((s, ctx) => {
    try {
      return parse(s);
    } catch {
      ctx.addIssue({ code: 'custom', message: hint });
      return z.NEVER;
    }
  });
}

function isHttps(s: string): boolean {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
}

const localTime = parsed(parseLocalTime, 'phải có dạng HH:MM');

const minutesOf = (t: LocalTime): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

const siteBaseUrl = parsed((s) => {
  const url = new URL(s);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad protocol');
  if (!/^\/*$/.test(url.pathname) || url.search !== '' || url.hash !== '') throw new Error('not root');
  return url.origin;
}, 'phải là URL http hoặc https gốc (không path, query, hash), ví dụ https://hr.example.com');

const commaList = z.string().transform((s) => s.split(',').map((u) => u.trim()).filter((u) => u !== ''));

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535),
    GO_LIVE_DATE: parsed(parseLocalDate, 'phải có dạng YYYY-MM-DD'),
    SHIFT_MORNING_START: localTime,
    SHIFT_MORNING_END: localTime,
    SHIFT_AFTERNOON_START: localTime,
    SHIFT_AFTERNOON_END: localTime,
    ON_TIME_WINDOW_MINUTES: z.coerce.number().int().min(0).max(60),
    CHECK_IN_OPENS_BEFORE_MINUTES: z.coerce.number().int().min(0).max(60),
    CHECK_OUT_REMINDER_DELAY_MINUTES: z.coerce.number().int().min(0).max(60),
    SITE_BASE_URL: siteBaseUrl,
    SESSION_SECRET: z.string().min(32, 'phải có ít nhất 32 ký tự'),
    TRUST_PROXY: z.enum(['loopback', 'private'], 'phải là loopback hoặc private'),
    OWNER_EMAIL: z.email('phải là địa chỉ email hợp lệ'),
    DATA_DIR: required,
    DATABASE_URL: parsed((s) => {
      if (!/^postgres(ql)?:$/.test(new URL(s).protocol)) throw new Error('bad protocol');
      return s;
    }, 'phải là URL postgres://user:pass@host:5432/db'),
    NOTIFY_FLOW_URLS: commaList.optional(),
    NOTIFY_FLOW_SECRET: required.optional(),
    NOTIFY_ADMIN_CHAT_ID: required.optional(),
    CLICKUP_ARCHIVE_TOKEN: required.optional(),
    TIMESHEET_FLOW_URL: required.optional(),
    TIMESHEET_FLOW_SECRET: required.optional(),
    LATE_REMINDER_FLOW_URL: required.optional(),
    LATE_REMINDER_FLOW_SECRET: required.optional(),
    MCP_ENABLED: z.enum(['true', 'false'], 'phải là true hoặc false').optional(),
    DEV_CLOCK_START: parsed(
      parseIsoInstant,
      'phải là thời điểm ISO có múi giờ và có thật, ví dụ 2026-12-07T07:55:00+07:00',
    ).optional(),
  })
  .superRefine((v, ctx) => {
    const order = [
      ['SHIFT_MORNING_START', v.SHIFT_MORNING_START],
      ['SHIFT_MORNING_END', v.SHIFT_MORNING_END],
      ['SHIFT_AFTERNOON_START', v.SHIFT_AFTERNOON_START],
      ['SHIFT_AFTERNOON_END', v.SHIFT_AFTERNOON_END],
    ] as const;
    for (let i = 1; i < order.length; i++) {
      const [name, value] = order[i]!;
      const [prevName, prev] = order[i - 1]!;
      const ok = i === 2 ? value >= prev : value > prev;
      if (!ok) {
        // Không biết biến nào sai, nên báo cả hai.
        const message = `${prevName}=${prev} và ${name}=${value} sai thứ tự`;
        ctx.addIssue({ code: 'custom', path: [prevName], message });
        ctx.addIssue({ code: 'custom', path: [name], message });
      }
    }
    // Thông báo Check-out sáng hết hạn lúc vào ca chiều: gửi từ giờ đó trở đi thì không bao giờ gửi được.
    const breakMinutes = minutesOf(v.SHIFT_AFTERNOON_START) - minutesOf(v.SHIFT_MORNING_END);
    if (breakMinutes > 0 && v.CHECK_OUT_REMINDER_DELAY_MINUTES >= breakMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHECK_OUT_REMINDER_DELAY_MINUTES'],
        message: `phải nhỏ hơn ${breakMinutes} phút nghỉ giữa SHIFT_MORNING_END và SHIFT_AFTERNOON_START`,
      });
    }
    if (v.APP_ENV === 'production' && typeof v.SITE_BASE_URL === 'string' && !/^https:/i.test(v.SITE_BASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SITE_BASE_URL'],
        message: 'phải dùng https khi APP_ENV=production',
      });
    }
    if (v.APP_ENV === 'production') {
      const urls = v.NOTIFY_FLOW_URLS ?? [];
      if (urls.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['NOTIFY_FLOW_URLS'], message: 'bắt buộc khi APP_ENV=production' });
      } else if (!urls.every(isHttps)) {
        ctx.addIssue({
          code: 'custom',
          path: ['NOTIFY_FLOW_URLS'],
          message: 'mọi URL phải là https khi APP_ENV=production',
        });
      }
      if (v.NOTIFY_FLOW_SECRET === undefined) {
        ctx.addIssue({ code: 'custom', path: ['NOTIFY_FLOW_SECRET'], message: 'bắt buộc khi APP_ENV=production' });
      }
      if (v.NOTIFY_ADMIN_CHAT_ID === undefined) {
        ctx.addIssue({ code: 'custom', path: ['NOTIFY_ADMIN_CHAT_ID'], message: 'bắt buộc khi APP_ENV=production' });
      }
    }
    // Bảng giờ (ADR 0008), Mail nhắc đi muộn (ADR 0019): không bắt buộc ở môi trường nào; đặt URL thì phải https và có secret riêng.
    for (const flow of ['TIMESHEET_FLOW', 'LATE_REMINDER_FLOW'] as const) {
      const url = v[`${flow}_URL`];
      if (url === undefined) continue;
      if (!isHttps(url)) ctx.addIssue({ code: 'custom', path: [`${flow}_URL`], message: 'phải là URL https' });
      if (v[`${flow}_SECRET`] === undefined) {
        ctx.addIssue({ code: 'custom', path: [`${flow}_SECRET`], message: `bắt buộc khi đặt ${flow}_URL` });
      }
    }
    if (v.APP_ENV === 'production' && v.DEV_CLOCK_START !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEV_CLOCK_START'],
        message: 'không được đặt khi APP_ENV=production',
      });
    }
  });

/** Tên mọi biến môi trường service đọc; `.env.example` phải liệt kê đủ (có test). */
export const CONFIG_KEYS = Object.keys(schema.shape);

export function loadConfig(env: Record<string, string | undefined>): Config {
  const input: Record<string, string> = { ...DEFAULTS };
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && value !== '') input[key] = value;
  }

  const result = schema.safeParse(input);
  if (!result.success) {
    const variables: string[] = [];
    const details: string[] = [];
    for (const issue of result.error.issues) {
      const name = String(issue.path[0] ?? '?');
      if (!variables.includes(name)) variables.push(name);
      details.push(`${name}: ${input[name] === undefined ? 'bắt buộc' : issue.message}`);
    }
    throw new ConfigError(variables, details);
  }

  const v = result.data;
  return {
    appEnv: v.APP_ENV,
    port: v.PORT,
    goLiveDate: v.GO_LIVE_DATE,
    shifts: {
      morning: { start: v.SHIFT_MORNING_START, end: v.SHIFT_MORNING_END },
      afternoon: { start: v.SHIFT_AFTERNOON_START, end: v.SHIFT_AFTERNOON_END },
      onTimeWindowMinutes: v.ON_TIME_WINDOW_MINUTES,
      checkInOpensBeforeMinutes: v.CHECK_IN_OPENS_BEFORE_MINUTES,
    },
    checkOutReminderDelayMinutes: v.CHECK_OUT_REMINDER_DELAY_MINUTES,
    site: {
      baseUrl: v.SITE_BASE_URL,
      sessionSecret: v.SESSION_SECRET,
      trustPrivateProxy: v.TRUST_PROXY === 'private',
    },
    ownerEmail: v.OWNER_EMAIL,
    data: { dir: v.DATA_DIR, databaseUrl: v.DATABASE_URL },
    notify: {
      flowUrls: v.NOTIFY_FLOW_URLS ?? [],
      flowSecret: v.NOTIFY_FLOW_SECRET ?? null,
      adminChatId: v.NOTIFY_ADMIN_CHAT_ID ?? null,
    },
    devClockStart: v.DEV_CLOCK_START ?? null,
    clickUp: { archiveToken: v.CLICKUP_ARCHIVE_TOKEN ?? null },
    timesheet:
      v.TIMESHEET_FLOW_URL === undefined || v.TIMESHEET_FLOW_SECRET === undefined
        ? null
        : { flowUrl: v.TIMESHEET_FLOW_URL, flowSecret: v.TIMESHEET_FLOW_SECRET },
    lateReminder:
      v.LATE_REMINDER_FLOW_URL === undefined || v.LATE_REMINDER_FLOW_SECRET === undefined
        ? null
        : { flowUrl: v.LATE_REMINDER_FLOW_URL, flowSecret: v.LATE_REMINDER_FLOW_SECRET },
    mcp: { enabled: v.MCP_ENABLED === 'true' },
  };
}
