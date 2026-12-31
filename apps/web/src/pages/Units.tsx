import { EMPLOYEES_FORBIDDEN } from '@hr-portal/contract';
import type { AdminClickUpSyncDto, ClickUpSyncOutcomeDto, EmployeeDto, UnitDto } from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import Building2Icon from '~icons/solar/buildings-2-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import RefreshCwIcon from '~icons/solar/refresh-linear';
import SaveIcon from '~icons/solar/diskette-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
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
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isoWeekOf, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

const API = '/api/units';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Head của Unit, suy ra từ nhân viên role Head (chỉ hiển thị; đổi ở trang Nhân viên). Unit cần Head (`needsHead`) mà
 * không đúng 1 Head thì cảnh báo, như lỗi dữ liệu `UNIT_HEAD_COUNT` của báo cáo Admin.
 */
function HeadCell({ unit }: { unit: UnitDto }) {
  const { heads, needsHead } = unit;
  if (needsHead && heads.length !== 1) {
    return (
      <span className="flex flex-wrap items-center gap-2 @max-[36rem]:justify-end @max-[36rem]:text-right">
        {heads.length > 0 && <span>{heads.join(', ')}</span>}
        <Badge variant="warning">{heads.length === 0 ? 'No Head' : `${heads.length} Heads`}</Badge>
      </span>
    );
  }
  return heads[0] ?? <span className="text-muted-foreground">—</span>;
}

type UnitTarget = { kind: 'add' } | { kind: 'edit'; unit: UnitDto };

/** Server bật bản lưu ClickUp thì dialog sửa được cả Folder, nên không còn là "Rename". */
const editLabelOf = (clickUpArchiveEnabled: boolean) => (clickUpArchiveEnabled ? 'Edit' : 'Rename');

/**
 * Dialog thêm Unit hoặc đổi tên một Unit. Lỗi 400 của server (tên rỗng hoặc trùng) hiện dưới ô tên và ô nhận focus;
 * đã gõ tên thì bấm ra ngoài hay Esc không đóng (DESIGN.md "Dialog"). Server bật bản lưu ClickUp (`clickUpArchiveEnabled`)
 * thì có thêm ô Folder ClickUp, để trống là Unit không có Folder; lỗi Folder hiện dưới ô đó.
 */
