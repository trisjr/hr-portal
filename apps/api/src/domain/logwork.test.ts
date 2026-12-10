import { describe, expect, it } from 'vitest';
import type { DailyLogwork } from '../shared/ports/logwork.js';
import type { LogworkStatusInput } from '../shared/ports/attendance-rules.js';
import { employee, leave, request } from './fixtures.js';
import { logworkStatusOf } from './logwork.js';

const daily = (status: DailyLogwork['status']): DailyLogwork => ({ status, lines: [] });

const status = (overrides: Partial<LogworkStatusInput> = {}) =>
  logworkStatusOf({ employee: employee(), daily: daily('LOGGED'), leaves: [], requests: [], ...overrides });

describe('logworkStatusOf', () => {
  it('R38 Không áp dụng', () => {
    expect(status({ employee: employee({ logworkRequired: false }) })).toBe('NOT_REQUIRED');
    expect(status({ leaves: [leave('FULL_DAY', 'P')] })).toBe('NOT_REQUIRED');
    expect(status({ leaves: [leave('MORNING', 'P'), leave('AFTERNOON', 'Ô')] })).toBe('NOT_REQUIRED');
    expect(status({ leaves: [leave('MORNING', 'P')] })).toBe('LOGGED');
  });

  it('R38 Đã giải trình', () => {
    expect(status({ daily: daily('MISSING'), requests: [request('NO_LOGWORK', 'ACCEPTED')] })).toBe('EXPLAINED');
    expect(status({ daily: daily('MISSING'), requests: [request('NO_LOGWORK', 'REJECTED')] })).toBe('MISSING');
  });

  it('ngày thiếu logwork bị Reject giữ Không dù sau đó có dòng (#61)', () => {
    expect(status({ daily: daily('LOGGED'), requests: [request('NO_LOGWORK', 'REJECTED')] })).toBe('MISSING');
  });

  it('R38 theo dòng logwork', () => {
    expect(status({ daily: daily('LOGGED') })).toBe('LOGGED');
    expect(status({ daily: daily('MISSING') })).toBe('MISSING');
  });
});
