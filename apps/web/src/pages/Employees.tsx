import type { EmployeeDto, EmployeeImportResultDto, EmployeeUpdateDto, NewEmployeeDto, Role, UnitDto } from '@hr-portal/contract';
import { DownloadIcon, FileUpIcon, PencilIcon, SaveIcon, UserPlusIcon, UsersIcon } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { ChoiceRow, FormField } from '@/components/FormField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, todayVn } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

/** Câu 403 của trang (khớp `EMPLOYEES_FORBIDDEN` của API). */
export const EMPLOYEES_FORBIDDEN = 'Only owner and Admin can access this page.';

const ROLES: Role[] = ['Member', 'Head', 'Admin', 'CEO'];

/** Radix Select không nhận value rỗng, nên "No Unit" dùng giá trị này và đổi lại thành '' khi gửi. */
const NO_UNIT = '__none__';

/** File mẫu: cột như `import:hr`; ô true/false nhận cả có/không/1/0, ô trống là true. */
const TEMPLATE = [
  'PersonnelID,FullName,Email,Unit,Role,AttendanceRequired,LogworkRequired,Active,StartDate,EndDate',
  'TNM001,Nguyễn Văn A,a@tenomad.vn,Ocean,Member,true,true,true,2026-01-01,',
].join('\r\n');
// BOM để Excel mở đúng tiếng Việt.
const TEMPLATE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(String.fromCharCode(0xfeff) + TEMPLATE)}`;

type ServerError = { message: string; errors: string[] };

const serverErrorOf = (err: unknown): ServerError =>
  err instanceof ApiHttpError
    ? { message: err.message, errors: err.errors.length > 1 ? err.errors : [] }
    : { message: err instanceof Error ? err.message : String(err), errors: [] };

/** Lỗi server trả: câu chính, kèm danh sách khi có nhiều lỗi. */
function ServerErrors({ message, errors }: ServerError) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{message}</AlertTitle>
      {errors.length > 0 && (
        <AlertDescription>
          <ul className="max-h-48 list-disc overflow-y-auto pl-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </AlertDescription>
      )}
    </Alert>
  );
}

type FieldErrors = Partial<Record<'personnelId' | 'fullName' | 'email' | 'startDate', string>>;

/** Dialog form của trang: thêm người mới hoặc sửa một người đã có. */
type EmployeeTarget = { kind: 'add' } | { kind: 'edit'; employee: EmployeeDto };

/** Form trống khi thêm, form điền sẵn khi sửa (trường null thành chuỗi rỗng). */
const formOf = (target: EmployeeTarget | null): NewEmployeeDto =>
  target?.kind === 'edit'
    ? {
        personnelId: target.employee.personnelId,
        fullName: target.employee.fullName,
        email: target.employee.email,
        unitId: target.employee.unit?.id ?? '',
        role: target.employee.role,
        attendanceRequired: target.employee.attendanceRequired,
        logworkRequired: target.employee.logworkRequired,
        active: target.employee.active,
        startDate: target.employee.startDate,
        endDate: target.employee.endDate ?? '',
      }
    : {
        personnelId: '',
        fullName: '',
        email: '',
        unitId: '',
        role: 'Member',
        attendanceRequired: true,
        logworkRequired: true,
        active: true,
        startDate: todayVn(),
        endDate: '',
      };

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

interface EmployeeDialogProps {
  /** `null` là dialog đóng. */
  target: EmployeeTarget | null;
  onClose: () => void;
  onSaved: () => void;
}

function EmployeeDialog({ target, onClose, onSaved }: EmployeeDialogProps) {
  // Giữ target vừa mở để tiêu đề và form không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [form, setForm] = useState(() => formOf(target));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<ServerError | null>(null);
  const [busy, setBusy] = useState(false);
  // Mỗi lần mở là một target mới: nạp lại form và xóa lỗi của lần trước.
  if (target !== null && target !== shown) {
    setShown(target);
    setForm(formOf(target));
    setFieldErrors({});
    setServerError(null);
  }
  const editing = shown?.kind === 'edit';
  const unitFieldId = useId();
  const roleFieldId = useId();
  // Chỉ Unit đang dùng được chọn; Unit hiện tại của người đang sửa (kể cả đã ngừng dùng) vẫn hiện, kể cả sau khi chọn
  // Unit khác, để chọn lại được.
  const units = useApi<UnitDto[]>('/api/units').state;
  const currentUnitId = shown?.kind === 'edit' ? shown.employee.unit?.id : undefined;
  const unitOptions = (units.status === 'ready' ? units.data : []).filter((u) => u.active || u.id === currentUnitId);

  const set = <K extends keyof NewEmployeeDto>(key: K, value: NewEmployeeDto[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found: FieldErrors = {};
    if (form.personnelId.trim() === '') found.personnelId = 'Enter an employee ID.';
    if (form.fullName.trim() === '') found.fullName = 'Enter a full name.';
    if (!/^[^\s@]+@[^\s@]+$/.test(form.email.trim())) found.email = 'Enter a valid login email.';
    if (form.startDate === '') found.startDate = 'Select a start date.';
    setFieldErrors(found);
    if (Object.keys(found).length > 0) return;
    setServerError(null);
    setBusy(true);
    const { personnelId, ...changes } = form;
    const request = editing
      ? api.put<EmployeeDto>(`/api/employees/${encodeURIComponent(personnelId)}`, changes satisfies EmployeeUpdateDto)
      : api.post<EmployeeDto>('/api/employees', form);
    request
      .then(
        (saved) => {
          toast.success(`${editing ? 'Updated' : 'Added'} ${saved.fullName} (${saved.personnelId}).`);
          onSaved();
          onClose();
        },
        (err: unknown) => setServerError(serverErrorOf(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit employee' : 'Add employee'}</DialogTitle>
          <DialogDescription>This email is used by the employee to sign in to HR Portal.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {serverError !== null && <ServerErrors {...serverError} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Employee ID"
              required
              error={fieldErrors.personnelId}
              hint={editing ? 'Employee ID cannot be changed.' : undefined}
            >
              <Input
                value={form.personnelId}
                onChange={(e) => set('personnelId', e.target.value)}
                placeholder="TNM001"
                disabled={editing}
              />
            </FormField>
            <FormField label="Full name" required error={fieldErrors.fullName}>
              <Input
                value={form.fullName}
                onChange={(e) => set('fullName', e.target.value)}
                placeholder="Enter full name"
                autoComplete="name"
              />
            </FormField>
            <FormField label="Email" required error={fieldErrors.email}>
              <Input
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="name@tenomad.vn"
                autoComplete="email"
              />
            </FormField>
            <FormField label="Unit" hint="Leave blank for anyone not in a Unit (not allowed for Head).">
              <Select
                value={form.unitId === '' ? NO_UNIT : form.unitId}
                onValueChange={(v) => set('unitId', v === NO_UNIT ? '' : v)}
                {...{ id: unitFieldId }}
              >
                <SelectTrigger id={unitFieldId} className="w-full">
                  <SelectValue placeholder="Select a unit" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_UNIT}>No Unit</SelectItem>
                  {unitOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.active ? u.name : `${u.name} (inactive)`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Role" required>
              <Select value={form.role} onValueChange={(v) => set('role', v as Role)} {...{ id: roleFieldId }}>
                <SelectTrigger id={roleFieldId} className="w-full">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Start date" required error={fieldErrors.startDate}>
              <DatePicker
                value={form.startDate}
                onChange={(v) => set('startDate', v)}
                placeholder="Select start date"
                captionLayout="dropdown"
              />
            </FormField>
            <FormField label="End date">
              <DatePicker
                value={form.endDate}
                onChange={(v) => set('endDate', v)}
                placeholder="Select end date (optional)"
                captionLayout="dropdown"
                clearable
              />
            </FormField>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <ChoiceRow label="Attendance required">
              <Checkbox checked={form.attendanceRequired} onCheckedChange={(v) => set('attendanceRequired', v === true)} />
            </ChoiceRow>
            <ChoiceRow label="Logwork required">
              <Checkbox checked={form.logworkRequired} onCheckedChange={(v) => set('logworkRequired', v === true)} />
            </ChoiceRow>
            <ChoiceRow label="Active">
              <Checkbox checked={form.active} onCheckedChange={(v) => set('active', v === true)} />
            </ChoiceRow>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? <SaveIcon aria-hidden="true" /> : <UserPlusIcon aria-hidden="true" />}
              {editing ? 'Save changes' : 'Save employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ open, onOpenChange, onSaved }: DialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<ServerError | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const changeOpen = (next: boolean) => {
    if (!next) {
      setFile(null);
      setFileError(null);
      setServerError(null);
    }
    onOpenChange(next);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (file === null) {
      setFileError('Select a .csv or .xlsx file.');
      inputRef.current?.focus();
      return;
    }
    setServerError(null);
    setBusy(true);
    const form = new FormData();
    form.set('file', file);
    api
      .postForm<EmployeeImportResultDto>('/api/employees/import', form)
      .then(
        ({ created, updated }) => {
          toast.success(`Added ${created} and updated ${updated} employee(s).`);
          onSaved();
          changeOpen(false);
        },
        (err: unknown) => setServerError(serverErrorOf(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import employees</DialogTitle>
          <DialogDescription>
            Upload a .csv (UTF-8) or .xlsx file (first sheet) with column headers matching the template. If any row has an
            error, no rows are saved.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Alert variant="warning" role="note">
            <AlertTitle>Existing employee IDs will be overwritten by the file</AlertTitle>
            <AlertDescription>
              Blank cells clear optional fields (Unit, EndDate) or default to &quot;true&quot;
              (AttendanceRequired, LogworkRequired, Active). Columns omitted from the file keep their existing values.
            </AlertDescription>
          </Alert>
          {serverError !== null && <ServerErrors {...serverError} />}
          <FormField
            label="Employee file"
            required
            error={fileError}
            hint="Required columns: PersonnelID, FullName, Email, Role, StartDate (YYYY-MM-DD). Max 2 MB."
          >
            <Input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setFileError(null);
                setServerError(null);
              }}
            />
          </FormField>
          <DialogFooter className="sm:justify-between">
            <Button asChild variant="link" className="px-0">
              <a href={TEMPLATE_HREF} download="employees-template.csv">
                <DownloadIcon aria-hidden="true" />
                Download template
              </a>
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => changeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                <FileUpIcon aria-hidden="true" />
                Import file
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmployeeTable({ people, onEdit }: { people: EmployeeDto[]; onEdit: (employee: EmployeeDto) => void }) {
  return (
    <DataTable
      caption="Employee list"
      columns={['Employee ID', 'Full Name', 'Email', 'Unit', 'Role', 'Start Date', 'Status', '']}
      rowHeader
      stack
      rows={people.map((p) => [
        <span className="font-mono text-xs">{p.personnelId}</span>,
        p.fullName,
        p.email,
        p.unit?.name ?? '—',
        ROLE_LABELS[p.role],
        <span className="tabular-nums">{formatDate(p.startDate)}</span>,
        p.active ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Inactive</Badge>,
        <Button variant="ghost" size="icon" aria-label={`Edit ${p.fullName}`} onClick={() => onEdit(p)}>
          <PencilIcon aria-hidden="true" />
        </Button>,
      ])}
    />
  );
}

function EmployeesContent() {
  const { state, retry, refresh } = useApi<EmployeeDto[]>('/api/employees');
  const [dialog, setDialog] = useState<EmployeeTarget | { kind: 'import' } | null>(null);

  return (
    <section>
      <PageHeader
        title="Employees"
        badge={state.status === 'ready' ? <Badge variant="primary">{state.data.length} people</Badge> : undefined}
        description="Employee directory for attendance, reports, and sign-in"
        actions={
          <>
            <Button variant="outline" onClick={() => setDialog({ kind: 'import' })}>
              <FileUpIcon aria-hidden="true" />
              Import CSV/Excel
            </Button>
            <Button onClick={() => setDialog({ kind: 'add' })}>
              <UserPlusIcon aria-hidden="true" />
              Add employee
            </Button>
          </>
        }
      />
      {state.status === 'loading' && <LoadingState variant="table" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' &&
        (state.data.length === 0 ? (
          <EmptyState title="No employees yet" icon={<UsersIcon className="size-5" aria-hidden="true" />}>
            Add employees individually or import a list from a CSV/Excel file.
          </EmptyState>
        ) : (
          <EmployeeTable people={state.data} onEdit={(employee) => setDialog({ kind: 'edit', employee })} />
        ))}
      <EmployeeDialog target={dialog?.kind === 'import' ? null : dialog} onClose={() => setDialog(null)} onSaved={refresh} />
      <ImportDialog
        open={dialog?.kind === 'import'}
        onOpenChange={(o) => setDialog(o ? { kind: 'import' } : null)}
        onSaved={refresh}
      />
    </section>
  );
}

export function EmployeesPage() {
  const me = useMe();
  if (!me.isOwner && me.employee?.role !== 'Admin') return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <EmployeesContent />;
}