function UnitDialog({
  target,
  clickUpArchiveEnabled,
  onClose,
  onSaved,
}: {
  target: UnitTarget | null;
  clickUpArchiveEnabled: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Giữ target vừa mở để nội dung không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [initial, setInitial] = useState({ name: '', folder: '' });
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [serverError, setServerError] = useState<{ folder: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  if (target !== null && target !== shown) {
    const start = target.kind === 'edit' ? { name: target.unit.name, folder: target.unit.clickUpFolderId ?? '' } : { name: '', folder: '' };
    setShown(target);
    setInitial(start);
    setName(start.name);
    setFolder(start.folder);
    setServerError(null);
  }
  const editing = shown?.kind === 'edit' ? shown.unit : null;
  const dirty = name !== initial.name || folder !== initial.folder;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || shown === null) return;
    setServerError(null);
    setBusy(true);
    // Server chưa bật bản lưu ClickUp thì không gửi Folder.
    const body = clickUpArchiveEnabled ? { name, clickUpFolderId: folder } : { name };
    const request =
      editing === null
        ? api.post<UnitDto>(API, body)
        : api.put<UnitDto>(`${API}/${encodeURIComponent(editing.id)}`, body);
    request
      .then(
        (saved) => {
          toast.success(
            editing === null ? `Added ${saved.name}.` : clickUpArchiveEnabled ? `Saved ${saved.name}.` : `Renamed to ${saved.name}.`,
          );
          onSaved();
          onClose();
        },
        (err: unknown) => {
          const message = messageOf(err);
          // Lỗi 400 về Folder ClickUp (ADR 0005) có `field`; các lỗi khác (tên rỗng, trùng) thuộc ô tên.
          const onFolder = clickUpArchiveEnabled && err instanceof ApiHttpError && err.field === 'clickUpFolderId';
          setServerError({ folder: onFolder, message });
          (onFolder ? folderRef : inputRef).current?.focus();
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{editing === null ? 'Add Unit' : `${editLabelOf(clickUpArchiveEnabled)} Unit`}</DialogTitle>
          <DialogDescription>
            {editing === null
              ? 'Employees can be assigned to the new Unit right away.'
              : 'A new name shows everywhere, including past reports and the timesheet export.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField label="Unit name" required error={serverError?.folder === false ? serverError.message : null}>
            <Input
              ref={inputRef}
              value={name}
              placeholder="E.g. Ocean, Pixel"
              onChange={(e) => {
                setName(e.target.value);
                setServerError(null);
              }}
            />
          </FormField>
          {clickUpArchiveEnabled && (
            <FormField
              label="ClickUp Folder id"
              hint="Where this Unit's logwork archive goes. The last number in the Folder URL (…/v/o/f/<id>). Leave empty for none."
              error={serverError?.folder === true ? serverError.message : null}
            >
              <Input
                ref={folderRef}
                value={folder}
                inputMode="numeric"
                placeholder="E.g. 901813005462"
                onChange={(e) => {
                  setFolder(e.target.value);
                  setServerError(null);
                }}
              />
            </FormField>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {editing === null ? <PlusIcon aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
              {editing === null ? 'Add Unit' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Radix Select không nhận value rỗng, nên "mọi người" dùng giá trị này và không gửi `personnelId`. */
const EVERYONE = '__everyone__';

const OUTCOME: Record<ClickUpSyncOutcomeDto, { label: string; variant: 'success' | 'destructive' | 'warning' }> = {
  synced: { label: 'Synced', variant: 'success' },
  failed: { label: 'Failed', variant: 'destructive' },
  noFolder: { label: 'No ClickUp Folder', variant: 'warning' },
};

/** Kết quả Admin sync: mỗi người một dòng, kèm lỗi và link các task của tuần. */
function SyncResults({ result }: { result: AdminClickUpSyncDto }) {
  return (
    <ul aria-label="Sync results" className="flex flex-col divide-y rounded-md border text-sm">
      {result.people.map((p) => (
        <li key={p.personnelId} className="flex flex-col gap-1 px-3 py-2">
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium">{p.fullName}</span>
            <Badge variant={OUTCOME[p.outcome].variant}>{OUTCOME[p.outcome].label}</Badge>
          </span>
          {p.error !== null && <span className="text-destructive-soft-foreground">{p.error}</span>}
          {p.tasks.length > 0 && (
            <span className="flex flex-wrap gap-x-3">
              {p.tasks.map((t) => (
                <a key={t.project} href={t.url} target="_blank" rel="noreferrer" className="text-info underline-offset-4 hover:underline">
                  {t.project}
                </a>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Form Admin sync ClickUp một tuần cho Unit (ADR 0005): cả Unit hoặc một người trong Unit. Server chỉ sync người đã bật
 * Sync ClickUp và từ chối người chưa bật, nên danh sách người ở đây là mọi người của Unit. Chỉ dựng khi dialog mở, nên
 * danh sách nhân viên chỉ tải lúc đó.
 */
function SyncForm({ unit, onClose }: { unit: UnitDto; onClose: () => void }) {
  const employees = useApi<EmployeeDto[]>('/api/employees');
  const [week, setWeek] = useState(() => isoWeekOf(todayVn()));
  const [person, setPerson] = useState(EVERYONE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AdminClickUpSyncDto | null>(null);
  const personFieldId = useId();
  const people = employees.state.status === 'ready' ? employees.state.data.filter((e) => e.unit?.id === unit.id) : [];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const body = person === EVERYONE ? { unitId: unit.id, week } : { unitId: unit.id, week, personnelId: person };
    api
      .post<AdminClickUpSyncDto>('/api/admin/clickup-sync', body)
      .then(setResult, (err: unknown) => setError(messageOf(err)))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormField label="Week" required hint="ISO week, e.g. 2026-W50.">
        <Input value={week} placeholder="E.g. 2026-W50" onChange={(e) => setWeek(e.target.value)} />
      </FormField>
      <FormField label="Person" hint="Only people who turned Sync ClickUp on are synced.">
        <Select value={person} onValueChange={setPerson} disabled={employees.state.status !== 'ready'} {...{ id: personFieldId }}>
          <SelectTrigger id={personFieldId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYONE}>Everyone with Sync ClickUp on</SelectItem>
            {people.map((p) => (
              <SelectItem key={p.personnelId} value={p.personnelId}>
                {p.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {error !== null && (
        <Alert variant="destructive" role="alert">
          <AlertCircleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      {result !== null && <SyncResults result={result} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button type="submit" loading={busy}>
          <RefreshCwIcon aria-hidden="true" />
          Sync
        </Button>
      </DialogFooter>
    </form>
  );
}

function SyncDialog({ unit, onClose }: { unit: UnitDto | null; onClose: () => void }) {
  // Giữ Unit vừa mở để tiêu đề không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(unit);
  if (unit !== null && unit !== shown) setShown(unit);
  return (
    <Dialog open={unit !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{`Sync ${shown?.name ?? ''} to ClickUp`}</DialogTitle>
          <DialogDescription>Writes one week of logwork to this Unit&apos;s ClickUp Folder, for everyone or one person.</DialogDescription>
        </DialogHeader>
        {shown !== null && <SyncForm unit={shown} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Container hẹp (bảng xếp chồng): nút icon thành nút viền có chữ, cao 44px, chia đều hàng (DESIGN.md "Bảng dày kiểu bảng event"). */
export const STACK_ICON_ACTION =
  '@max-[36rem]:h-11 @max-[36rem]:w-auto @max-[36rem]:flex-1 @max-[36rem]:border @max-[36rem]:border-input @max-[36rem]:px-3';

/**
 * Trạng thái Unit là công tắc, ghi ngay. Server từ chối ngừng dùng Unit còn nhân viên Active, nên Unit đó không có công
 * tắc mà có icon khóa kèm lý do: công tắc trong bảng nghĩa là bấm được (DESIGN.md "Form field").
 */
function UnitStatus({ unit: u, busy, onToggle }: { unit: UnitDto; busy: boolean; onToggle: () => void }) {
  if (u.active && u.activeMembers > 0) {
    const reason = `Move or deactivate ${u.activeMembers} ${u.activeMembers === 1 ? 'member' : 'members'} first.`;
    const reasonId = `unit-${u.id}-lock`;
    return (
      <div className="flex flex-col gap-0.5 @max-[36rem]:items-end">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* Là button để bàn phím tới được và mở tooltip; bấm không làm gì. Lề âm để icon thẳng mép với công tắc. */}
            <button
              type="button"
              aria-label={`Active, locked: ${u.name}`}
              aria-describedby={reasonId}
              className="-ml-1 flex size-6 cursor-default items-center justify-center rounded-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring @max-[36rem]:-mr-1 @max-[36rem]:ml-0"
            >
              <LockIcon aria-hidden="true" className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">Active. {reason}</TooltipContent>
        </Tooltip>
        {/* Màn hình cảm ứng không có hover: dạng xếp chồng ghi lý do ngay bên dưới. */}
        <p id={reasonId} className="hidden text-xs text-muted-foreground @max-[36rem]:block">
          {reason}
        </p>
      </div>
    );
  }

  return (
    // Label bọc ngoài để vùng chạm cao 44px ở dạng xếp chồng.
    <label className="inline-flex cursor-pointer items-center @max-[36rem]:min-h-11">
      <Switch
        checked={u.active}
        aria-label={`Active: ${u.name}`}
        onCheckedChange={() => {
          // Đang ghi thì chặn bấm thêm nhưng không đổi giao diện.
          if (!busy) onToggle();
        }}
      />
    </label>
  );
}

/** Thao tác của một dòng Unit: sync ClickUp (chỉ khi có `onSync`), xóa (chỉ Unit chưa từng dùng), sửa. */
function UnitActions({
  unit: u,
  busy,
  editLabel,
  onSync,
  onEdit,
  onDelete,
}: {
  unit: UnitDto;
  busy: boolean;
  editLabel: string;
  onSync: (() => void) | null;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex justify-end gap-1 @max-[36rem]:w-full @max-[36rem]:gap-2">
      {onSync !== null && (
        <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Sync ${u.name} to ClickUp`} onClick={onSync}>
          <RefreshCwIcon aria-hidden="true" />
          <span className="hidden @max-[36rem]:inline">Sync</span>
        </Button>
      )}
      {/* Unit đã có nhân viên hoặc chấm công chỉ ngừng dùng được, không xóa (ADR 0004). */}
      {!u.used && (
        <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Delete ${u.name}`} disabled={busy} onClick={onDelete}>
          <Trash2Icon aria-hidden="true" />
          <span className="hidden @max-[36rem]:inline">Delete</span>
        </Button>
      )}
      {/* Dòng nào cũng có nút sửa: đứng cuối để thẳng cột ở mép phải. */}
      <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`${editLabel} ${u.name}`} disabled={busy} onClick={onEdit}>
        <PencilIcon aria-hidden="true" />
        <span className="hidden @max-[36rem]:inline">{editLabel}</span>
      </Button>
    </div>
  );
}

function UnitsContent() {
  const me = useMe();
  const clickUpArchiveEnabled = me.clickUpArchiveEnabled === true;
  // Sync ClickUp gọi `/api/admin/*`, nên cần quyền Admin.
  const canSync = clickUpArchiveEnabled && me.can.adminRights;
  const [syncing, setSyncing] = useState<UnitDto | null>(null);
  const { state, retry, refresh } = useApi<UnitDto[]>(API);
  const [dialog, setDialog] = useState<UnitTarget | null>(null);
  const [deleting, setDeleting] = useState<UnitDto | null>(null);
  const [busy, setBusy] = useState(false);

  /** Ngừng dùng, dùng lại, xóa: ghi ngay, lỗi thì báo toast; xong luôn tải lại danh sách. */
  const write = (request: () => Promise<unknown>, success: string) => {
    setBusy(true);
    request()
      .then(
        () => toast.success(success),
        (err: unknown) => toast.error(messageOf(err)),
      )
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };

  const toggle = (u: UnitDto) =>
    write(() => api.put(`${API}/${encodeURIComponent(u.id)}`, { active: !u.active }), `${u.active ? 'Deactivated' : 'Reactivated'} ${u.name}.`);

  const remove = (u: UnitDto) => write(() => api.delete(`${API}/${encodeURIComponent(u.id)}`), `Deleted ${u.name}.`);

  return (
    <section>
      <PageHeader
        title="Units"
        badge={state.status === 'ready' ? <Badge variant="secondary">{state.data.filter((u) => u.active).length} active</Badge> : undefined}
        description="Units that employees can be assigned to. Inactive Units cannot be assigned to anyone new."
        actions={
          <Button className="max-md:h-11" onClick={() => setDialog({ kind: 'add' })}>
            <PlusIcon aria-hidden="true" />
            Add Unit
          </Button>
        }
      />
      {state.status === 'loading' && <LoadingState variant="table" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' &&
        (state.data.length === 0 ? (
          <EmptyState title="No Units yet" icon={<Building2Icon className="size-5" aria-hidden="true" />}>
            Add a Unit so employees can be assigned to it.
          </EmptyState>
        ) : (
          <DataTable
            caption="Unit list"
            columns={clickUpArchiveEnabled ? ['Name', 'Head', 'Active members', 'ClickUp Folder', 'Status', ''] : ['Name', 'Head', 'Active members', 'Status', '']}
            rowHeader
            stack
            numericColumns={[2]}
            // Dạng xếp chồng: tên Unit là tiêu đề của khối, đứng trái và bỏ nhãn "Name".
            className="@max-[36rem]:[&_tbody_th]:before:content-none!"
            rows={state.data.map((u) => [
              // Ô tiêu đề dòng mang label-caps của TableHead; tên Unit là tên, không in hoa (Selective Caps Rule).
              <span className="font-sans text-sm font-medium tracking-normal whitespace-normal normal-case @max-[36rem]:text-left @max-[36rem]:font-display @max-[36rem]:text-base @max-[36rem]:font-semibold">
                {u.name}
              </span>,
              <HeadCell unit={u} />,
              <span className={cn(u.activeMembers === 0 && 'text-muted-foreground')}>{u.activeMembers}</span>,
              ...(clickUpArchiveEnabled
                ? [
                    u.clickUpFolderId === null ? (
                      <span className="text-muted-foreground">Not set</span>
                    ) : (
                      <span className="font-mono text-[13px]">{u.clickUpFolderId}</span>
                    ),
                  ]
                : []),
              <UnitStatus unit={u} busy={busy} onToggle={() => toggle(u)} />,
              <UnitActions
                unit={u}
                busy={busy}
                editLabel={editLabelOf(clickUpArchiveEnabled)}
                onSync={canSync && u.clickUpFolderId !== null ? () => setSyncing(u) : null}
                onEdit={() => setDialog({ kind: 'edit', unit: u })}
                onDelete={() => setDeleting(u)}
              />,
            ])}
          />
        ))}
      <UnitDialog target={dialog} clickUpArchiveEnabled={clickUpArchiveEnabled} onClose={() => setDialog(null)} onSaved={refresh} />
      <SyncDialog unit={syncing} onClose={() => setSyncing(null)} />
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Delete ${deleting?.name ?? ''}?`}</AlertDialogTitle>
            <AlertDialogDescription>This Unit has never been used. Deleting it removes it from the list for good.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting !== null) remove(deleting);
                setDeleting(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export function UnitsPage() {
  const me = useMe();
  if (!me.can.manageHrData) return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <UnitsContent />;
}
