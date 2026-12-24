import { expect, test } from 'vitest';
import { parseLocalDate, parseLocalTime } from '../time.js';
import { testConfig } from './config.js';

test('testConfig() không truyền gì: Config development đủ trường, ca mặc định 08:00–12:00, 13:30–17:30, tính năng phụ tắt', () => {
  const config = testConfig();

  expect(config.appEnv).toBe('development');
  expect(config.shifts).toEqual({
    morning: { start: parseLocalTime('08:00'), end: parseLocalTime('12:00') },
    afternoon: { start: parseLocalTime('13:30'), end: parseLocalTime('17:30') },
    onTimeWindowMinutes: 15,
    checkInOpensBeforeMinutes: 15,
  });
  expect(config.checkOutReminderDelayMinutes).toBe(5);
  expect(config.site.baseUrl).toBe('https://hr.example.com');
  expect(config.site.sessionSecret.length).toBeGreaterThanOrEqual(32);
  expect(config.devClockStart).toBeNull();
  expect(config.clickUp).toEqual({ archiveToken: null });
  expect(config.timesheet).toBeNull();
  expect(config.mcp).toEqual({ enabled: false });
});

test('testConfig(overrides) đè từng phần, giữ nguyên phần còn lại', () => {
  const timesheet = { flowUrl: 'https://flow.example.com/ts', flowSecret: 'ts-secret' };
  const config = testConfig({ goLiveDate: parseLocalDate('2026-12-08'), ownerEmail: 'owner@tenomad.test', timesheet });

  expect(config.goLiveDate).toBe(parseLocalDate('2026-12-08'));
  expect(config.ownerEmail).toBe('owner@tenomad.test');
  expect(config.timesheet).toEqual(timesheet);
  expect(config.site).toEqual(testConfig().site);
  expect(testConfig({ timesheet }).timesheet).not.toBeNull();
  expect(testConfig({ timesheet: null }).timesheet).toBeNull();
});
