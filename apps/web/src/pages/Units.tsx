import type { UnitDto } from '@hr-portal/contract';
import { Building2Icon, PencilIcon, PlusIcon, SaveIcon, Trash2Icon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api } from '@/api';
import { FormField } from '@/components/FormField';
import { Alert, AlertTitle } from '@/components/ui/alert';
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
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useApi } from '@/lib/use-api';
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
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant="warning">{heads.length === 0 ? 'No Head' : `${heads.length} Heads`}</Badge>
        {heads.length > 0 && <span>{heads.join(', ')}</span>}
      </span>
    );
  }
  return heads[0] ?? '—';
}

/** Form thêm một Unit theo tên; lỗi 400 của server (tên rỗng hoặc trùng) hiện ngay trên form. */
function AddUnitForm({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setServerError(null);
    setBusy(true);
    api
      .post<UnitDto>(API, { name })
      .then(
        (saved) => {
          toast.success(`Added ${saved.name}.`);
          setName('');
          onSaved();
        },
        (err: unknown) => setServerError(messageOf(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} noValidate className="mb-6 flex max-w-md flex-col gap-4">
      {serverError !== null && (
        <Alert variant="destructive">
          <AlertTitle>{serverError}</AlertTitle>
        </Alert>
      )}
      <FormField label="Unit name">
        <Input
          value={name}
          placeholder="E.g. Ocean, Pixel"
          onChange={(e) => {
            setName(e.target.value);
            setServerError(null);
          }}
        />
      </FormField>
      <div>
        <Button type="submit" loading={busy}>
          <PlusIcon aria-hidden="true" />
          Add Unit
        </Button>
      </div>
    </form>
  );
}

/** Dialog đổi tên một Unit; lỗi 400 của server (tên rỗng hoặc trùng) hiện trong dialog. */
function RenameDialog({ target, onClose, onSaved }: { target: UnitDto | null; onClose: () => void; onSaved: () => void }) {
  // Giữ Unit vừa mở để nội dung không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [name, setName] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (target !== null && target !== shown) {
    setShown(target);
    setName(target.name);
    setServerError(null);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || shown === null) return;
    setServerError(null);
    setBusy(true);
    api
      .put<UnitDto>(`${API}/${encodeURIComponent(shown.id)}`, { name })
      .then(
        (saved) => {
          toast.success(`Renamed to ${saved.name}.`);
          onSaved();
          onClose();
        },
        (err: unknown) => setServerError(messageOf(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename Unit</DialogTitle>
          <DialogDescription>The new name shows everywhere, including past reports and the timesheet export.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {serverError !== null && (
            <Alert variant="destructive">
              <AlertTitle>{serverError}</AlertTitle>
            </Alert>
          )}
          <FormField label="Name">
            <Input
              value={name}
              placeholder="Enter unit name"
              onChange={(e) => {
                setName(e.target.value);
                setServerError(null);
              }}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <SaveIcon aria-hidden="true" />
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UnitsContent() {
  const { state, retry, refresh } = useApi<UnitDto[]>(API);
  const [renaming, setRenaming] = useState<UnitDto | null>(null);
  const [deleting, setDeleting] = useState<UnitDto | null>(null);
  const [busy, setBusy] = useState(false);

  /** Ngừng dùng, dùng lại, xóa: ghi ngay, lỗi (vd Unit còn nhân viên Active) thì báo toast; xong luôn tải lại danh sách. */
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
      />
      <AddUnitForm onSaved={refresh} />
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
            columns={['Name', 'Head', 'Active members', 'Status', '']}
            rowHeader
            stack
            rows={state.data.map((u) => [
              u.name,
              <HeadCell unit={u} />,
              String(u.activeMembers),
              u.active ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Inactive</Badge>,
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" aria-label={`Rename ${u.name}`} disabled={busy} onClick={() => setRenaming(u)}>
                  <PencilIcon aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => toggle(u)}>
                  <span aria-hidden="true">{u.active ? 'Deactivate' : 'Reactivate'}</span>
                  <span className="sr-only">{`${u.active ? 'Deactivate' : 'Reactivate'} ${u.name}`}</span>
                </Button>
                {/* Unit đã có nhân viên hoặc chấm công chỉ ngừng dùng được, không xóa (ADR 0004). */}
                {!u.used && (
                  <Button variant="ghost" size="icon" aria-label={`Delete ${u.name}`} disabled={busy} onClick={() => setDeleting(u)}>
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                )}
              </div>,
            ])}
          />
        ))}
      <RenameDialog target={renaming} onClose={() => setRenaming(null)} onSaved={refresh} />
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
