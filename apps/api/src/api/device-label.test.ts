import { describe, expect, test } from 'vitest';

import { deviceSummary } from './device-label.js';

describe('deviceSummary: loại thiết bị cho icon trên bảng Attendance detail', () => {
  test.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'phone', 'iPhone · Safari'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'phone', 'Android · Chrome'],
    ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 'tablet', 'iPad · Safari'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'desktop', 'Windows · Chrome'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'desktop', 'macOS · Safari'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'desktop', 'Linux · Firefox'],
  ])('%s: %s', (userAgent, kind, label) => {
    expect(deviceSummary(userAgent)).toEqual({ kind, label });
  });

  test('không có User-Agent hoặc không nhận ra: null, cùng lúc nhãn là "Unknown device"', () => {
    expect(deviceSummary(null)).toBeNull();
    expect(deviceSummary('curl/8.5.0')).toBeNull();
  });
});
