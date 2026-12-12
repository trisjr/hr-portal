import type { LogworkCategoryDto } from '@hr-portal/contract';
import ArrowDownIcon from '~icons/solar/arrow-down-linear';
import ArrowUpIcon from '~icons/solar/arrow-up-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import SaveIcon from '~icons/solar/diskette-linear';
import TagsIcon from '~icons/solar/tag-linear';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api } from '@/api';
import { FormField } from '@/components/FormField';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { hasAdminRights } from '@/lib/roles';
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';
import { ADMIN_ONLY, Forbidden } from './Forbidden';

const API = '/api/admin/logwork-categories';
/** Khớp `MAX_CATEGORY_NAME` của API. */
const MAX_NAME = 100;
/** Khớp `MAX_CATEGORY_CODE` của API. */
const MAX_CODE = 20;
/** Khớp `MAX_CATEGORY_DESCRIPTION` của API. */
const MAX_DESCRIPTION = 500;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Dialog thêm hạng mục hoặc sửa tên, mã ClickUp, mô tả của một hạng mục. */
type CategoryTarget = { kind: 'add' } | { kind: 'edit'; category: LogworkCategoryDto };

function CategoryDialog({ target, onClose, onSaved }: { target: CategoryTarget | null; onClose: () => void; onSaved: () => void }) {
  // Giữ target vừa mở để tiêu đề không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (target !== null && target !== shown) {
    setShown(target);
    setName(target.kind === 'edit' ? target.category.name : '');
    setCode(target.kind === 'edit' ? (target.category.code ?? '') : '');
    setDescription(target.kind === 'edit' ? (target.category.description ?? '') : '');
    setFieldError(null);
    setServerError(null);
  }
  const editing = shown?.kind === 'edit';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || shown === null) return;
    if (name.trim() === '') {
      setFieldError('Enter a category name.');
      return;
    }
    setServerError(null);
    setBusy(true);
    // Mã, mô tả rỗng: API lưu thành không có (khi sửa là xóa).
    const body = { name: name.trim(), code: code.trim(), description: description.trim() };
    const request =
      shown.kind === 'edit'
        ? api.put<LogworkCategoryDto>(`${API}/${encodeURIComponent(shown.category.id)}`, body)
        : api.post<LogworkCategoryDto>(API, body);
    request
      .then(
        (saved) => {
          toast.success(`${editing ? 'Saved' : 'Added'} ${saved.name}.`);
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
          <DialogTitle>{editing ? 'Edit category' : 'Add category'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Logwork lines already entered keep the old name.'
              : 'New categories appear at the end of the list on the Check-out logwork form.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {serverError !== null && (
            <Alert variant="destructive">
              <AlertTitle>{serverError}</AlertTitle>
            </Alert>
          )}
          <FormField label="Name" required error={fieldError} counter={`${name.length}/${MAX_NAME}`}>
            <Input
              value={name}
              maxLength={MAX_NAME}
              placeholder="E.g. HR Portal, Internal"
              onChange={(e) => {
                setName(e.target.value);
                setFieldError(null);
              }}
            />
          </FormField>
          <FormField label="Code" hint="Optional. Replaces the name in ClickUp archive task names." counter={`${code.length}/${MAX_CODE}`}>
            <Input value={code} maxLength={MAX_CODE} placeholder="E.g. BE" onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <FormField label="Description" hint="Optional. Tells people what this category covers." counter={`${description.length}/${MAX_DESCRIPTION}`}>
            <Textarea value={description} maxLength={MAX_DESCRIPTION} rows={3} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? <SaveIcon aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}
              {editing ? 'Save changes' : 'Save category'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CategoryTable({
  categories,
  busy,
  onEdit,
  onToggle,
  onMove,
}: {
  categories: LogworkCategoryDto[];
  busy: boolean;
  onEdit: (c: LogworkCategoryDto) => void;
  onToggle: (c: LogworkCategoryDto) => void;
  onMove: (index: number, by: -1 | 1) => void;
}) {
  return (
    <DataTable
      caption="Logwork categories"
      columns={['Name', 'Code', 'Status', '']}
      rowHeader
      stack
      rows={categories.map((c, i) => [
        <>
          {c.name}
          {c.description !== null && (
            // Một dòng, dài thì "..."; rê chuột xem đủ. Chữ đầy đủ vẫn nằm trong DOM nên trình đọc màn hình đọc hết.
            <Tooltip>
              <TooltipTrigger asChild>
                <p className="max-w-md truncate text-xs font-normal text-muted-foreground">{c.description}</p>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="max-w-sm whitespace-pre-line">
                {c.description}
              </TooltipContent>
            </Tooltip>
          )}
        </>,
        c.code ?? '',
        <Switch checked={c.active} disabled={busy} aria-label={`Active: ${c.name}`} onCheckedChange={() => onToggle(c)} />,
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" aria-label={`Move ${c.name} up`} disabled={busy || i === 0} onClick={() => onMove(i, -1)}>
            <ArrowUpIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Move ${c.name} down`}
            disabled={busy || i === categories.length - 1}
            onClick={() => onMove(i, 1)}
          >
            <ArrowDownIcon aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} disabled={busy} onClick={() => onEdit(c)}>
            <PencilIcon aria-hidden="true" />
          </Button>
        </div>,
      ])}
    />
  );
}

function CategoriesContent() {
  const { state, retry, refresh } = useApi<LogworkCategoryDto[]>(API);
  const [dialog, setDialog] = useState<CategoryTarget | null>(null);
  const [busy, setBusy] = useState(false);

  /** Ngừng dùng, dùng lại, sắp xếp: ghi ngay, lỗi thì báo toast; xong luôn tải lại danh sách. */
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

  const toggle = (c: LogworkCategoryDto) =>
    write(
      () => api.put(`${API}/${encodeURIComponent(c.id)}`, { active: !c.active }),
      `${c.active ? 'Deactivated' : 'Reactivated'} ${c.name}.`,
    );

  const move = (list: LogworkCategoryDto[], index: number, by: -1 | 1) => {
    const ids = list.map((c) => c.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    write(() => api.post(`${API}/reorder`, { ids }), 'Order saved.');
  };

  return (
    <section>
      <PageHeader
        title="Logwork categories"
        badge={state.status === 'ready' ? <Badge variant="secondary">{state.data.filter((c) => c.active).length} active</Badge> : undefined}
        description="Categories employees choose from when they enter logwork on the Check-out screen. Inactive categories are hidden from the form; lines already entered keep them."
        actions={
          <Button onClick={() => setDialog({ kind: 'add' })}>
            <PlusIcon aria-hidden="true" />
            Add category
          </Button>
        }
      />
      {state.status === 'loading' && <LoadingState variant="table" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' &&
        (state.data.length === 0 ? (
          <EmptyState title="No logwork categories yet" icon={<TagsIcon className="size-5" aria-hidden="true" />}>
            Add a category so employees can enter logwork on the Check-out screen.
          </EmptyState>
        ) : (
          <CategoryTable
            categories={state.data}
            busy={busy}
            onEdit={(category) => setDialog({ kind: 'edit', category })}
            onToggle={toggle}
            onMove={(i, by) => move(state.data, i, by)}
          />
        ))}
      <CategoryDialog target={dialog} onClose={() => setDialog(null)} onSaved={refresh} />
    </section>
  );
}

export function LogworkCategoriesPage() {
  const me = useMe();
  if (!hasAdminRights(me.employee?.role)) return <Forbidden message={ADMIN_ONLY} />;
  return <CategoriesContent />;
}
