import { ADMIN_ONLY } from '@hr-portal/contract';
import type { LogworkProjectDto } from '@hr-portal/contract';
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
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

const API = '/api/admin/logwork-projects';
/** Khớp `MAX_PROJECT_NAME` của API. */
const MAX_NAME = 100;
/** Khớp `MAX_PROJECT_CODE` của API. */
const MAX_CODE = 20;
/** Khớp `MAX_PROJECT_DESCRIPTION` của API. */
const MAX_DESCRIPTION = 500;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Dialog thêm dự án hoặc sửa tên, mã ClickUp, mô tả, Nhóm dự án của một dự án. */
type ProjectTarget = { kind: 'add' } | { kind: 'edit'; project: LogworkProjectDto };

function ProjectDialog({ target, onClose, onSaved }: { target: ProjectTarget | null; onClose: () => void; onSaved: () => void }) {
  // Giữ target vừa mở để tiêu đề không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [chatId, setChatId] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (target !== null && target !== shown) {
    setShown(target);
    setName(target.kind === 'edit' ? target.project.name : '');
    setCode(target.kind === 'edit' ? (target.project.code ?? '') : '');
    setDescription(target.kind === 'edit' ? (target.project.description ?? '') : '');
    setChatId(target.kind === 'edit' ? (target.project.chatId ?? '') : '');
    setFieldError(null);
    setServerError(null);
  }
  const editing = shown?.kind === 'edit';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || shown === null) return;
    if (name.trim() === '') {
      setFieldError('Enter a project name.');
      return;
    }
    setServerError(null);
    setBusy(true);
    // Mã, mô tả, nhóm chat rỗng: API lưu thành không có (khi sửa là xóa).
    const body = { name: name.trim(), code: code.trim(), description: description.trim(), chatId: chatId.trim() };
    const request =
      shown.kind === 'edit'
        ? api.put<LogworkProjectDto>(`${API}/${encodeURIComponent(shown.project.id)}`, body)
        : api.post<LogworkProjectDto>(API, body);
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit project' : 'Add project'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Logwork lines already entered keep the old name.'
              : 'New projects appear at the end of the list on the Check-out logwork form.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {serverError !== null && (
            <Alert variant="destructive">
              <AlertDescription>{serverError}</AlertDescription>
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
            <Input value={code} maxLength={MAX_CODE} placeholder="E.g. GLA" onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <FormField label="Description" hint="Optional. Tells people what this project covers." counter={`${description.length}/${MAX_DESCRIPTION}`}>
            <Textarea value={description} maxLength={MAX_DESCRIPTION} rows={3} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <FormField label="Teams group chat" hint="Optional. Paste the chat link or ID. AI agents can send messages about this project there.">
            <Input value={chatId} autoComplete="off" placeholder="19:...@thread.v2" onChange={(e) => setChatId(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? <SaveIcon aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}
              {editing ? 'Save changes' : 'Save project'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProjectTable({
  projects,
  busy,
  onEdit,
  onToggle,
  onMove,
}: {
  projects: LogworkProjectDto[];
  busy: boolean;
  onEdit: (p: LogworkProjectDto) => void;
  onToggle: (p: LogworkProjectDto) => void;
  onMove: (index: number, by: -1 | 1) => void;
}) {
  return (
    <DataTable
      caption="Logwork projects"
      columns={['Name', 'Code', 'Teams chat', 'Status', '']}
      rowHeader
      stack
      rows={projects.map((p, i) => [
        <>
          {p.name}
          {p.description !== null && (
            // Một dòng, dài thì "..."; rê chuột xem đủ. Chữ đầy đủ vẫn nằm trong DOM nên trình đọc màn hình đọc hết.
            <Tooltip>
              <TooltipTrigger asChild>
                <p className="max-w-md truncate text-xs font-normal text-muted-foreground">{p.description}</p>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="max-w-sm whitespace-pre-line">
                {p.description}
              </TooltipContent>
            </Tooltip>
          )}
        </>,
        p.code ?? '',
        p.chatId === null ? '' : <Badge variant="secondary">Connected</Badge>,
        <Switch checked={p.active} disabled={busy} aria-label={`Active: ${p.name}`} onCheckedChange={() => onToggle(p)} />,
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" aria-label={`Move ${p.name} up`} disabled={busy || i === 0} onClick={() => onMove(i, -1)}>
            <ArrowUpIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Move ${p.name} down`}
            disabled={busy || i === projects.length - 1}
            onClick={() => onMove(i, 1)}
          >
            <ArrowDownIcon aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} disabled={busy} onClick={() => onEdit(p)}>
            <PencilIcon aria-hidden="true" />
          </Button>
        </div>,
      ])}
    />
  );
}

function ProjectsContent() {
  const { state, retry, refresh } = useApi<LogworkProjectDto[]>(API);
  const [dialog, setDialog] = useState<ProjectTarget | null>(null);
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

  const toggle = (p: LogworkProjectDto) =>
    write(
      () => api.put(`${API}/${encodeURIComponent(p.id)}`, { active: !p.active }),
      `${p.active ? 'Deactivated' : 'Reactivated'} ${p.name}.`,
    );

  const move = (list: LogworkProjectDto[], index: number, by: -1 | 1) => {
    const ids = list.map((p) => p.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    write(() => api.post(`${API}/reorder`, { ids }), 'Order saved.');
  };

  return (
    <section>
      <PageHeader
        title="Logwork projects"
        badge={state.status === 'ready' ? <Badge variant="secondary">{state.data.filter((p) => p.active).length} active</Badge> : undefined}
        description="Projects employees choose from when they enter logwork on the Check-out screen. Inactive projects are hidden from the form; lines already entered keep them."
        actions={
          <Button onClick={() => setDialog({ kind: 'add' })}>
            <PlusIcon aria-hidden="true" />
            Add project
          </Button>
        }
      />
      {state.status === 'loading' && <LoadingState variant="table" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' &&
        (state.data.length === 0 ? (
          <EmptyState title="No logwork projects yet" icon={<TagsIcon className="size-5" aria-hidden="true" />}>
            Add a project so employees can enter logwork on the Check-out screen.
          </EmptyState>
        ) : (
          <ProjectTable
            projects={state.data}
            busy={busy}
            onEdit={(project) => setDialog({ kind: 'edit', project })}
            onToggle={toggle}
            onMove={(i, by) => move(state.data, i, by)}
          />
        ))}
      <ProjectDialog target={dialog} onClose={() => setDialog(null)} onSaved={refresh} />
    </section>
  );
}

export function LogworkProjectsPage() {
  const me = useMe();
  if (!me.can.adminRights) return <Forbidden message={ADMIN_ONLY} />;
  return <ProjectsContent />;
}
