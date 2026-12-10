import { describe, expect, it } from 'vitest';
import type { DailyLogwork } from '../shared/ports/logwork.js';
import type { LogworkStatusInput } from '../shared/ports/attendance-rules.js';
import { employee, leave, request } from './fixtures.js';
import { logworkStatusOf } from './logwork.js';

const daily = (status: DailyLogwork['status']): DailyLogwork => ({ status, lines: [] });

const status = (overrides: Partial<LogworkStatusInput> = {}) =>
  logworkStatusOf({ employee: employee(), daily: daily('Có'), leaves: [], requests: [], ...overrides });

describe('logworkStatusOf', () => {
  it('R38 Không áp dụng', () => {
    expect(status({ employee: employee({ logworkRequired: false }) })).toBe('Không áp dụng');
    expect(status({ leaves: [leave('FULL_DAY', 'P')] })).toBe('Không áp dụng');
    expect(status({ leaves: [leave('MORNING', 'P'), leave('AFTERNOON', 'Ô')] })).toBe('Không áp dụng');
    expect(status({ leaves: [leave('MORNING', 'P')] })).toBe('Có');
  });

  it('R38 Đã giải trình', () => {
    expect(status({ daily: daily('Không'), requests: [request('NO_LOGWORK', 'Đã duyệt')] })).toBe('Đã giải trình');
    expect(status({ daily: daily('Không'), requests: [request('NO_LOGWORK', 'Từ chối')] })).toBe('Không');
  });

  it('ngày thiếu logwork bị Reject giữ Không dù sau đó có dòng (#61)', () => {
    expect(status({ daily: daily('Có'), requests: [request('NO_LOGWORK', 'Từ chối')] })).toBe('Không');
  });

  it('R38 theo dòng logwork', () => {
    expect(status({ daily: daily('Có') })).toBe('Có');
    expect(status({ daily: daily('Không') })).toBe('Không');
  });
});
