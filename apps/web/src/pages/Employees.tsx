import { EMPLOYEES_FORBIDDEN } from '@hr-portal/contract';
import type { EmployeeDto, EmployeeImportResultDto, EmployeeUpdateDto, NewEmployeeDto, Role, UnitDto } from '@hr-portal/contract';
import DownloadIcon from '~icons/solar/download-minimalistic-linear';
import FileUpIcon from '~icons/solar/upload-minimalistic-linear';
import PencilIcon from '~icons/solar/pen-linear';
import SaveIcon from '~icons/solar/diskette-linear';
import UserPlusIcon from '~icons/solar/user-plus-linear';
import UsersIcon from '~icons/solar/users-group-rounded-linear';
import { useId, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { FormField } from '@/components/FormField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable } from '@/components/ui/data-table';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatDate, todayVn } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';

const ROLES: Role[] = ['Member', 'Head', 'Admin', 'CEO'];

/** Radix Select không nhận value rỗng, nên "No Unit" dùng giá trị này và đổi lại thành '' khi gửi. */
const NO_UNIT = '__none__';

/** File mẫu: cột như `import:hr`; ô true/false nhận cả có/không/1/0, ô trống là true. */
const TEMPLATE = [
  'PersonnelID,FullName,Email,Unit,Role,AttendanceRequired,LogworkRequired,Active,StartDate,EndDate,ShortName',
  'TNM001,Nguyễn Văn A,a@tenomad.vn,Ocean,Member,true,true,true,2026-01-01,,NguyenA',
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

type FieldErrors = Partial<Record<'personnelId' | 'fullName' | 'email' | 'unitId' | 'startDate' | 'shortName', string>>;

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
        shortName: target.employee.shortName ?? '',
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
        shortName: '',
      };

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

interface EmployeeDialogProps {
  /** `null` là dialog đóng. */
  target: EmployeeTarget | null;
  /** Danh sách đang hiện, để báo trùng mã, email và tên ngắn ngay cạnh ô trước khi gửi (server vẫn kiểm tra lại). */
  people: EmployeeDto[];
  onClose: () => void;
  onSaved: () => void;
}

interface CheckRowProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** Dòng checkbox ngăn bằng Hairline. Không tô nền như `ChoiceRow`: các ô này bật sẵn, tô hết thì amber lấn át nút lưu. */
function CheckRow({ label, hint, checked, onChange }: CheckRowProps) {
  const id = useId();
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 last:pb-0">
      <Checkbox
        className="mt-0.5"
        aria-labelledby={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span id={id} className="text-sm font-medium">
          {label}
        </span>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}

function EmployeeDialog({ target, people, onClose, onSaved }: EmployeeDialogProps) {
  // Giữ target vừa mở để tiêu đề và form không đổi trong lúc dialog chạy hiệu ứng đóng.
  const [shown, setShown] = useState(target);
  const [initial, setInitial] = useState(() => formOf(target));
  const [form, setForm] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<ServerError | null>(null);
  const [busy, setBusy] = useState(false);
  // Mỗi lần mở là một target mới: nạp lại form và xóa lỗi của lần trước.
  if (target !== null && target !== shown) {
    const next = formOf(target);
    setShown(target);
    setInitial(next);
    setForm(next);
    setFieldErrors({});
    setServerError(null);
  }
  const editing = shown?.kind === 'edit';
  // Form đã sửa thì bấm ra ngoài hay nhấn Esc không đóng dialog, để khỏi mất dữ liệu; Cancel và nút X vẫn đóng.
  const dirty = (Object.keys(form) as (keyof NewEmployeeDto)[]).some((k) => form[k] !== initial[k]);
  const formRef = useRef<HTMLFormElement>(null);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const serverErrorRef = useRef<HTMLDivElement>(null);
  const unitFieldId = useId();
  const roleFieldId = useId();
  // Chỉ Unit đang dùng được chọn; Unit hiện tại của người đang sửa (kể cả đã ngừng dùng) vẫn hiện, kể cả sau khi chọn
  // Unit khác, để chọn lại được. Chưa tải được danh sách thì vẫn hiện Unit hiện tại trên ô đang khóa.
  const { state: units, retry: retryUnits } = useApi<UnitDto[]>('/api/units');
  const currentUnit = shown?.kind === 'edit' ? shown.employee.unit : null;
  const unitOptions =
    units.status === 'ready'
      ? units.data
          .filter((u) => u.active || u.id === currentUnit?.id)
          .map((u) => ({ id: u.id, name: u.active ? u.name : `${u.name} (inactive)` }))
      : currentUnit !== null
        ? [currentUnit]
        : [];
  const unitError =
    units.status === 'error' ? (
      <span className="flex flex-wrap items-center gap-x-2">
        Couldn't load the Unit list.
        <Button type="button" variant="link" className="h-auto min-h-11 p-0 text-xs md:min-h-0" onClick={retryUnits}>
          Retry
        </Button>
      </span>
    ) : (
      fieldErrors.unitId
    );
  const unitHint = form.role === 'Head' ? 'A Head must belong to a Unit.' : undefined;
  const unitDescribedBy = [unitHint !== undefined && `${unitFieldId}-hint`, unitError !== undefined && `${unitFieldId}-error`]
    .filter(Boolean)
    .join(' ');

  const set = <K extends keyof NewEmployeeDto>(key: K, value: NewEmployeeDto[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Đổi Role thì lỗi "Head cần Unit" có thể không còn đúng nữa.
    setFieldErrors((e) => ({ ...e, [key]: undefined, ...(key === 'role' && { unitId: undefined }) }));
  };

  const validate = (): FieldErrors => {
    const found: FieldErrors = {};
    const personnelId = form.personnelId.trim();
    const email = form.email.trim().toLowerCase();
    if (personnelId === '') found.personnelId = 'Enter an employee ID.';
    else if (!editing && people.some((p) => p.personnelId === personnelId)) {
      found.personnelId = `Employee ID "${personnelId}" already exists.`;
    }
    if (form.fullName.trim() === '') found.fullName = 'Enter a full name.';
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) found.email = 'Enter a valid login email.';
    else {
      // Cùng cách so của server: không phân biệt hoa thường, bỏ qua chính người đang sửa.
      const owner = people.find((p) => p.email.toLowerCase() === email && p.personnelId !== personnelId);
      if (owner !== undefined) found.email = `This email is already used by ${owner.fullName} (${owner.personnelId}).`;
    }
    if (form.role === 'Head' && form.unitId === '') found.unitId = 'Choose a Unit for this Head.';
    if (form.startDate === '') found.startDate = 'Select a start date.';
    // Tên ngắn không bắt buộc; cùng luật của server: không khoảng trắng, không trùng người khác (không phân biệt hoa thường).
    const shortName = form.shortName.trim();
    if (/\s/.test(shortName)) found.shortName = 'Short name cannot contain spaces.';
    else if (shortName !== '') {
      const owner = people.find((p) => p.shortName?.toLowerCase() === shortName.toLowerCase() && p.personnelId !== personnelId);
      if (owner !== undefined) found.shortName = `This short name is already used by ${owner.fullName} (${owner.personnelId}).`;
    }
    return found;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = validate();
    // Render lỗi ngay để đưa focus tới ô lỗi đầu tiên; trên điện thoại ô đó thường đã cuộn khỏi màn hình.
    flushSync(() => setFieldErrors(found));
    if (Object.keys(found).length > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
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
        (err: unknown) => {
          // Lỗi server hiện ở đầu form, xa nút Save: cuộn tới và đưa focus vào đó.
          flushSync(() => setServerError(serverErrorOf(err)));
          serverErrorRef.current?.focus();
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        // Cả dialog cuộn, chỉ chân dính đáy: nút Save và Cancel luôn thấy trên điện thoại. Không giữ cố định phần đầu,
        // vì khi phóng chữ lớn đầu và chân cố định chiếm gần hết chiều cao, thân form chỉ còn một ô.
        className="max-h-[90dvh] grid-cols-1 gap-0 overflow-y-auto p-0 sm:max-w-xl"
        onOpenAutoFocus={(e) => {
          // Khi sửa, Radix sẽ focus và bôi đen cả ô Full name; gõ nhầm là ghi đè tên. Đặt con trỏ ở cuối thay vào đó.
          if (!editing) return;
          e.preventDefault();
          const input = fullNameRef.current;
          input?.focus();
          input?.setSelectionRange(input.value.length, input.value.length);
        }}
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
      >
        <DialogHeader className="pt-6 pr-14 pb-4 pl-6">
          <DialogTitle>{editing ? 'Edit employee' : 'Add employee'}</DialogTitle>
          <DialogDescription>
            {shown?.kind === 'edit'
              ? `${shown.employee.personnelId} · ${shown.employee.fullName}`
              : 'Fields marked * are required.'}
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={submit} noValidate>
          <div className="flex flex-col gap-6 px-6 pb-6">
            {serverError !== null && (
              <div ref={serverErrorRef} tabIndex={-1} className="rounded-md outline-none">
                <ServerErrors {...serverError} />
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Employee ID"
                required
                error={fieldErrors.personnelId}
                hint={editing ? 'Employee ID cannot be changed.' : undefined}
              >
                <Input
                  value={form.personnelId}
                  onChange={(e) => set('personnelId', e.target.value)}
                  placeholder="E.g. TNM001"
                  className="font-mono placeholder:font-sans"
                  disabled={editing}
                />
              </FormField>
              <FormField label="Full name" required error={fieldErrors.fullName}>
                <Input
                  ref={fullNameRef}
                  value={form.fullName}
                  onChange={(e) => set('fullName', e.target.value)}
                  placeholder="E.g. Cao Minh Anh"
                  autoComplete="name"
                />
              </FormField>
              <FormField label="Email" required error={fieldErrors.email} hint="Used to sign in to HR Portal.">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                  placeholder="name@tenomad.com"
                  autoComplete="email"
                />
              </FormField>
              <FormField label="Short name" error={fieldErrors.shortName} hint="Optional, no spaces.">
                <Input
                  value={form.shortName}
                  onChange={(e) => set('shortName', e.target.value)}
                  placeholder="E.g. TrisJr"
                  autoComplete="off"
                />
              </FormField>
              {/* Role đứng trước Unit: Role quyết định có được để No Unit hay không. */}
              <FormField label="Role" required>
                <Select value={form.role} onValueChange={(v) => set('role', v as Role)} {...{ id: roleFieldId }}>
                  {/* FormField gắn aria lên con trực tiếp là Select gốc (không render DOM), nên gắn tay lên trigger. */}
                  <SelectTrigger id={roleFieldId} className="w-full" aria-required>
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
              <FormField label="Unit" hint={unitHint} error={unitError}>
                <Select
                  value={form.unitId === '' ? NO_UNIT : form.unitId}
                  onValueChange={(v) => set('unitId', v === NO_UNIT ? '' : v)}
                  disabled={units.status !== 'ready'}
                  {...{ id: unitFieldId }}
                >
                  <SelectTrigger
                    id={unitFieldId}
                    className="w-full"
                    aria-invalid={unitError !== undefined || undefined}
                    aria-describedby={unitDescribedBy || undefined}
                  >
                    <SelectValue placeholder="Select a unit" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_UNIT}>No Unit</SelectItem>
                    {unitOptions.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name}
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
            <FieldSet className="gap-0">
              <FieldLegend variant="label" className="mb-2">
                Tracking
              </FieldLegend>
              <div className="divide-y border-t">
                <CheckRow
                  label="Attendance required"
                  hint="Punches in and out each shift; counted in attendance reports."
                  checked={form.attendanceRequired}
                  onChange={(v) => set('attendanceRequired', v)}
                />
                <CheckRow
                  label="Logwork required"
                  hint="Must log work for each workday."
                  checked={form.logworkRequired}
                  onChange={(v) => set('logworkRequired', v)}
                />
              </div>
            </FieldSet>
            {/* Active tách riêng: bỏ chọn là ngừng hoạt động một người, nặng hơn hẳn hai tùy chọn theo dõi. */}
            <FieldSet className="gap-0">
              <FieldLegend variant="label" className="mb-2">
                Status
              </FieldLegend>
              <div className="border-t">
                <CheckRow
                  label="Active"
                  hint="Can sign in to HR Portal and receives notifications."
                  checked={form.active}
                  onChange={(v) => set('active', v)}
                />
              </div>
            </FieldSet>
          </div>
          <DialogFooter className="sticky bottom-0 border-t bg-popover px-6 py-4">
            <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-11 md:h-9" loading={busy}>
              {editing ? <SaveIcon aria-hidden="true" /> : <UserPlusIcon aria-hidden="true" />}
              {editing ? 'Save changes' : 'Add employee'}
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
              Blank cells clear optional fields (Unit, EndDate, ShortName) or default to &quot;true&quot;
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
      <EmployeeDialog
        target={dialog?.kind === 'import' ? null : dialog}
        people={state.status === 'ready' ? state.data : []}
        onClose={() => setDialog(null)}
        onSaved={refresh}
      />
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
  if (!me.can.manageHrData) return <Forbidden message={EMPLOYEES_FORBIDDEN} />;
  return <EmployeesContent />;
}
