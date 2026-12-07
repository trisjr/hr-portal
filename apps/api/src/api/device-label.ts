export const UNKNOWN_DEVICE_LABEL = 'Unknown device';

// Thứ tự quan trọng: Android trước Linux (UA Android có chữ Linux).
const OS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/Linux|X11/, 'Linux'],
];

// Thứ tự quan trọng: Teams và Edge cũng chứa chữ Chrome, Chrome cũng chứa chữ Safari.
const BROWSER: [RegExp, string][] = [
  [/Teams\//, 'Teams'],
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

/** Nhãn ngắn dễ đọc cho Thiết bị bấm, ví dụ "iPhone · Safari"; không nhận ra thì "Unknown device". */
export function deviceLabel(userAgent: string | null): string {
  if (userAgent === null) return UNKNOWN_DEVICE_LABEL;
  const os = OS.find(([re]) => re.test(userAgent))?.[1];
  const browser = BROWSER.find(([re]) => re.test(userAgent))?.[1];
  return os && browser ? `${os} · ${browser}` : UNKNOWN_DEVICE_LABEL;
}
