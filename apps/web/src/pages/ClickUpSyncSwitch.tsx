import type { ClickUpSyncWeekDto } from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import { useId, useState } from 'react';

import { api } from '@/api';
import { ClickUpSyncResult } from '@/components/ClickUpSyncResult';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useApi } from '@/lib/use-api';

/**
 * Nội dung mục ClickUp của trang Settings: công tắc Sync ClickUp của người xem (ADR 0005), thay bằng icon khóa kèm lý do
 * khi không có Unit hay Folder. Bật thì server sync luôn tuần hiện tại và kết quả lượt đó hiện dưới công tắc; sync lỗi công tắc vẫn bật.
 * Kết quả sync cũ không hiện ở đây, chúng nằm ở từng tuần trên trang Logwork.
 */
export function ClickUpSyncSwitch() {
  const { state, retry } = useApi<ClickUpSyncWeekDto>('/api/clickup-sync');
  // Trạng thái server trả sau lượt bật, tắt gần nhất từ lúc mở trang.
  const [saved, setSaved] = useState<ClickUpSyncWeekDto | null>(null);
  // Kết quả lượt sync do chính lượt bật vừa rồi chạy.
  const [result, setResult] = useState<ClickUpSyncWeekDto | null>(null);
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

  const toggle = async (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await api.put<ClickUpSyncWeekDto>('/api/clickup-sync', { enabled });
      setSaved(next);
      if (next.enabled) setResult(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // Server lưu cờ trước khi sync, nên lượt ghi lỗi vẫn có thể đã lưu: đọc lại. Đọc cũng lỗi thì giữ trạng thái trước.
      const current = await api.get<ClickUpSyncWeekDto>('/api/clickup-sync').catch(() => null);
      if (current !== null) setSaved(current);
    }
    setBusy(false);
  };
  const blocked = data.blockedReason !== null;
  // Bị chặn (không có Unit hay Folder) chỉ cấm bật; người đang bật vẫn tắt được.
  const locked = blocked && !data.enabled;

  return (
    <div className="rounded-md border bg-card text-sm">
      <div className="px-3.5 py-2">
        <div className="flex items-center justify-between gap-3">
          <p className="font-medium">Sync to ClickUp</p>
          {locked ? (
            <div className="flex min-h-11 shrink-0 items-center gap-2.5 md:min-h-8">
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* Là button để bàn phím tới được và mở tooltip; bấm không làm gì (như `UnitStatus` ở trang Units). */}
                  <button
                    type="button"
                    aria-label="Off, locked: Sync to ClickUp"
                    aria-describedby={reasonId}
                    className="flex size-6 cursor-default items-center justify-center rounded-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <LockIcon aria-hidden="true" className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" collisionPadding={16} className="max-w-[min(26rem,calc(100vw-2rem))]">
                  Off. {data.blockedReason}
                </TooltipContent>
              </Tooltip>
              <span aria-hidden="true" className="text-muted-foreground">
                Off
              </span>
            </div>
          ) : (
            <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 md:min-h-8">
              <Switch
                checked={data.enabled}
                aria-label="Sync to ClickUp"
                aria-describedby={blocked ? reasonId : undefined}
                onCheckedChange={(enabled) => void toggle(enabled)}
              />
              <span aria-hidden="true" className={data.enabled ? 'text-foreground' : 'text-muted-foreground'}>
                {data.enabled ? 'On' : 'Off'}
              </span>
            </label>
          )}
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
          result !== null && (
            <div className="flex flex-col gap-1.5 border-t px-3.5 py-2.5">
              <ClickUpSyncResult sync={result} />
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
