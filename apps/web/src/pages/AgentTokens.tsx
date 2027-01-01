import {
  PERSONAL_ACCESS_TOKEN_LIFETIMES as LIFETIMES,
  type PersonalAccessTokenCreatedDto,
  type PersonalAccessTokenDto,
} from '@hr-portal/contract';
import CopyIcon from '~icons/solar/copy-linear';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import KeyRoundIcon from '~icons/solar/key-minimalistic-linear';
import PlusIcon from '~icons/solar/add-linear';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { dayCount, formatDateTime, formatDayMonthYear, formatTime, plural, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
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
        {/* `after:` nới vùng chạm lên 44px mà nút vẫn cao 32px. */}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="after:absolute after:inset-x-0 after:-inset-y-1.5"
          aria-label={`Copy ${label}`}
          onClick={() => void copyText(value, label)}
        >
          <CopyIcon aria-hidden="true" />
          Copy
        </Button>
      </div>
      {multiline ? (
        <Textarea readOnly aria-label={label} value={value} rows={value.split('\n').length} className="resize-none font-mono text-xs" />
      ) : (
        <Input readOnly aria-label={label} value={value} className="font-mono text-xs" />
      )}
      {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Khung ba phần của dialog token, dùng cho cả bước nhập và bước hiện secret. */
const HEADER = 'pt-6 pr-14 pb-4 pl-6';
const BODY = 'flex flex-col gap-4 px-6 pb-6';
const FOOTER = 'sticky bottom-0 border-t bg-popover px-6 py-4';

/** Đưa focus (và cuộn) tới phần tử vừa hiện; hàm cố định nên React chỉ gọi một lần mỗi lần dựng. */
const focusOnMount = (el: HTMLElement | null) => el?.focus();

/** Lỗi của một lượt ghi, kèm hàm chạy lại. */
type Failure = { title: string; message: string; retry: () => void };

/** Một quyền chọn lúc tạo token: nhãn, giải thích và công tắc. Cả hàng là nhãn nên chạm vào đâu cũng bật tắt được. */
function PermissionSwitch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2.5">
      <span className="flex flex-col gap-0.5">
        <span id={id} className="text-sm font-medium">
          {label}
        </span>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      </span>
      <Switch aria-labelledby={id} aria-describedby={`${id}-hint`} checked={checked} onCheckedChange={onChange} />
    </label>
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
  const fixedId = useId();
  const unnamed = name.trim() === '';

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
  // Đã nhập gì đó, hay secret đang hiện (đóng là mất hẳn): bấm ra ngoài hoặc Esc không đóng, chỉ nút trong dialog đóng.
  const keepOpen = (e: Event) => {
    if (created !== null || !unnamed || canSendMessages || canManageHolidays || canManageProjects) e.preventDefault();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        // Chân dính đáy như dialog form dài khác (DESIGN.md "Dialog"): Create và Done luôn thấy trên điện thoại thấp.
        className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] gap-0 overflow-y-auto p-0 sm:max-w-xl"
        onInteractOutside={keepOpen}
        onEscapeKeyDown={keepOpen}
      >
        {created === null ? (
          <form aria-label="Create token" onSubmit={submit}>
            <DialogHeader className={HEADER}>
              <DialogTitle>Create token</DialogTitle>
              <DialogDescription>Your AI agent uses this token to read and write your own logwork.</DialogDescription>
            </DialogHeader>
            <div className={BODY}>
              {failure !== null && (
                <div ref={focusOnMount} tabIndex={-1} className="rounded-md outline-none">
                  <ErrorState title={failure.title} onRetry={failure.retry} className="py-4">
                    {failure.message}
                  </ErrorState>
                </div>
              )}
              <FormField label="Name" required hint="For example Claude Code laptop.">
                <Input value={name} maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <span id={lifetimeId} className="text-sm font-medium">
                  Lasts
                </span>
                <div role="group" aria-labelledby={lifetimeId} className="grid grid-cols-3 gap-1.5 sm:max-w-80">
                  {LIFETIMES.map((n) => (
                    <Button
                      key={n}
                      type="button"
                      variant="outline"
                      className="h-11 px-2 md:h-9 aria-pressed:border-primary-edge aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
                      aria-pressed={n === days}
                      onClick={() => setDays(n)}
                    >
                      {n} days
                    </Button>
                  ))}
                </div>
              </div>
              <FieldSet className="gap-0" aria-describedby={fixedId}>
                <FieldLegend variant="label" className="mb-0.5">
                  Also allow
                </FieldLegend>
                <p id={fixedId} className="text-xs text-muted-foreground">
                  You cannot change these after the token is created.
                </p>
                <div className="mt-2 divide-y border-t">
                  <PermissionSwitch
                    label="Send Teams messages"
                    hint="To colleagues and project chats. Every message carries your name."
                    checked={canSendMessages}
                    onChange={setCanSendMessages}
                  />
                  {me.can.manageHrData && (
                    <PermissionSwitch
                      label="Manage holidays"
                      hint="Add, rename and delete holidays and swap workdays for the whole company."
                      checked={canManageHolidays}
                      onChange={setCanManageHolidays}
                    />
                  )}
                  {me.can.adminRights && (
                    <PermissionSwitch
                      label="Manage logwork projects"
                      hint="List, add and change logwork projects for the whole company."
                      checked={canManageProjects}
                      onChange={setCanManageProjects}
                    />
                  )}
                </div>
              </FieldSet>
            </div>
            <DialogFooter className={FOOTER}>
              <Button type="button" variant="ghost" className="h-11 md:h-9" onClick={onClose}>
                Cancel
              </Button>
              {/* Chưa có tên thì là nút viền: amber chỉ cho thứ bấm được. */}
              <Button type="submit" variant={unnamed ? 'outline' : 'default'} className="h-11 md:h-9" disabled={unnamed} loading={busy}>
                Create
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <DialogHeader className={HEADER}>
              <DialogTitle>Token created</DialogTitle>
              <DialogDescription>Connect your AI agent with one of the settings below.</DialogDescription>
            </DialogHeader>
            <div className={BODY}>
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
            <DialogFooter className={FOOTER}>
              <Button type="button" className="h-11 md:h-9" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Token làm được gì, một dòng chữ. Mọi token đều ghi được logwork, nên token không có quyền thêm vẫn nói rõ giới hạn của nó. */
function accessOf(token: PersonalAccessTokenDto): string {
  const access = ['Logwork'];
  if (token.canSendMessages) access.push('messages');
  if (token.canManageHolidays) access.push('holidays');
  if (token.canManageProjects) access.push('projects');
  return access.length === 1 ? 'Logwork only' : access.join(', ');
}

/** Lần dùng gần nhất: dùng hôm nay thì chỉ ghi giờ. */
function LastUsed({ at }: { at: string | null }) {
  if (at === null) return <span>Never used</span>;
  const today = todayVn(new Date(at)) === todayVn();
  return (
    <span>
      Last used {today && 'today '}
      <time dateTime={at}>{today ? formatTime(at) : formatDateTime(at)}</time>
    </span>
  );
}

/** Còn từ ngần này ngày trở xuống thì hạn chuyển thành cảnh báo: đủ một tuần làm việc để tạo token thay. */
const EXPIRY_WARNING_DAYS = 7;

/** Hạn của token: số ngày còn lại, kèm ngày hết hạn khi panel đủ rộng. Sắp hết hạn thì thành cảnh báo, vì hết hạn là agent ngừng chạy. */
function Expiry({ token: { expired, expiresAt } }: { token: PersonalAccessTokenDto }) {
  const date = <time dateTime={expiresAt}>{formatDayMonthYear(expiresAt)}</time>;
  if (expired) return <span>Expired {date}</span>;
  const days = dayCount(todayVn(), todayVn(new Date(expiresAt))) - 1;
  const soon = days <= EXPIRY_WARNING_DAYS;
  return (
    <span className={cn(soon && 'flex items-center gap-1 text-warning')}>
      {soon && <AlertTriangleIcon aria-hidden="true" className="size-3.5 shrink-0" />}
      {days > 0 ? (
        <span>
          Expires in {plural(days, 'day')}
          <span className="hidden @xl:inline">, {date}</span>
        </span>
      ) : (
        <span>
          Expires today at <time dateTime={expiresAt}>{formatTime(expiresAt)}</time>
        </span>
      )}
    </span>
  );
}

/**
 * Một token: tên (kèm badge khi hết hạn) và nút Revoke ở hàng đầu, rồi quyền, rồi lần dùng gần nhất và hạn. Ngày tạo ít cần
 * nhất nên chỉ hiện khi panel đủ rộng. Lề âm của nút giữ vùng chạm 44px mà hàng tên không cao thêm.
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
    <li className="px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="text-[0.9375rem] leading-snug [overflow-wrap:anywhere]">{token.name}</h4>
          {token.expired && <Badge variant="destructive">Expired</Badge>}
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="-my-3 -mr-3 h-11 text-label md:-my-1.5 md:h-8"
          disabled={busy}
          loading={revoking}
          aria-label={`Revoke ${token.name}`}
          onClick={onRevoke}
        >
          Revoke
        </Button>
      </div>
      <p className="mt-0.5 text-sm">{accessOf(token)}</p>
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground [&_time]:text-[0.93em]">
        <LastUsed at={token.lastUsedAt} />
        <Expiry token={token} />
        <span className="hidden @xl:inline">
          Created <time dateTime={token.createdAt}>{formatDayMonthYear(token.createdAt)}</time>
        </span>
      </p>
    </li>
  );
}

/**
 * Nội dung mục AI agents của trang Settings (ADR 0010, ADR 0013): mọi người `Active` tạo, xem và thu hồi Token cá nhân để
 * agent AI của mình ghi logwork qua `/mcp`. Đang tải thì hiện skeleton; tải, tạo hay thu hồi lỗi thì báo lỗi kèm nút Retry.
 */
export function AgentTokens() {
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

  // Nút amber duy nhất của trang: trạng thái trống và danh sách không bao giờ hiện cùng lúc.
  const createButton = (
    <Button size="sm" className="h-11 md:h-8" onClick={() => setCreating(true)}>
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
        <EmptyState title="No tokens yet" icon={<KeyRoundIcon className="size-5" aria-hidden="true" />} action={createButton}>
          Create a token, then paste the setup we show you into Claude Code or VS Code.
        </EmptyState>
      )}
      {state.status === 'ready' && state.data.length > 0 && (
        <>
          <section className="@container rounded-md border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3.5 py-2.5">
              <h3 className="label-caps text-label">
                Your tokens{' '}
                <span className="text-muted-foreground">
                  <span aria-hidden="true">· </span>
                  {state.data.length}
                </span>
              </h3>
              {createButton}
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
            A token is shown only once, when you create it. Create a new one to connect another agent or to replace one that is about to
            expire.
          </p>
        </>
      )}
      {failure !== null && (
        <ErrorState title={failure.title} onRetry={failure.retry}>
          {failure.message}
        </ErrorState>
      )}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Revoke ${confirming?.name ?? ''}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.expired === true
                ? 'This token has already expired. Revoking it removes it from your list.'
                : 'The AI agent using this token will stop working immediately. To reconnect it, create a new token.'}
            </AlertDialogDescription>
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
