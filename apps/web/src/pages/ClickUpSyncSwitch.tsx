import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import { useId, useState } from 'react';

import { api } from '@/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { lastSyncText } from '@/lib/clickup-sync';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

/**
 * Nội dung mục ClickUp của trang Settings: công tắc Sync ClickUp của người xem (ADR 0005), khóa kèm lý do khi không có
 * Unit hay Folder. Bật thì server sync luôn tuần hiện tại và kết quả lượt đó hiện dưới công tắc; sync lỗi công tắc vẫn bật.
 * Kết quả sync cũ không hiện ở đây, chúng nằm ở từng tuần trên trang Logwork.
 */
export function ClickUpSyncSwitch() {
  const { state, retry } = useApi<ClickUpSyncWeekDto>('/api/clickup-sync');
  // Bản trả về của lượt bật, tắt gần nhất từ lúc mở trang.
  const [saved, setSaved] = useState<ClickUpSyncWeekDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();

  if (state.status === 'loading') return <LoadingState variant="text" lines={2} />;
  if (state.status === 'error') {
    return (
      <ErrorState title="Unable to load ClickUp sync" onRetry={retry}>
        {state.error.message}
      </ErrorState>
    );
  }
  const data = saved ?? state.data;

  const toggle = (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    api.put<ClickUpSyncWeekDto>('/api/clickup-sync', { enabled }).then(
      (next) => {
        setBusy(false);
        setSaved(next);
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };
  const blocked = data.blockedReason !== null;
  // Bị chặn (không có Unit hay Folder) chỉ cấm bật; người đang bật vẫn tắt được.
  const locked = blocked && !data.enabled;

  return (
    <div className="rounded-md border bg-card text-sm">
      <div className="px-3.5 py-2">
        <div className="flex items-center justify-between gap-3">
          <p className="font-medium">Sync to ClickUp</p>
          {/* Công tắc disabled không nhận hover; title đặt ở label bọc ngoài để chuột vẫn thấy lý do. */}
          <label
            className={cn('inline-flex min-h-11 shrink-0 items-center gap-2.5 md:min-h-8', !locked && 'cursor-pointer')}
            title={locked ? (data.blockedReason ?? undefined) : undefined}
          >
            <Switch
              checked={data.enabled}
              disabled={locked}
              aria-label="Sync to ClickUp"
              aria-describedby={blocked ? reasonId : undefined}
              onCheckedChange={toggle}
            />
            <span aria-hidden="true" className={data.enabled ? 'text-foreground' : 'text-muted-foreground'}>
              {data.enabled ? 'On' : 'Off'}
            </span>
            {locked && <LockIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
          </label>
        </div>
        {blocked && (
          <p id={reasonId} className="mb-1 text-xs text-muted-foreground">
            {data.blockedReason}
          </p>
        )}
      </div>
      <div role="status">
        {busy ? (
          <p className="border-t px-3.5 py-2.5 text-muted-foreground">Saving…</p>
        ) : (
          saved?.enabled === true && (
            <div className="flex flex-col gap-1.5 border-t px-3.5 py-2.5">
              <p className={saved.lastSync?.outcome === 'failed' ? 'text-destructive' : 'text-subtle-foreground'}>{lastSyncText(saved)}</p>
              {saved.lastSync?.error != null && <p className="text-destructive [overflow-wrap:anywhere]">{saved.lastSync.error}</p>}
            </div>
          )
        )}
      </div>
      {error !== null && (
        <Alert variant="destructive" role="alert" className="mx-3.5 mb-3 w-auto">
          <AlertCircleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
