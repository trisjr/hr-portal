import type { DailyLogwork, LogworkSource } from '../shared/ports/logwork.js';
import type { LogworkEntryRepo } from '../shared/ports/repos.js';

/** Logwork của một ngày là các dòng nhập trên site (ADR 0003): `LOGGED` khi có dòng, `MISSING` khi không. */
export function createLogworkSource(entries: Pick<LogworkEntryRepo, 'listDay'>): LogworkSource {
  return {
    async getDailyLogwork(employee, date): Promise<DailyLogwork> {
      const lines = (await entries.listDay(employee.personnelId, date)).map(({ addedAt, category, content, links }) => ({
        addedAt,
        category,
        content,
        links,
      }));
      return { status: lines.length > 0 ? 'LOGGED' : 'MISSING', lines };
    },
  };
}
