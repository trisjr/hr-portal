import type { UnitDto } from '@hr-portal/contract';
import { Building2Icon, LockIcon, PencilIcon, PlusIcon, SaveIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api } from '@/api';
import { FormField } from '@/components/FormField';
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
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { EMPLOYEES_FORBIDDEN } from './Employees';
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
        <Badge variant="warning">{heads.length === 0 ? 'No Head' : `${heads.length} Heads`}</Badge>
        {heads.length > 0 && <span>{heads.join(', ')}</span>}
      </span>
    );
  }
  return heads[0] ?? '—';
}

type UnitTarget = { kind: 'add' } | { kind: 'rename'; unit: UnitDto };

/** Lỗi 400 về Folder ClickUp (ADR 0005); các lỗi khác (tên rỗng, trùng) thuộc ô tên. */
const isFolderError = (message: string) => /^(The ClickUp|ClickUp|Could not check ClickUp) /.test(message);

/**
 * Dialog thêm Unit hoặc đổi tên một Unit. Lỗi 400 của server (tên rỗng hoặc trùng) hiện dưới ô tên và ô nhận focus;
 * đã gõ tên thì bấm ra ngoài hay Esc không đóng (DESIGN.md "Dialog"). Server bật bản lưu ClickUp (`clickUpArchive`)
 * thì có thêm ô Folder ClickUp, để trống là Unit không có Folder; lỗi Folder hiện dưới ô đó.
 */
