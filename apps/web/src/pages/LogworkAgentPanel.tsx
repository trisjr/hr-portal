import {
  PERSONAL_ACCESS_TOKEN_LIFETIMES as LIFETIMES,
  type PersonalAccessTokenCreatedDto,
  type PersonalAccessTokenDto,
} from '@hr-portal/contract';
import { CopyIcon, KeyRoundIcon, PlusIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api } from '@/api';
import { FormField } from '@/components/FormField';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';

/** Tên server trong cấu hình agent. */
const SERVER_NAME = 'hr-portal-logwork';

const mcpUrl = () => `${window.location.origin}/mcp`;

/**
 * Lệnh thêm server vào Claude Code cho cả người dùng (`--scope user`, không ghi token vào file của dự án), kèm token trong
 * header `Authorization`. `--header` đứng sau URL như ví dụ trong docs: nó nhận nhiều giá trị nên đặt trước tên sẽ nuốt luôn tên và URL.
 */
const claudeCodeCommand = (secret: string) =>
  `claude mcp add --transport http --scope user ${SERVER_NAME} ${mcpUrl()} --header "Authorization: Bearer ${secret}"`;

/** Một mục của `~/.copilot/mcp-config.json`, file cấu hình MCP gốc của Copilot (VS Code và Copilot CLI cùng đọc). */
const copilotConfig = (secret: string) =>
  JSON.stringify(
    { mcpServers: { [SERVER_NAME]: { type: 'http', url: mcpUrl(), headers: { Authorization: `Bearer ${secret}` }, tools: ['*'] } } },
    null,
    2,
  );

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error('Could not copy. Select the text and copy it by hand.');
  }
}

