import {
  PERSONAL_ACCESS_TOKEN_LIFETIMES as LIFETIMES,
  type PersonalAccessTokenCreatedDto,
  type PersonalAccessTokenDto,
} from '@hr-portal/contract';
import BotIcon from '~icons/solar/bot-linear';
import CopyIcon from '~icons/solar/copy-linear';
import KeyRoundIcon from '~icons/solar/key-minimalistic-linear';
import PlusIcon from '~icons/solar/add-linear';
import UnlinkIcon from '~icons/solar/unlink-linear';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime, formatDayMonthYear } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';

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

/** Một quyền chọn lúc tạo token: nhãn, giải thích và công tắc. */
function PermissionSwitch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      <Switch id={id} aria-describedby={`${id}-hint`} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/**
 * Dialog tạo token: tên, hạn, quyền gửi Tin agent, quyền quản lý Ngày lễ (ADR 0020, chỉ hiện với người có `manageHrData`) và
 * quyền quản lý Dự án logwork (ADR 0021, chỉ hiện với người có `adminRights`), đều mặc định tắt, rồi hiện secret một lần cùng
 * cấu hình cho Claude Code và VS Code. Dialog chỉ dựng khi mở, nên đóng là mất secret: không có đường nào lấy lại.
 */
function CreateTokenDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [days, setDays] = useState<(typeof LIFETIMES)[number]>(LIFETIMES[0]);
  const me = useMe();
  const [canSendMessages, setCanSendMessages] = useState(false);
  const [canManageHolidays, setCanManageHolidays] = useState(false);
  const [canManageProjects, setCanManageProjects] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [created, setCreated] = useState<PersonalAccessTokenCreatedDto | null>(null);
  const lifetimeId = useId();

  const create = () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    const body = { name: name.trim(), days, canSendMessages, canManageHolidays, canManageProjects };
    api.post<PersonalAccessTokenCreatedDto>('/api/personal-tokens', body).then(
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
              <PermissionSwitch
                label="Send Teams messages"
                hint="Lets the agent message colleagues and project chats. Every message carries your name. You cannot change this later."
                checked={canSendMessages}
                onChange={setCanSendMessages}
              />
              {me.can.manageHrData && (
                <PermissionSwitch
                  label="Manage holidays"
                  hint="Lets the agent add, rename and delete holidays and swap workdays for the whole company. You cannot change this later."
                  checked={canManageHolidays}
                  onChange={setCanManageHolidays}
                />
              )}
              {me.can.adminRights && (
                <PermissionSwitch
                  label="Manage logwork projects"
                  hint="Lets the agent list, add and change logwork projects for the whole company. You cannot change this later."
                  checked={canManageProjects}
                  onChange={setCanManageProjects}
                />
              )}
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

/**
 * Một token: tên (kèm badge khi hết hạn), dòng ngày xếp theo việc cần biết trước (lần dùng gần nhất, hạn, ngày tạo), nút icon
 * Revoke ở cột phải. Lưới hai cột giữ nút cùng một chỗ ở mọi dòng, dù dòng ngày dài hay ngắn.
 */
function TokenRow({
  token,
  busy,
  revoking,
  onRevoke,
}: {
  token: PersonalAccessTokenDto;
  busy: boolean;
  revoking: boolean;
  onRevoke: () => void;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3.5 py-3">
      <p className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-medium [overflow-wrap:anywhere]">{token.name}</span>
        {token.expired && <Badge variant="destructive">Expired</Badge>}
        {token.canSendMessages && <Badge variant="secondary">Can send messages</Badge>}
        {token.canManageHolidays && <Badge variant="secondary">Can manage holidays</Badge>}
        {token.canManageProjects && <Badge variant="secondary">Can manage projects</Badge>}
      </p>
      <p className="col-start-1 row-start-2 flex flex-col gap-x-4 gap-y-0.5 text-xs text-muted-foreground @xl:flex-row @xl:flex-wrap [&_time]:text-[0.93em]">
        {token.lastUsedAt === null ? (
          <span>Never used</span>
        ) : (
          <span>
            Last used <time dateTime={token.lastUsedAt}>{formatDateTime(token.lastUsedAt)}</time>
          </span>
        )}
        <span>
          {token.expired ? 'Expired' : 'Expires'} <time dateTime={token.expiresAt}>{formatDayMonthYear(token.expiresAt)}</time>
        </span>
        <span>
          Created <time dateTime={token.createdAt}>{formatDayMonthYear(token.createdAt)}</time>
        </span>
      </p>
      <Button
        size="icon"
        variant="ghost"
        className="col-start-2 row-span-2 row-start-1 size-11 md:size-9"
        disabled={busy}
        loading={revoking}
        aria-label={`Revoke ${token.name}`}
        title="Revoke"
        onClick={onRevoke}
      >
        <UnlinkIcon aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * Nội dung dialog "Connect an AI agent" của trang Logwork (ADR 0010, ADR 0013): mọi người `Active` tạo, xem và thu hồi Token cá
 * nhân để agent AI của mình ghi logwork qua `/mcp`. Chỉ dựng khi dialog mở, nên danh sách token chỉ tải lúc đó. Đang tải thì
 * hiện skeleton; tải, tạo hay thu hồi lỗi thì báo lỗi kèm nút Retry.
 */
function AgentTokens() {
  const { state, retry, refresh } = useApi<PersonalAccessTokenDto[]>('/api/personal-tokens');
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  // Token đang chờ xác nhận thu hồi; giữ lại sau khi đóng để tiêu đề không nháy trống trong lúc hộp thoại mờ dần.
  const [confirming, setConfirming] = useState<PersonalAccessTokenDto | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const revoke = (token: PersonalAccessTokenDto) => {
    if (revoking !== null) return;
    setRevoking(token.id);
    setFailure(null);
    api.delete(`/api/personal-tokens/${encodeURIComponent(token.id)}`).then(
      () => {
        setRevoking(null);
        toast.success(`Revoked ${token.name}.`);
        refresh();
      },
      (e: unknown) => {
        setRevoking(null);
        setFailure({ title: 'Unable to revoke token', message: e instanceof Error ? e.message : String(e), retry: () => revoke(token) });
      },
    );
  };

  // Nút amber duy nhất của dialog: trạng thái trống và danh sách không bao giờ hiện cùng lúc.
  const createButton = (className: string) => (
    <Button size="sm" className={className} onClick={() => setCreating(true)}>
      <PlusIcon aria-hidden="true" />
      Create token
    </Button>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {state.status === 'loading' && <LoadingState variant="text" lines={2} />}
      {state.status === 'error' && (
        <ErrorState title="Unable to load tokens" onRetry={retry}>
          {state.error.message}
        </ErrorState>
      )}
      {state.status === 'ready' && state.data.length === 0 && (
        <EmptyState title="No tokens yet" icon={<KeyRoundIcon className="size-5" aria-hidden="true" />} action={createButton('h-11 md:h-8')}>
          Create a token, then paste the setup we show you into Claude Code or VS Code.
        </EmptyState>
      )}
      {state.status === 'ready' && state.data.length > 0 && (
        <>
          <section className="@container rounded-md border bg-card">
            <div className="flex flex-col gap-2 px-3.5 py-2.5 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-3">
              <h3 className="label-caps text-label">
                Your tokens{' '}
                <span className="text-muted-foreground">
                  <span aria-hidden="true">· </span>
                  {state.data.length}
                </span>
              </h3>
              {createButton('h-11 w-full md:h-8 @xl:w-auto')}
            </div>
            <ul aria-label="Your tokens" className="divide-y border-t">
              {state.data.map((t) => (
                <TokenRow
                  key={t.id}
                  token={t}
                  busy={revoking !== null}
                  revoking={revoking === t.id}
                  onRevoke={() => {
                    setConfirming(t);
                    setConfirmOpen(true);
                  }}
                />
              ))}
            </ul>
          </section>
          <p className="text-xs text-muted-foreground">
            Each token is shown only once, when you create it. To connect another agent or computer, create a new token.
          </p>
        </>
      )}
      {failure !== null && (
        <ErrorState title={failure.title} onRetry={failure.retry}>
          {failure.message}
        </ErrorState>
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
    </div>
  );
}

/**
 * Nút "Connect an AI agent" trên header trang Logwork, mở dialog quản lý token. Kết nối agent là cài đặt làm một lần nên nằm
 * trong dialog, không chiếm chỗ cuối trang: tháng nhiều logwork thì không phải kéo xuống mới thấy.
 */
export function AgentButton() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="max-md:h-11">
          <BotIcon aria-hidden="true" />
          Connect an AI agent
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Connect an AI agent</DialogTitle>
          <DialogDescription>
            Let Claude Code or GitHub Copilot in VS Code read and add your logwork. Each agent connects with its own personal token.
          </DialogDescription>
        </DialogHeader>
        <AgentTokens />
      </DialogContent>
    </Dialog>
  );
}
