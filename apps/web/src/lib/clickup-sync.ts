import type { ClickUpSyncWeekDto } from '@hr-portal/contract';

import { formatDateTime } from './format';

/** Kết quả lần Sync ClickUp gần nhất của tuần, một câu. */
export function lastSyncText(s: ClickUpSyncWeekDto): string {
  const last = s.lastSync;
  if (last === null) return 'Never synced.';
  const at = formatDateTime(last.at);
  switch (last.outcome) {
    case 'synced':
      return `Synced ${s.week} on ${at}.`;
    case 'failed':
      return `Sync failed on ${at}.`;
    case 'noFolder':
      return `Not synced on ${at}: your Unit has no ClickUp Folder.`;
  }
}
