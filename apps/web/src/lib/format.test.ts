import { expect, test } from 'vitest';
import { formatShortDay, linkLabel } from './format';

test('formatShortDay: thứ viết tắt kèm ngày/tháng, thiếu hoặc sai thì "—"', () => {
  expect(formatShortDay('2027-01-04')).toBe('Mon 04/01');
  expect(formatShortDay(null)).toBe('—');
  expect(formatShortDay('04/01')).toBe('—');
});

test.each([
  ['https://github.com/trisjr/hr-portal/pull/171', 'PR #171'],
  ['https://github.com/trisjr/hr-portal/pull/171/files', 'PR #171'],
  ['https://github.com/trisjr/hr-portal/issues/159', 'Issue #159'],
  ['https://github.com/trisjr/hr-portal/issues/159#issuecomment-1', 'Issue #159'],
  ['https://github.com/trisjr/hr-portal/discussions/12', 'Discussion #12'],
  ['https://github.com/trisjr/hr-portal/commit/070e3e0a1b2c3d4e5f', 'Commit 070e3e0'],
  ['https://github.com/trisjr/hr-portal/actions/runs/19912345678/job/48017258288', 'Job #48017258288'],
  ['https://github.com/trisjr/hr-portal/actions/runs/19912345678', 'Run #19912345678'],
  ['https://github.com/trisjr/hr-portal', 'github.com/trisjr/hr-portal'],
  ['https://code.visualstudio.com/docs/copilot/mcp-configuration', 'code.visualstudio.com/…/mcp-configuration'],
  ['khong-phai-url', 'khong-phai-url'],
])('linkLabel(%s) = %s (#70)', (url, label) => {
  expect(linkLabel(url)).toBe(label);
});