/** Ô chỉ đọc kèm nút Copy. */
function CopyField({ label, value, hint, multiline = false }: { label: string; value: string; hint?: string; multiline?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Button type="button" size="sm" variant="outline" aria-label={`Copy ${label}`} onClick={() => void copyText(value, label)}>
          <CopyIcon aria-hidden="true" />
          Copy
        </Button>
      </div>
      {multiline ? (
        <Textarea readOnly aria-label={label} value={value} rows={value.split('\n').length} className="font-mono text-xs" />
      ) : (
        <Input readOnly aria-label={label} value={value} className="font-mono text-xs" />
      )}
      {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Lỗi của một lượt ghi, kèm hàm chạy lại. */
type Failure = { title: string; message: string; retry: () => void };

/**
 * Dialog tạo token: tên và hạn, rồi hiện secret một lần cùng cấu hình cho Claude Code và VS Code. Dialog chỉ dựng khi mở,
 * nên đóng là mất secret: không có đường nào lấy lại.
 */
function CreateTokenDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [days, setDays] = useState<(typeof LIFETIMES)[number]>(LIFETIMES[0]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [created, setCreated] = useState<PersonalAccessTokenCreatedDto | null>(null);
  const lifetimeId = useId();

  const create = () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    api.post<PersonalAccessTokenCreatedDto>('/api/personal-tokens', { name: name.trim(), days }).then(
      (result) => {
        setBusy(false);
        setCreated(result);
        onCreated();
      },
      (e: unknown) => {
        setBusy(false);
        setFailure({ title: 'Unable to create token', message: e instanceof Error ? e.message : String(e), retry: create });
      },
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {created === null ? (
          <>
            <DialogHeader>
              <DialogTitle>Create token</DialogTitle>
              <DialogDescription>Your AI agent uses this token to read and write your own logwork.</DialogDescription>
            </DialogHeader>
            <form aria-label="Create token" onSubmit={submit} className="flex flex-col gap-4">
              <FormField label="Name" required hint="For example Claude Code laptop.">
                <Input value={name} maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <span id={lifetimeId} className="text-sm font-medium">
                  Lasts
                </span>
                <div role="group" aria-labelledby={lifetimeId} className="flex gap-1.5">
                  {LIFETIMES.map((n) => (
                    <Button
                      key={n}
                      type="button"
                      variant="outline"
                      className="aria-pressed:border-primary-edge aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
                      aria-pressed={n === days}
                      onClick={() => setDays(n)}
                    >
                      {n} days
                    </Button>
                  ))}
                </div>
              </div>
              {failure !== null && (
                <ErrorState title={failure.title} onRetry={failure.retry} className="py-4">
                  {failure.message}
                </ErrorState>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || name.trim() === ''}>
                  {busy ? 'Creating…' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Token created</DialogTitle>
              <DialogDescription>Connect your AI agent with one of the settings below.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <Alert variant="info" role="status">
                <AlertDescription>
                  <p>Copy the token now. It is shown only once and cannot be viewed again.</p>
                </AlertDescription>
              </Alert>
              <CopyField label="Token" value={created.secret} />
              <CopyField
                label="Claude Code command"
                value={claudeCodeCommand(created.secret)}
                hint="Run this command in a terminal. It adds the server for you across all your projects."
                multiline
              />
              <CopyField
                label="VS Code / Copilot entry (~/.copilot/mcp-config.json)"
                value={copilotConfig(created.secret)}
                hint="Add this to your user-level file ~/.copilot/mcp-config.json (create it if missing). VS Code and Copilot CLI both read it. Never put it in a workspace or shared file."
                multiline
              />
            </div>
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TokenRow({ token, busy, onRevoke }: { token: PersonalAccessTokenDto; busy: boolean; onRevoke: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{token.name}</p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
          <span>Created {formatDateTime(token.createdAt)}</span>
          <span>
            {token.expired ? 'Expired' : 'Expires'} {formatDateTime(token.expiresAt)}
          </span>
          <span>Last used: {token.lastUsedAt === null ? 'Never' : formatDateTime(token.lastUsedAt)}</span>
        </p>
      </div>
      <Button size="sm" variant="outline" className="h-11 md:h-8" disabled={busy} aria-label={`Revoke ${token.name}`} onClick={onRevoke}>
        Revoke
      </Button>
    </li>
  );
}

/**
 * Panel "Connect an AI agent" của trang Logwork (ADR 0010, ADR 0013): mọi người `Active` tạo, xem và thu hồi Token cá nhân để agent
 * AI của mình ghi logwork qua `/mcp`. Chỉ dựng ở trang của chính người xem khi tính năng bật. Đang tải thì hiện skeleton
 * trong khung panel; tải, tạo hay thu hồi lỗi thì báo lỗi kèm nút Retry; trang Logwork vẫn dùng được.
 */
export function AgentPanel() {
  const { state, retry, refresh } = useApi<PersonalAccessTokenDto[]>('/api/personal-tokens');
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  // Token đang chờ xác nhận thu hồi; giữ lại sau khi đóng để tiêu đề không nháy trống trong lúc hộp thoại mờ dần.
  const [confirming, setConfirming] = useState<PersonalAccessTokenDto | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const headingId = useId();

  const revoke = (token: PersonalAccessTokenDto) => {
    if (revoking !== null) return;
    setRevoking(token.id);
    setFailure(null);
    api.delete(`/api/personal-tokens/${encodeURIComponent(token.id)}`).then(
      () => {
        setRevoking(null);
        refresh();
      },
      (e: unknown) => {
        setRevoking(null);
        setFailure({ title: 'Unable to revoke token', message: e instanceof Error ? e.message : String(e), retry: () => revoke(token) });
      },
    );
  };

  const createButton = (className: string) => (
    <Button size="sm" variant="outline" className={className} onClick={() => setCreating(true)}>
      <PlusIcon aria-hidden="true" />
      Create token
    </Button>
  );

  return (
    <section aria-labelledby={headingId} className="@container mt-6 rounded-md border bg-card">
      {/* Panel hẹp dưới 36rem: nút xuống dưới chữ, tràn ngang (như `ListSection`). */}
      <div className="flex flex-col gap-2.5 px-3.5 py-3 @xl:flex-row @xl:items-start @xl:justify-between @xl:gap-4">
        <div className="min-w-0">
          <h2 id={headingId} className="label-caps text-label">
            Connect an AI agent
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Let your own AI agent, such as Claude Code or VS Code, read and add your logwork with a personal token.
          </p>
        </div>
        {state.status === 'ready' && state.data.length > 0 && <div className="shrink-0">{createButton('h-11 w-full md:h-8 @xl:w-auto')}</div>}
      </div>
      {state.status === 'loading' && (
        <div className="border-t px-3.5 py-3">
          <LoadingState variant="text" lines={2} />
        </div>
      )}
      {state.status === 'error' && (
        <div className="border-t p-3.5">
          <ErrorState title="Unable to load tokens" onRetry={retry}>
            {state.error.message}
          </ErrorState>
        </div>
      )}
      {state.status === 'ready' && state.data.length === 0 && (
        <div className="border-t p-3.5">
          <EmptyState title="No tokens yet" icon={<KeyRoundIcon className="size-5" aria-hidden="true" />} action={createButton('h-11 md:h-8')}>
            Create a token to connect your AI agent to your logwork.
          </EmptyState>
        </div>
      )}
      {state.status === 'ready' && state.data.length > 0 && (
        <ul aria-label="Your tokens" className="divide-y border-t">
          {state.data.map((t) => (
            <TokenRow key={t.id} token={t} busy={revoking !== null} onRevoke={() => {
                setConfirming(t);
                setConfirmOpen(true);
              }} />
          ))}
        </ul>
      )}
      {failure !== null && (
        <div className="border-t p-3.5">
          <ErrorState title={failure.title} onRetry={failure.retry}>
            {failure.message}
          </ErrorState>
        </div>
      )}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="bg-popover shadow-none">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">{`Revoke ${confirming?.name ?? ''}?`}</AlertDialogTitle>
            <AlertDialogDescription>The AI agent using this token will stop working immediately.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (confirming !== null) revoke(confirming);
                setConfirmOpen(false);
              }}
            >
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {creating && <CreateTokenDialog onClose={() => setCreating(false)} onCreated={refresh} />}
    </section>
  );
}
