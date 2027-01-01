import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import type { ReactNode } from 'react';

import { formatDateTime } from '@/lib/format';

function lastSyncText(s: ClickUpSyncWeekDto): string {
  const last = s.lastSync;
  if (last === null) return 'Never synced.';
  const at = formatDateTime(last.at);
  switch (last.outcome) {
    case 'synced':
      return `Synced ${s.week.slice(5)} on ${at}.`;
    case 'failed':
      return `Sync failed on ${at}.`;
    case 'noFolder':
      return `Not synced on ${at}: your Unit has no ClickUp Folder.`;
  }
}

/**
 * Kết quả lần Sync ClickUp gần nhất của tuần: một câu, rồi lỗi nếu có. `action` đứng cạnh câu đó, căn phải: cột hẹp thì câu
 * xuống dòng, nút vẫn ở chỗ cũ.
 */
export function ClickUpSyncResult({ sync, action }: { sync: ClickUpSyncWeekDto; action?: ReactNode }) {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className={sync.lastSync?.outcome === 'failed' ? 'text-destructive' : 'text-subtle-foreground'}>{lastSyncText(sync)}</p>
        {action}
      </div>
      {sync.lastSync?.error != null && <p className="text-destructive [overflow-wrap:anywhere]">{sync.lastSync.error}</p>}
    </>
  );
}