function UnitDialog({
  target,
  clickUpArchive,
  onClose,
  onSaved,
}: {
  target: UnitTarget | null;
  clickUpArchive: boolean;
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
    const start = target.kind === 'rename' ? { name: target.unit.name, folder: target.unit.clickUpFolderId ?? '' } : { name: '', folder: '' };
    setShown(target);
    setInitial(start);
    setName(start.name);
    setFolder(start.folder);
    setServerError(null);
  }
  const renaming = shown?.kind === 'rename' ? shown.unit : null;
  const dirty = name !== initial.name || folder !== initial.folder;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || shown === null) return;
    setServerError(null);
    setBusy(true);
    // Server chưa bật bản lưu ClickUp thì không gửi Folder.
    const body = clickUpArchive ? { name, clickUpFolderId: folder } : { name };
    const request =
      renaming === null
        ? api.post<UnitDto>(API, body)
        : api.put<UnitDto>(`${API}/${encodeURIComponent(renaming.id)}`, body);
    request
      .then(
        (saved) => {
          toast.success(
            renaming === null ? `Added ${saved.name}.` : clickUpArchive ? `Saved ${saved.name}.` : `Renamed to ${saved.name}.`,
          );
          onSaved();
          onClose();
        },
        (err: unknown) => {
          const message = messageOf(err);
          const onFolder = clickUpArchive && isFolderError(message);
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
          <DialogTitle>{renaming === null ? 'Add Unit' : 'Rename Unit'}</DialogTitle>
          <DialogDescription>
            {renaming === null
              ? 'Employees can be assigned to the new Unit right away.'
              : 'The new name shows everywhere, including past reports and the timesheet export.'}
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
          {clickUpArchive && (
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
              {renaming === null ? <PlusIcon aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
              {renaming === null ? 'Add Unit' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Container hẹp (bảng xếp chồng): nút icon thành nút viền có chữ, cao 44px, chia đều hàng (DESIGN.md "Bảng dày kiểu bảng event"). */
const STACK_ICON_ACTION =
  '@max-[36rem]:h-11 @max-[36rem]:w-auto @max-[36rem]:flex-1 @max-[36rem]:border @max-[36rem]:border-input @max-[36rem]:px-3';

/**
 * Trạng thái Unit là công tắc: bật là Active, tắt là ngừng dùng, ghi ngay. Server từ chối ngừng dùng Unit còn nhân
 * viên Active, nên công tắc khóa sẵn và nói lý do, đừng để bấm rồi mới báo lỗi.
 */
function UnitStatus({ unit: u, busy, onToggle }: { unit: UnitDto; busy: boolean; onToggle: () => void }) {
  const locked = u.active && u.activeMembers > 0;
  const lockReason = `Has ${u.activeMembers} active ${u.activeMembers === 1 ? 'member' : 'members'}. Move or deactivate them first.`;
  const lockId = `unit-${u.id}-lock`;

  return (
    <div className="flex flex-col gap-1 @max-[36rem]:items-end">
      {/* Công tắc disabled không nhận hover; title đặt ở label bọc ngoài để chuột vẫn thấy lý do. */}
      <label
        className={cn('inline-flex items-center gap-2.5 @max-[36rem]:min-h-11', !locked && 'cursor-pointer')}
        title={locked ? lockReason : undefined}
      >
        <Switch
          checked={u.active}
          // Chỉ khóa theo quy tắc mới disabled (nhìn như bị khóa); đang ghi thì chặn bấm thêm nhưng không đổi giao diện.
          disabled={locked}
          aria-label={`Active: ${u.name}`}
          aria-describedby={locked ? lockId : undefined}
          onCheckedChange={() => {
            if (!busy) onToggle();
          }}
        />
        <span aria-hidden="true" className={cn('text-sm', u.active ? 'text-foreground' : 'text-muted-foreground')}>
          {u.active ? 'Active' : 'Inactive'}
        </span>
        {locked && <LockIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
      </label>
      {locked && (
        // Màn hình cảm ứng không có hover: dạng xếp chồng ghi lý do ngay dưới công tắc. Trình đọc màn hình đọc qua aria-describedby.
        <p id={lockId} className="hidden text-xs text-muted-foreground @max-[36rem]:block @max-[36rem]:text-right">
          {lockReason}
        </p>
      )}
    </div>
  );
}

/** Thao tác của một dòng Unit: đổi tên, xóa (chỉ Unit chưa từng dùng). */
function UnitActions({ unit: u, busy, onRename, onDelete }: { unit: UnitDto; busy: boolean; onRename: () => void; onDelete: () => void }) {
  return (
    <div className="flex justify-end gap-1 @max-[36rem]:w-full @max-[36rem]:gap-2">
      <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Rename ${u.name}`} disabled={busy} onClick={onRename}>
        <PencilIcon aria-hidden="true" />
        <span className="hidden @max-[36rem]:inline">Rename</span>
      </Button>
      {/* Unit đã có nhân viên hoặc chấm công chỉ ngừng dùng được, không xóa (ADR 0004). */}
      {u.used ? (
        // Giữ chỗ nút xóa để bút chì thẳng cột giữa các dòng.
        <span aria-hidden="true" className="size-9 shrink-0 @max-[36rem]:hidden" />
      ) : (
        <Button variant="ghost" size="icon" className={STACK_ICON_ACTION} aria-label={`Delete ${u.name}`} disabled={busy} onClick={onDelete}>
          <Trash2Icon aria-hidden="true" />
          <span className="hidden @max-[36rem]:inline">Delete</span>
        </Button>
      )}
    </div>
  );
}

function UnitsContent() {
  const clickUpArchive = useMe().clickUpArchive === true;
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
            columns={clickUpArchive ? ['Name', 'Head', 'Active members', 'ClickUp Folder', 'Status', ''] : ['Name', 'Head', 'Active members', 'Status', '']}
            rowHeader
            stack
            rows={state.data.map((u) => [
              // Ô tiêu đề dòng mang label-caps của TableHead; tên Unit là tên, không in hoa (Selective Caps Rule).
              <span className="font-sans text-sm font-medium tracking-normal whitespace-normal normal-case">{u.name}</span>,
              <HeadCell unit={u} />,
              String(u.activeMembers),
              ...(clickUpArchive
                ? [u.clickUpFolderId ?? <span className="text-muted-foreground">Not set</span>]
                : []),
              <UnitStatus unit={u} busy={busy} onToggle={() => toggle(u)} />,
              <UnitActions unit={u} busy={busy} onRename={() => setDialog({ kind: 'rename', unit: u })} onDelete={() => setDeleting(u)} />,
            ])}
          />
        ))}
      <UnitDialog target={dialog} clickUpArchive={clickUpArchive} onClose={() => setDialog(null)} onSaved={refresh} />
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
  if (!me.isOwner && me.employee?.role !== 'Admin') return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <UnitsContent />;
}
