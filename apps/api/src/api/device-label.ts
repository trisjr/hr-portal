import type { PunchDeviceKindDto } from '@hr-portal/contract';

export const UNKNOWN_DEVICE_LABEL = 'Unknown device';

// Thứ tự quan trọng: Android trước Linux (UA Android có chữ Linux).
const OS: [RegExp, string, PunchDeviceKindDto][] = [
  [/iPhone/, 'iPhone', 'phone'],
  [/iPad/, 'iPad', 'tablet'],
  [/Android/, 'Android', 'phone'],
  [/Windows/, 'Windows', 'desktop'],
  [/Macintosh|Mac OS X/, 'macOS', 'desktop'],
  [/Linux|X11/, 'Linux', 'desktop'],
];

// Thứ tự quan trọng: Teams và Edge cũng chứa chữ Chrome, Chrome cũng chứa chữ Safari.
const BROWSER: [RegExp, string][] = [
  [/Teams\//, 'Teams'],
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

/** Nhãn và loại thiết bị của User-Agent; `null` khi không nhận ra cả hệ điều hành lẫn trình duyệt. */
function recognize(userAgent: string | null): { label: string; kind: PunchDeviceKindDto } | null {
  if (userAgent === null) return null;
  const os = OS.find(([re]) => re.test(userAgent));
  const browser = BROWSER.find(([re]) => re.test(userAgent))?.[1];
  return os && browser ? { label: `${os[1]} · ${browser}`, kind: os[2] } : null;
}

/** Nhãn ngắn dễ đọc cho Thiết bị bấm, ví dụ "iPhone · Safari"; không nhận ra thì "Unknown device". */
export function deviceLabel(userAgent: string | null): string {
  return recognize(userAgent)?.label ?? UNKNOWN_DEVICE_LABEL;
}

/** Thiết bị bấm rút gọn cho bảng Attendance detail: loại (điện thoại, máy tính bảng, máy tính) và nhãn; không nhận ra thì `null`. */
export const deviceSummary = recognize;
