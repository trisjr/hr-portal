import type { ActionRequestDto, ActionResultDto, ViewDto } from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import CheckCircle2Icon from '~icons/solar/check-circle-linear';
import ExternalLinkIcon from '~icons/solar/square-arrow-right-up-linear';
import FileSpreadsheetIcon from '~icons/solar/file-spreadsheet-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatTime } from '@/lib/format';
import { useAction } from '@/lib/use-action';
import { cn } from '@/lib/utils';
import { ApprovalCard } from './view-cards/ApprovalCard';
import { CheckInCard, CheckOutCard, punchTitle } from './view-cards/PunchCards';
import type { Act } from './view-cards/shared';

export interface ViewCardProps {
  view: ViewDto;
  /** Giữ tương thích hợp đồng với SSR (SPA cập nhật tại chỗ không chuyển trang). */
  returnTo: string;
  /** Gọi sau mỗi lượt gửi thành công (`view` hoặc `message`). */
  onResult: (result: ActionResultDto) => void;
  /** Gọi khi lượt gửi báo lỗi (server có thể đã ghi một phần nên trang cần refresh). */
  onError?: () => void;
  /** Thẻ chấm công dựng như một mốc trong panel ca của trang Hôm nay. */
  inPanel?: boolean;
}

/** Trạng thái `decided` của thẻ đơn; thẻ khác hoặc đơn chưa quyết thì `null`. */
const decidedState = (view: ViewDto) =>
  view.kind === 'approval' && view.view.state.kind === 'decided' ? view.view.state : null;
const isRetry = (view: ViewDto) => decidedState(view)?.retry === true;

/** Toast sau khi bấm mốc nói rõ mốc và giờ đã ghi; thao tác khác thì câu chung. */
function successText(verb: ActionRequestDto['verb'], view: ViewDto): string {
  if (verb === 'punch' && (view.kind === 'checkIn' || view.kind === 'checkOut') && view.view.state.kind === 'done') {
    const at = 'inAt' in view.view.state ? view.view.state.inAt : view.view.state.outAt;
    return `${punchTitle(view.kind, view.view.shift)} recorded at ${formatTime(at)}.`;
  }
  return 'Status updated.';
}

/**
 * Dựng một `ViewDto`. Gửi `POST /api/actions` rồi cập nhật thẻ bằng `view` trả về (hoặc hiện `message`),
 * đồng thời thông báo nhẹ qua toast (trong panel ca, lời báo và lỗi chỉ hiện tại chỗ, không lặp ở toast).
 * Khi `view` prop đổi từ ngoài, dữ liệu mới thay cho bản giữ tạm.
 */
export function ViewCard({ view, onResult, onError, inPanel = false }: ViewCardProps) {
  const [kept, setKept] = useState<{ from: ViewDto; view: ViewDto } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [punched, setPunched] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const action = useAction();

  // Cờ `retry` chỉ có trong kết quả POST: đơn vẫn đã quyết thì giữ bản có nút thử lại dù `view` đổi từ ngoài (tải lại
  // ngầm do tín hiệu dội về từ chính lượt quyết, về trước hoặc sau kết quả POST).
  const keepRetry = kept !== null && isRetry(kept.view) && decidedState(view) !== null;
  const shown = kept !== null && (kept.from === view || keepRetry) ? kept.view : view;

  const act: Act = {
    busy: action.busy,
    run: (key, payload) => {
      const sent = action.run(key, payload);
      if (sent === null) return;
      setError(null);
      setMessage(null);
      setPunched(payload.verb === 'punch');
      void sent.then((result) => {
        if (result.kind === 'error') {
          setError(result.text);
          if (!inPanel) toast.error(result.text);
          onError?.();
          return;
        }
        if (result.kind === 'view') {
          setKept({ from: view, view: result.view });
          toast.success(successText(payload.verb, result.view));
          // Nút vừa bấm biến mất: giữ focus ở mốc này thay vì rơi về đầu trang, trừ khi người dùng đã sang chỗ khác.
          const active = document.activeElement;
          if (active === null || active === document.body || active.matches(':disabled')) root.current?.focus({ preventScroll: true });
        } else {
          setMessage(result.text);
          if (!inPanel) toast.info(result.text);
        }
        onResult(result);
      });
    },
  };

  const feedback = (
    <>
      {message !== null && (
        <Alert variant="info" role="status">
          <InfoIcon aria-hidden="true" />
          <AlertDescription>
            <p>{message}</p>
          </AlertDescription>
        </Alert>
      )}
      {error !== null && (
        <Alert variant="destructive">
          <AlertCircleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
  // Thẻ Check-out có form logwork dài dưới nút: lời báo của lượt bấm mốc nằm trong thẻ, ngay dưới nút.
  const inside = punched && shown.kind === 'checkOut';

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={cn(
        'flex flex-col gap-2.5',
        // `w-auto` thay `w-full` của Alert, không thì cộng lề ngang sẽ tràn khỏi panel.
        inPanel && 'gap-0 focus-visible:-outline-offset-2 *:data-[slot=alert]:mx-3.5 *:data-[slot=alert]:mb-3 *:data-[slot=alert]:w-auto',
      )}
    >
      <Body view={shown} act={act} inPanel={inPanel} feedback={inside ? feedback : null} />
      {!inside && feedback}
    </div>
  );
}

function Body({ view, act, inPanel, feedback }: { view: ViewDto; act: Act; inPanel: boolean; feedback: ReactNode }) {
  switch (view.kind) {
    case 'checkIn':
      return <CheckInCard view={view.view} act={act} inPanel={inPanel} />;
    case 'checkOut':
      return <CheckOutCard view={view.view} act={act} inPanel={inPanel} feedback={feedback} />;
    case 'notice':
      return (
        <Card className="gap-3 border-success-border/70 bg-success-soft/25 py-5 shadow-2xs">
          <CardHeader className="flex flex-row items-center gap-2.5 px-5">
            <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden="true" />
            <CardTitle className="text-base">
              <h2>{view.title}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-5 text-sm text-foreground">
            {view.lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </CardContent>
        </Card>
      );
    case 'exportReady':
      return (
        <Card className="gap-4 border-success-border bg-success-soft/35 py-5 shadow-2xs">
          <CardHeader className="flex flex-row items-start gap-3 px-5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-success-border bg-card text-success">
              <FileSpreadsheetIcon className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="text-base text-success-soft-foreground">Timesheet is ready</CardTitle>
              <CardDescription className="text-xs text-success-soft-foreground/80">
                The monthly Excel timesheet for {view.month} has been exported successfully.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="px-5">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <a href={view.url} target="_blank" rel="noreferrer">
                Open timesheet for {view.month}
                <ExternalLinkIcon className="size-4" aria-hidden="true" />
              </a>
            </Button>
          </CardContent>
        </Card>
      );
    case 'approval':
      return <ApprovalCard view={view.view} act={act} />;
  }
}
